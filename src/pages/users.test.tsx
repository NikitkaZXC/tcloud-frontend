import { QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Me, User } from '@/lib/types'
import { json, renderApp } from '@/test-utils'
import { UsersPage } from './users'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const user = (id: string, login: string, pending: boolean) => ({ id, login, role: 'user', blocked: false, pending, last_login_at: null, created_at: '2026-12-01T10:00:00Z', updated_at: '' }) as User

afterEach(() => vi.unstubAllGlobals())

function setup(approve?: () => Promise<Response>) {
  let users = [user('u1', 'alice', false), user('u2', 'bob', true)]
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === 'POST' && url === '/api/users/u2/approve') {
      if (approve) return approve()
      users = users.map((u) => (u.id === 'u2' ? { ...u, pending: false } : u))
      return json(200, users[1])
    }
    if (init.method === 'DELETE' && url === '/api/users/u2') {
      users = users.filter((u) => u.id !== 'u2')
      return new Response(null, { status: 204 })
    }
    return json(200, users)
  })
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['me'], { id: 'me', role: 'admin', grants: [], settings: {} } as unknown as Me)
  renderApp(<UsersPage />, { client, path: '/users' })
  return fetch
}

const requests = () => screen.getByRole('region', { name: 'Заявки' })

describe('UsersPage requests', () => {
  it('lists pending users with a badge and approves them', async () => {
    const fetch = setup()
    await screen.findByRole('region', { name: 'Заявки' })
    expect(within(requests()).getByText('bob')).toBeTruthy()
    expect(within(requests()).queryByText('alice')).toBeNull()
    expect(screen.getByText('ожидает')).toBeTruthy()
    const ui = userEvent.setup()
    await ui.click(within(requests()).getByRole('checkbox', { name: 'Может создавать публичные ссылки' }))
    await ui.click(within(requests()).getByRole('button', { name: 'Одобрить' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Заявки' })).toBeNull())
    expect(fetch.mock.calls.filter(([url, init]) => url === '/api/users/u2/approve' && init.method === 'POST').map(([, init]) => JSON.parse(init.body as string))).toEqual([{ can_share: true }])
  })

  it('shows the approval in progress and keeps the request after a Telegram error', async () => {
    let answer: (response: Response) => void = () => undefined
    setup(() => new Promise((resolve) => (answer = resolve)))
    await screen.findByRole('region', { name: 'Заявки' })
    await userEvent.setup().click(within(requests()).getByRole('button', { name: 'Одобрить' }))
    const busy = await within(requests()).findByRole('button', { name: 'Создаём хранилище…' })
    expect((busy as HTMLButtonElement).disabled).toBe(true)
    expect((within(requests()).getByRole('button', { name: 'Отклонить' }) as HTMLButtonElement).disabled).toBe(true)
    answer(json(503, { error: { code: 'telegram_unauthorized', message: 'x' } }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Telegram не подключён — войти может root на странице «Telegram»'))
    expect((within(requests()).getByRole('button', { name: 'Одобрить' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('rejects after confirmation with DELETE', async () => {
    const fetch = setup()
    await screen.findByRole('region', { name: 'Заявки' })
    const ui = userEvent.setup()
    await ui.click(within(requests()).getByRole('button', { name: 'Отклонить' }))
    await ui.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Отклонить' }))
    await waitFor(() => expect(screen.queryByText('bob')).toBeNull())
    expect(fetch.mock.calls.some(([url, init]) => url === '/api/users/u2' && init.method === 'DELETE')).toBe(true)
  })
})
