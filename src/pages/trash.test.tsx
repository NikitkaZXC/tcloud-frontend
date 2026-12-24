import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { json, renderApp } from '@/test-utils'
import { TrashPage } from './trash'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => vi.unstubAllGlobals())

const base = { storage_id: 's1', storage_name: 'Photos', size: 10, files: 1, deleted_by: 'ann', deleted_at: '2026-12-09T10:00:00Z', purge_at: '2099-01-08T10:00:00Z', lost: false, lost_files: 0 }
const file = { ...base, id: 'e1', path: 'tcloud/s1/a.txt', name: 'a.txt', kind: 'file' }
const lost = { ...base, id: 'e2', path: 'tcloud/s1/b.txt', name: 'b.txt', kind: 'file', lost: true, lost_files: 1 }
const folder = { ...base, id: 'e3', path: 'tcloud/s1/trip', name: 'trip', kind: 'folder', files: 4, lost_files: 1 }

function serve(me: { id: string; role: string }, owner: string) {
  let items = [file, lost, folder]
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/users/me') return json(200, { ...me, login: 'me', settings: {} })
    if (url.startsWith('/api/storages')) return json(200, [{ id: 's1', path: 'tcloud/s1', name: 'Photos', owner_id: owner, available: true }])
    if (url === '/api/trash/e1/restore') return json(409, { error: { code: 'conflict', message: '', suggested_name: 'a-2.txt' } })
    if (url === '/api/trash/e1/restore?on_conflict=keep_both') {
      items = items.filter((item) => item.id !== 'e1')
      return json(200, { path: file.path, kind: 'file', restored_files: 1, lost_files: 0, replaced: 0, renamed: 1 })
    }
    if (init.method === 'DELETE') {
      items = items.filter((item) => !url.endsWith(item.id))
      return json(200, { entries: 1, files: 4 })
    }
    return json(200, { items, total: items.length, limit: 50, offset: 0, has_more: false, purging: 2 })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('TrashPage', () => {
  it('marks lost entries and asks on a restore conflict', async () => {
    const fetch = serve({ id: 'u1', role: 'user' }, 'u2')
    renderApp(<TrashPage />)
    const user = userEvent.setup()
    expect(await screen.findByText('a.txt')).toBeTruthy()
    expect(screen.getByText('удалён в Telegram')).toBeTruthy()
    expect(screen.getByText('частично: 1 файл потерян')).toBeTruthy()
    expect(screen.getByText('удаляется: 2')).toBeTruthy()
    expect(screen.getAllByText('Photos').length).toBeGreaterThan(0)
    const lostRow = screen.getByText('b.txt').closest('tr')!
    expect((within(lostRow).getByRole('button', { name: /Восстановить/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: /навсегда/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Очистить/ })).toBeNull()
    await user.click(within(screen.getByText('a.txt').closest('tr')!).getByRole('button', { name: /Восстановить/ }))
    expect(await screen.findByText(/a-2\.txt/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Оставить оба' }))
    await waitFor(() => expect(screen.queryByText('a.txt')).toBeNull())
    expect(fetch.mock.calls.some(([url]) => url === '/api/trash/e1/restore?on_conflict=keep_both')).toBe(true)
  })

  it('names a cleared storage without a title and restores it', async () => {
    const cleared = { ...folder, id: 'e4', path: 'tcloud/s1', name: '', storage_name: null, lost_files: 0 }
    const fetch = vi.fn(async (url: string) => {
      if (url === '/api/users/me') return json(200, { id: 'u1', role: 'user', login: 'me', settings: {} })
      if (url === '/api/storages') return json(200, [{ id: 's1', path: 'tcloud/s1', name: null, owner_id: 'u1', available: false }])
      if (url === '/api/trash/e4/restore') return json(200, { path: 'tcloud/s1', kind: 'folder', restored_files: 4, lost_files: 0, replaced: 0, renamed: 0 })
      return json(200, { items: [cleared], total: 1, limit: 50, offset: 0, has_more: false, purging: 0 })
    })
    vi.stubGlobal('fetch', fetch)
    renderApp(<TrashPage />)
    const row = (await screen.findByText('Содержимое: хранилище')).closest('tr')!
    expect(await within(row).findByRole('button', { name: 'Удалить «Содержимое: хранилище» навсегда' })).toBeTruthy()
    await userEvent.setup().click(within(row).getByRole('button', { name: /Восстановить/ }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Восстановлено 4 файла'))
  })

  it('lets the owner delete forever after a confirm', async () => {
    const fetch = serve({ id: 'u1', role: 'user' }, 'u1')
    renderApp(<TrashPage />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Удалить «trip» навсегда' }))
    await user.click(await screen.findByRole('button', { name: 'Удалить навсегда' }))
    await waitFor(() => expect(screen.queryByText('trip')).toBeNull())
    expect(fetch.mock.calls.some(([url, init]) => url === '/api/trash/e3' && init.method === 'DELETE')).toBe(true)
    expect(screen.getByRole('button', { name: /Очистить всё/ })).toBeTruthy()
  })
})
