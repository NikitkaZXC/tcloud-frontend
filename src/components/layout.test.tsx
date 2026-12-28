import { QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hintTask, taskHint } from '@/lib/steps'
import { trackTask } from '@/lib/tasks'
import { forgetLocalUser, getSending, startSending } from '@/lib/upload'
import type { Me } from '@/lib/types'
import { json, renderApp } from '@/test-utils'
import { Layout } from './layout'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const me = { id: 'u1', login: 'alice', role: 'user', grants: [], settings: {} } as unknown as Me

function mount(logout: Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url === '/api/auth/logout' ? logout : url === '/api/users/me' ? json(200, me) : url.startsWith('/api/tasks?') ? json(200, { items: [] }) : json(200, []))),
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['me'], me)
  return renderApp(<Layout />, { client, path: '/dashboard' })
}

beforeEach(() => {
  localStorage.setItem('tcloud.sidebar', 'expanded')
  localStorage.setItem('tcloud.uploads.sessions', JSON.stringify([{ session_id: 's', user_id: 'u1', expires_at: new Date(Date.now() + 60000).toISOString() }]))
  trackTask('t1')
  hintTask('t1', { encrypt: false })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  localStorage.clear()
})

describe('Layout logout', () => {
  it('clears user data and goes to /login, keeping prefs', async () => {
    const { router } = mount(new Response(null, { status: 204 }))
    await userEvent.setup().click(screen.getAllByRole('button', { name: 'Выйти' })[0])
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(JSON.parse(localStorage.getItem('tcloud.tasks')!)).toEqual([])
    expect(JSON.parse(localStorage.getItem('tcloud.tasks.pending')!)).toEqual([])
    expect(JSON.parse(localStorage.getItem('tcloud.uploads.sessions')!)).toEqual([])
    expect(taskHint('t1')).toBeUndefined()
    expect(localStorage.getItem('tcloud.sidebar')).toBe('expanded')
  })

  it('stays and shows a toast when logout fails', async () => {
    const { router } = mount(json(503, { error: { code: 'internal', message: 'x' } }))
    await userEvent.setup().click(screen.getAllByRole('button', { name: 'Выйти' })[0])
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(router.state.location.pathname).toBe('/dashboard')
    expect(JSON.parse(localStorage.getItem('tcloud.uploads.sessions')!)).toHaveLength(1)
    expect(taskHint('t1')).toBeDefined()
  })

  it('treats an expired session on logout as signed out', async () => {
    const { router } = mount(json(401, { error: { code: 'token_expired', message: 'x' } }))
    await userEvent.setup().click(screen.getAllByRole('button', { name: 'Выйти' })[0])
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })
})

describe('Layout session refetch', () => {
  const refetch = async (reply: () => Response) => {
    const view = mount(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', vi.fn(async () => reply()))
    await view.client.refetchQueries({ queryKey: ['me'] })
    await waitFor(() => expect(view.client.getQueryState(['me'])?.status).toBe('error'))
    return view
  }

  it('keeps the app when a background refetch fails', async () => {
    const { router } = await refetch(() => json(503, { error: { code: 'internal', message: 'x' } }))
    expect(screen.getAllByRole('button', { name: 'Выйти' }).length).toBeGreaterThan(0)
    expect(router.state.location.pathname).toBe('/dashboard')
  })

  it('goes to /login when a background refetch answers 401', async () => {
    const { router } = await refetch(() => json(401, { error: { code: 'token_expired', message: 'x' } }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('shows the error when there is no data at all', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    renderApp(<Layout />, { path: '/dashboard' })
    expect(await screen.findByText('Нет связи с сервером')).toBeTruthy()
  })
})

describe('Layout uploads', () => {
  it('opens the uploads panel from the sidebar indicator and cancels a sending file', async () => {
    startSending('tcloud/s/docs/a.txt', 100)
    mount(new Response(null, { status: 204 }))
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: 'Загрузки: 1' })[0])
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Отменить загрузку: a.txt' }))
    expect(getSending()[0].cancelled).toBe(true)
    forgetLocalUser()
  })
})
