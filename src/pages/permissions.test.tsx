import { QueryClient } from '@tanstack/react-query'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Me, Role, User } from '@/lib/types'
import { json, renderApp } from '@/test-utils'
import { FolderView } from '@/components/folder-view'
import { UrlUploadDialog } from '@/components/upload-dialog'
import { AccountPage } from './account'
import { DashboardPage } from './dashboard'
import { UserPage } from './user'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

function serve(users: Record<string, User> = {}) {
  const fetch = vi.fn(async (url: string) => {
    const path = url.split('?')[0]
    if (path === '/api/telegram') return json(200, { sessions: [] })
    if (path === '/api/tasks/counts') return json(200, { total: 0, by_status: {} })
    if (path === '/api/account') return json(200, { telegram_connected: false })
    if (path === '/api/health') return json(200, { status: 'ok' })
    const user = users[path.slice('/api/users/'.length)]
    if (user) return json(200, user)
    return json(200, [])
  })
  vi.stubGlobal('fetch', fetch)
  return () => fetch.mock.calls.map(([url]) => url.split('?')[0])
}

function client(role: Role) {
  const c = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  c.setQueryData(['me'], { id: 'me', role, grants: [], settings: {} } as unknown as Me)
  return c
}

afterEach(() => vi.unstubAllGlobals())

describe('dashboard by role', () => {
  it.each([
    ['user', false, false],
    ['admin', true, false],
    ['root', true, true],
  ] as const)('%s: users block %s, first-run checklist %s', async (role, users, checklist) => {
    const urls = serve()
    renderApp(<DashboardPage />, { client: client(role), path: '/dashboard' })
    await waitFor(() => expect(urls()).toContain('/api/storages'))
    expect(urls().includes('/api/users')).toBe(users)
    expect(urls().includes('/api/telegram')).toBe(checklist)
  })
})

describe('user page by role', () => {
  const target = (role: Role) => ({ id: 'u2', login: 'bob', role, blocked: false, created_at: '', updated_at: '' }) as unknown as User

  it.each([
    ['admin', 'user', true],
    ['admin', 'admin', false],
    ['root', 'admin', true],
    ['root', 'root', false],
  ] as const)('%s viewing %s sees unfinished uploads: %s', async (viewer, role, shown) => {
    const urls = serve({ u2: target(role) })
    renderApp(<UserPage />, { client: client(viewer), path: '/users/u2', route: '/users/:id' })
    await screen.findByText('bob')
    await waitFor(() => expect(urls()).toContain('/api/users/u2/api-keys'))
    expect(urls().includes('/api/uploads/sessions')).toBe(shown)
  })

  it.each([
    ['admin', false],
    ['root', true],
  ] as const)('%s sees the user sessions: %s', async (viewer, shown) => {
    const urls = serve({ u2: target('user') })
    renderApp(<UserPage />, { client: client(viewer), path: '/users/u2', route: '/users/:id' })
    await screen.findByText('bob')
    await waitFor(() => expect(urls()).toContain('/api/users/u2/api-keys'))
    expect(urls().includes('/api/users/u2/sessions')).toBe(shown)
  })
})

describe('account page by role', () => {
  it.each([
    ['user', true],
    ['admin', true],
    ['root', false],
  ] as const)('%s sees the password form: %s', async (role, shown) => {
    const urls = serve()
    renderApp(<AccountPage />, { client: client(role), path: '/account' })
    await waitFor(() => expect(urls()).toContain('/api/auth/sessions'))
    expect(screen.queryByLabelText('Текущий') !== null).toBe(shown)
  })
})

describe('antivirus bypass by role', () => {
  it.each([
    ['user', false],
    ['admin', true],
  ] as const)('%s sees the scan bypass options: %s', async (role, shown) => {
    serve()
    renderApp(<UrlUploadDialog folder="tcloud/s1" open onOpenChange={() => {}} />, { client: client(role) })
    await screen.findByRole('dialog')
    expect(screen.queryByText('Принимать непроверяемые') != null).toBe(shown)
    expect(screen.queryByText('Не проверять антивирусом') != null).toBe(shown)
  })
})

describe('folder archives for a grantee', () => {
  it('offers the folder and selection archives in a storage the user does not own', async () => {
    const listing = { path: 'tcloud/s1/docs', size: 0, total_files: 0, total_folders: 1, direct_files: 0, next_cursor: null, items: [
      { type: 'folder', id: 'd1', path: 'tcloud/s1/docs/sub', name: 'sub', size: 0, files: 0, created_at: '', updated_at: '', access: null },
    ] }
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.split('?')[0]
      if (path === '/api/storages') return json(200, [{ id: 's1', name: 'Team', owner_id: 'boss', available: true }])
      if (path === '/api/folders') return json(200, listing)
      if (init?.method === 'POST') return json(202, { id: 't1', status: 'queued' })
      return json(200, [])
    })
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    renderApp(<FolderView path="tcloud/s1/docs" />, { client: client('user'), path: '/files?path=tcloud/s1/docs' })
    const user = userEvent.setup()
    expect(screen.queryByRole('button', { name: /Поделиться/ })).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Скачать папку' }))
    await user.click(await screen.findByRole('menuitem', { name: 'zip' }))
    await user.click(screen.getByRole('checkbox', { name: 'Выбрать «sub»' }))
    await user.click(screen.getByRole('button', { name: 'Скачать архивом' }))
    await user.click(await screen.findByRole('menuitem', { name: 'zip' }))
    await waitFor(() => expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url, init]) => [url.split('?')[0], init?.body ?? null])).toEqual([
      ['/api/folders/archive', null],
      ['/api/folders/archive/selection', JSON.stringify({ files: [], folders: ['tcloud/s1/docs/sub'], format: 'zip', priority: 'normal' })],
    ]))
  })
})
