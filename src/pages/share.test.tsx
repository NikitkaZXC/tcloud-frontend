import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { json, renderApp } from '@/test-utils'
import { SharePage } from './share'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => vi.unstubAllGlobals())

const info = { kind: 'folder', name: 'Trip', can_read: true, can_upload: false, expires_at: null, max_file_size: 100, upload_bytes_left: null, file: null }
const page = { path: '', size: 3, total_files: 1, total_folders: 1, direct_files: 1, next_cursor: null, items: [
  { type: 'folder', id: 'd1', name: 'Day 1', path: 'Day 1', size: 0, files: 0, created_at: '', updated_at: '' },
  { type: 'file', id: 'f1', name: '<b>a</b>.jpg', size: 3, mime: 'image/jpeg', kind: 'photo', width: 1, height: 1, duration: null, encrypted: false, created_at: '', updated_at: 'v' },
] }

const open = () => renderApp(<SharePage />, { path: '/s/tok', route: '/s/:token' })

describe('SharePage', () => {
  it('says the link is gone on 404 without going to /login', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(404, { error: { code: 'share_not_found', message: 'x' } })))
    const { router } = open()
    expect(await screen.findByText('Ссылка не найдена или истекла')).toBeTruthy()
    expect(router.state.location.pathname).toBe('/s/tok')
  })

  it('asks for the password and opens the link after unlock', async () => {
    let unlocked = false
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/unlock')) {
        unlocked = JSON.parse(init.body as string).password === 'pw'
        return unlocked ? new Response(null, { status: 204 }) : json(401, { error: { code: 'share_password_invalid', message: 'x' } })
      }
      if (url.includes('/items')) return json(200, page)
      return unlocked ? json(200, info) : json(401, { error: { code: 'share_password_required', message: 'x' } })
    })
    vi.stubGlobal('fetch', fetch)
    const { router } = open()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Пароль'), 'no')
    await user.click(screen.getByRole('button', { name: /Открыть/ }))
    expect(await screen.findByText('Неверный пароль')).toBeTruthy()
    await user.clear(screen.getByLabelText('Пароль'))
    await user.type(screen.getByLabelText('Пароль'), 'pw')
    await user.click(screen.getByRole('button', { name: /Открыть/ }))
    expect(await screen.findByRole('heading', { name: 'Trip' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/s/tok')
    expect(fetch.mock.calls.every(([url]) => !String(url).includes('pw') && !String(url).includes('/auth/'))).toBe(true)
  })

  it('lists the folder with names as text, folder links relative to the link', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => json(200, url.includes('/items') ? page : info)))
    open()
    expect(await screen.findByText('<b>a</b>.jpg')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Day 1' }).getAttribute('href')).toBe('/s/tok?path=Day%201')
    expect(screen.getByRole('link', { name: 'Скачать «<b>a</b>.jpg»' }).getAttribute('href')).toBe('/api/public/shares/tok/files/f1/download')
    expect(screen.queryByText('Перетащите файлы сюда')).toBeNull()
  })

  it('shows only the drop zone for an upload-only link and checks limits before sending', async () => {
    const fetch = vi.fn(async (_url: string) => json(200, { ...info, can_read: false, can_upload: true, upload_bytes_left: 150 }))
    vi.stubGlobal('fetch', fetch)
    const xhr = vi.fn()
    vi.stubGlobal('XMLHttpRequest', xhr)
    open()
    const user = userEvent.setup()
    expect(await screen.findByText('Перетащите файлы сюда')).toBeTruthy()
    expect(screen.getByText('Загруженные файлы проверяются антивирусом.')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
    await user.upload(screen.getByLabelText('Выбрать файлы'), new File(['x'.repeat(101)], 'big.bin'))
    expect(await screen.findByText(/Файл больше лимита сервера/)).toBeTruthy()
    expect(xhr).not.toHaveBeenCalled()
    await waitFor(() => expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/public/shares/tok']))
  })

  it('counts down a 429 on unlock before allowing another try', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/unlock') ? json(429, { error: { code: 'rate_limited', message: 'x', retry_after: 30 } }) : json(401, { error: { code: 'share_password_required', message: 'x' } }))))
    open()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Пароль'), 'guess')
    await user.click(screen.getByRole('button', { name: /Открыть/ }))
    const button = await screen.findByRole('button', { name: /Подождите/ })
    expect((button as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows a toast when a download is rate limited', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('/download') ? json(429, { error: { code: 'rate_limited', message: 'x', retry_after: 5 } }) : json(200, url.includes('/items') ? page : info))))
    open()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: 'Скачать «<b>a</b>.jpg»' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Слишком много запросов/)))
  })
})
