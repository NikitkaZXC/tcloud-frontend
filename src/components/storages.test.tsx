import { QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateSettings, type Settings } from '@/lib/settings'
import type { Me, Storage } from '@/lib/types'
import { json, renderApp } from '@/test-utils'
import { ShareStorage, StorageForm, StorageList } from './storages'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const storage = { id: 's1', path: 'tcloud/s1', name: 'Photos', description: 'old', has_photo: false, available: true } as Storage

URL.createObjectURL = vi.fn(() => 'blob:preview')
URL.revokeObjectURL = vi.fn()

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const bodies = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.map(([url, init]) => [init.method, url, typeof init.body === 'string' ? JSON.parse(init.body) : init.body?.constructor.name])

describe('StorageForm', () => {
  it('closes and refreshes the list after create even when the photo upload fails', async () => {
    const fetch = vi.fn(async (url: string) => (url === '/api/storages' ? json(201, { ...storage, id: 's2' }) : json(400, { error: { code: 'unsupported_media_type', message: 'x' } })))
    vi.stubGlobal('fetch', fetch)
    const { client } = renderApp(<StorageForm />)
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Создать/ }))
    await user.type(screen.getByLabelText('Название канала'), 'New')
    await user.upload(screen.getByLabelText('Фото канала'), new File(['x'], 'a.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Создать канал' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Хранилище сохранено, но фото не загрузилось: Неподдерживаемый тип файла'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bodies(fetch)).toEqual([
      ['POST', '/api/storages', { name: 'New', description: '' }],
      ['PUT', '/api/storages/s2/photo', 'File'],
    ])
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([['storages'], ['account']])
  })

  it('shows channels_limit from create as a toast', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(409, { error: { code: 'channels_limit', message: 'x' } })))
    renderApp(<StorageForm />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Создать/ }))
    await user.type(screen.getByLabelText('Название канала'), 'New')
    await user.click(screen.getByRole('button', { name: 'Создать канал' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Достигнут лимит каналов Telegram'))
  })

  it('sends a cleared description as an empty string and resets the form on reopen', async () => {
    const fetch = vi.fn(async () => json(200, storage))
    vi.stubGlobal('fetch', fetch)
    renderApp(<StorageForm storage={storage} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Изменить' }))
    await user.clear(screen.getByLabelText('Описание'))
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(bodies(fetch)).toEqual([['PATCH', '/api/storages/s1', { name: 'Photos', description: '' }]])
    await user.click(screen.getByRole('button', { name: 'Изменить' }))
    await user.type(screen.getByLabelText('Название канала'), ' draft')
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Изменить' }))
    expect((screen.getByLabelText('Название канала') as HTMLInputElement).value).toBe('Photos')
    expect((screen.getByLabelText('Описание') as HTMLInputElement).value).toBe('old')
  })

  it('locks the name of a personal storage and never sends it', async () => {
    const fetch = vi.fn(async () => json(200, storage))
    vi.stubGlobal('fetch', fetch)
    renderApp(<StorageForm storage={{ ...storage, name: null, personal: true }} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Изменить' }))
    expect((screen.getByLabelText('Название канала') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText('Личное хранилище всегда называется по логину владельца.')).toBeTruthy()
    await user.type(screen.getByLabelText('Описание'), ' new')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(bodies(fetch)).toEqual([['PATCH', '/api/storages/s1', { description: 'old new' }]])
  })

  it('fills an empty name for an unavailable channel and accepts only still images', async () => {
    renderApp(<StorageForm storage={{ ...storage, name: null, description: null }} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Изменить' }))
    expect((screen.getByLabelText('Название канала') as HTMLInputElement).value).toBe('')
    expect(screen.getByLabelText('Фото канала').getAttribute('accept')).toBe('image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif')
  })

  it('rejects a photo over 10 MB before sending', async () => {
    const fetch = vi.fn(async () => json(201, storage))
    vi.stubGlobal('fetch', fetch)
    renderApp(<StorageForm />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Создать/ }))
    await user.type(screen.getByLabelText('Название канала'), 'New')
    const big = new File(['x'], 'big.png', { type: 'image/png' })
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 })
    await user.upload(screen.getByLabelText('Фото канала'), big)
    expect(toast.error).toHaveBeenCalledWith('Фото больше 10,0 MB')
    await user.click(screen.getByRole('button', { name: 'Создать канал' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    expect(bodies(fetch)[0][1]).toBe('/api/storages')
  })

  it('previews the chosen photo and removes it before sending', async () => {
    const fetch = vi.fn(async () => json(201, storage))
    vi.stubGlobal('fetch', fetch)
    renderApp(<StorageForm />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Создать/ }))
    await user.type(screen.getByLabelText('Название канала'), 'New')
    await user.upload(screen.getByLabelText('Выбрать фото'), new File(['x'], 'cat.png', { type: 'image/png' }))
    expect(screen.getByText('cat.png')).toBeTruthy()
    expect(screen.getByRole('dialog').querySelector('img')?.getAttribute('src')).toBe('blob:preview')
    await user.click(screen.getByRole('button', { name: 'Убрать' }))
    expect(screen.queryByText('cat.png')).toBeNull()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
    await user.click(screen.getByRole('button', { name: 'Создать канал' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    expect(bodies(fetch)).toEqual([['POST', '/api/storages', { name: 'New', description: '' }]])
  })
})

describe('StorageList actions', () => {
  const own = { ...storage, id: 'own', name: 'Mine', owner_id: 'me' } as Storage
  const personal = { ...storage, id: 'personal', name: 'ANN', owner_id: 'u9', personal: true } as Storage
  const other = { ...storage, id: 'other', name: 'Theirs', owner_id: 'u9' } as Storage

  function setup(role: string, account: object = { telegram_connected: false }) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === '/api/storages' ? json(200, [own, other, personal]) : url === '/api/webdav/drives' ? json(200, [{ storage_id: 'other', title: 'Theirs', name: 'theirs', url: '/dav/theirs/', login: 'me', has_password: false }]) : url === '/api/account' ? json(200, account) : json(200, []))))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    client.setQueryData(['me'], { id: 'me', role, grants: [], settings: {} } as unknown as Me)
    renderApp(<StorageList />, { client })
  }

  const card = (name: string) => screen.getByRole('link', { name }).closest('li')!

  it('hides create and delete from a user and shows manage actions only on owned storages', async () => {
    setup('user')
    await screen.findByRole('link', { name: 'Mine' })
    expect(screen.queryByRole('button', { name: /Создать/ })).toBeNull()
    expect(screen.queryByText(/Нужно больше хранилищ/)).toBeNull()
    expect(within(card('Mine')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Сетевой диск', 'Доступ', 'Поделиться', 'Изменить', 'Очистить хранилище'])
    expect(within(card('Theirs')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Сетевой диск'])
  })

  it('hides the network drive button when root switched drives off', async () => {
    setup('user', { telegram_connected: false, webdav_enabled: false })
    await screen.findByRole('link', { name: 'Mine' })
    await waitFor(() => expect(within(card('Mine')).queryByRole('button', { name: 'Сетевой диск' })).toBeNull())
    expect(within(card('Theirs')).queryAllByRole('button')).toHaveLength(0)
  })

  it('shows create and every manage action to an admin, delete only on non-personal storages', async () => {
    setup('admin')
    await screen.findByRole('link', { name: 'Theirs' })
    expect(screen.getByRole('button', { name: /Создать/ })).toBeTruthy()
    expect(within(card('Theirs')).getAllByRole('button')).toHaveLength(6)
    expect(within(card('Theirs')).getByRole('button', { name: 'Удалить' })).toBeTruthy()
    expect(within(card('ANN')).getAllByRole('button')).toHaveLength(5)
    expect(within(card('ANN')).queryByRole('button', { name: 'Удалить' })).toBeNull()
    expect(within(card('ANN')).getByText('личное')).toBeTruthy()
  })

  it('opens the network drive of a storage from its card', async () => {
    setup('user')
    await screen.findByRole('link', { name: 'Theirs' })
    await userEvent.setup().click(within(card('Theirs')).getByRole('button', { name: 'Сетевой диск' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText(`${location.origin}/dav/theirs/`)).toBeTruthy()
    expect(within(dialog).getByText('Пароль создастся при первом показе или копировании')).toBeTruthy()
  })
})

describe('ClearStorage', () => {
  const own = { ...storage, name: 'ANN', owner_id: 'me', personal: true } as Storage

  async function clear(result: object, trash?: object) {
    const fetch = vi.fn(async (url: string) => {
      if (url === '/api/storages/s1/clear') return json(200, { path: 'tcloud/s1', ...result })
      if (url === '/api/trash/e1/restore') return json(200, { path: 'tcloud/s1', kind: 'folder', restored_files: 2, lost_files: 0, replaced: 0, renamed: 0 })
      return json(200, url === '/api/storages' ? [own] : url === '/api/account' ? { telegram_connected: false } : [])
    })
    vi.stubGlobal('fetch', fetch)
    hydrateSettings({ trash } as Settings)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    client.setQueryData(['me'], { id: 'me', role: 'user', grants: [], settings: {} } as unknown as Me)
    renderApp(<StorageList />, { client })
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Очистить хранилище' }))
    const text = screen.getByRole('alertdialog').textContent
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Очистить' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    return { fetch, text, keys: invalidate.mock.calls.map(([filter]) => filter?.queryKey?.[0]) }
  }

  it('says the files go to the trash, refreshes like a folder delete and offers undo', async () => {
    const { fetch, text, keys } = await clear({ deleted_files: 2, trash_id: 'e1' }, { enabled: true, retention_days: 7 })
    expect(text).toContain('Очистить хранилище «ANN»?')
    expect(text).toContain('Будет перемещено в корзину на 7 дней.')
    expect(keys.sort()).toEqual(['account', 'activity', 'folder', 'mimes', 'search', 'storages', 'trash'])
    expect(fetch.mock.calls.filter(([url]) => url === '/api/storages/s1/clear')).toHaveLength(1)
    const [message, options] = vi.mocked(toast.success).mock.calls[0] as unknown as [string, { action: { label: string; onClick: () => void } }]
    expect([message, options.action.label]).toEqual(['Перемещено в корзину', 'Отменить'])
    options.action.onClick()
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Восстановлено 2 файла'))
  })

  it('warns about permanent deletion and offers no undo when the trash is off', async () => {
    const { text } = await clear({ deleted_files: 2, trash_id: null }, { enabled: false, retention_days: 30 })
    expect(text).toContain('Корзина выключена: всё будет удалено из Telegram навсегда.')
    expect(vi.mocked(toast.success).mock.calls).toEqual([['Удалено навсегда']])
  })

  it('does not claim a deletion for an empty storage', async () => {
    await clear({ deleted_files: 0, trash_id: null }, { enabled: true, retention_days: 30 })
    expect(vi.mocked(toast.success).mock.calls).toEqual([['Хранилище пусто']])
  })
})

describe('ShareStorage', () => {
  const grant = { id: 'g1', storage_id: 's1', folder: 'docs', path: 'tcloud/s1/docs', recursive: true, can_read: true, can_upload: false, can_delete: false, user_id: 'u2', login: 'bob' }

  it('lists grants, sends invitations, edits and revokes grants of the storage', async () => {
    let grants = [grant]
    let invitations: unknown[] = []
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === 'PUT') {
        const added = { status: 'invited', id: 'i1', storage_id: 's1', folder: 'photos', path: 'tcloud/s1/photos', login: 'carol', recursive: true, can_read: true, can_upload: false, can_delete: false, expires_at: '2027-01-01T00:00:00Z', inviter_login: null }
        invitations = [added]
        return json(202, added)
      }
      if (init.method === 'PATCH') {
        grants = grants.map((g) => ({ ...g, ...JSON.parse(init.body as string) }))
        return json(200, grants[0])
      }
      if (init.method === 'DELETE') {
        grants = grants.filter((g) => !url.endsWith(g.id))
        invitations = invitations.filter(() => !url.endsWith('/i1'))
        return new Response(null, { status: 204 })
      }
      return json(200, url === '/api/storages/s1/grants' ? grants : url === '/api/storages/s1/invitations' ? invitations : [])
    })
    vi.stubGlobal('fetch', fetch)
    renderApp(<ShareStorage storage={storage} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Поделиться' }))
    expect(await screen.findByText('bob')).toBeTruthy()
    await user.type(screen.getByLabelText('Логин пользователя'), 'carol')
    await user.type(screen.getByLabelText('Папка (пусто — всё хранилище)'), '/photos/')
    await user.click(screen.getByRole('button', { name: 'Пригласить' }))
    expect(await screen.findByText('carol')).toBeTruthy()
    expect(toast.success).toHaveBeenCalledWith('Приглашение отправлено')
    expect(screen.getByText('приглашён')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Отозвать приглашение carol' }))
    await waitFor(() => expect(screen.queryByText('carol')).toBeNull())
    await user.click(screen.getAllByRole('button', { name: 'Редактирование' })[0])
    await waitFor(() => expect(bodies(fetch).find(([method]) => method === 'PATCH')).toEqual(['PATCH', '/api/storages/s1/grants/g1', { recursive: true, can_read: true, can_upload: true, can_delete: true }]))
    expect(bodies(fetch).find(([method]) => method === 'PUT')).toEqual([
      'PUT',
      '/api/storages/s1/grants',
      { login: 'carol', path: 'tcloud/s1/photos', recursive: true, can_read: true, can_upload: false, can_delete: false },
    ])
    await user.click(screen.getAllByRole('button', { name: 'Забрать доступ' })[0])
    await waitFor(() => expect(screen.queryByText('bob')).toBeNull())
    expect(bodies(fetch).some(([method, url]) => method === 'DELETE' && url === '/api/storages/s1/grants/g1')).toBe(true)
  })

  it('maps storage_mismatch', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => (init.method === 'PUT' ? json(422, { error: { code: 'storage_mismatch', message: 'x' } }) : json(200, []))))
    renderApp(<ShareStorage storage={storage} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Поделиться' }))
    await user.type(screen.getByLabelText('Логин пользователя'), 'ghost')
    await user.click(screen.getByRole('button', { name: 'Пригласить' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Папка не из этого хранилища'))
  })

  it('explains the hourly invitation limit inline', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => (init.method === 'PUT' ? json(429, { error: { code: 'rate_limited', message: 'x', retry_after: 60 } }) : json(200, []))))
    renderApp(<ShareStorage storage={storage} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Поделиться' }))
    await user.type(screen.getByLabelText('Логин пользователя'), 'ghost')
    await user.click(screen.getByRole('button', { name: 'Пригласить' }))
    expect(await screen.findByText(/не больше 20 в час/)).toBeTruthy()
  })
})
