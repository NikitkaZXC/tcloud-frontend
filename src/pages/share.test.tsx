import { onlineManager } from '@tanstack/react-query'
import { act, screen, waitFor } from '@testing-library/react'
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

  describe('with an upload running or done', () => {
    const upload = { ...info, can_read: false, can_upload: true, upload_bytes_left: 150 }
    let requests: { onload: () => void }[] = []

    async function start() {
      requests = []
      vi.stubGlobal(
        'XMLHttpRequest',
        class {
          upload = {}
          status = 202
          responseText = '{}'
          onload = () => {}
          open() {}
          send() {
            requests.push(this)
          }
        },
      )
      vi.stubGlobal('fetch', vi.fn(async () => json(200, upload)))
      const view = open()
      await userEvent.setup().upload(await screen.findByLabelText('Выбрать файлы'), new File(['x'.repeat(60)], 'a.bin'))
      await waitFor(() => expect(requests).toHaveLength(1))
      return view
    }

    const reconnect = () =>
      act(async () => {
        onlineManager.setOnline(false)
        onlineManager.setOnline(true)
        await new Promise((resolve) => setTimeout(resolve, 20))
      })

    it('counts sent bytes once after a reconnect', async () => {
      await start()
      await act(async () => requests[0].onload())
      expect(screen.getByText(/Осталось 90 B/)).toBeTruthy()
      vi.stubGlobal('fetch', vi.fn(async () => json(200, { ...upload, upload_bytes_left: 90 })))
      await reconnect()
      expect(screen.getByText(/Осталось 90 B/)).toBeTruthy()
    })

    it('keeps the running upload when the server is down on reconnect', async () => {
      await start()
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
      await reconnect()
      expect(screen.getByText('a.bin')).toBeTruthy()
    })

    it('keeps the page on a temporary error after an invalidation and drops it when the link is revoked', async () => {
      const { client } = await start()
      vi.stubGlobal('fetch', vi.fn(async () => json(503, { error: { code: 'internal', message: 'x' } })))
      await act(() => client.invalidateQueries({ queryKey: ['public-share', 'tok'] }))
      await waitFor(() => expect(client.getQueryState(['public-share', 'tok'])?.status).toBe('error'))
      expect(screen.getByText('a.bin')).toBeTruthy()
      vi.stubGlobal('fetch', vi.fn(async () => json(404, { error: { code: 'share_not_found', message: 'x' } })))
      await act(() => client.invalidateQueries({ queryKey: ['public-share', 'tok'] }))
      expect(await screen.findByText('Ссылка не найдена или истекла')).toBeTruthy()
    })
  })

  it('waits out a rate limit in the drop zone and sends the same file again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { ...info, can_read: false, can_upload: true })))
    const sent: string[] = []
    vi.stubGlobal('XMLHttpRequest', class {
      status = 0
      responseText = ''
      upload = {}
      onload = () => {}
      open(_: string, url: string) {
        sent.push(url)
      }
      send() {
        this.status = sent.length === 1 ? 429 : 202
        this.responseText = JSON.stringify(sent.length === 1 ? { error: { code: 'rate_limited', message: 'x', retry_after: 0.05 } } : { status: 'accepted', size: 1 })
        queueMicrotask(() => this.onload())
      }
    })
    open()
    await userEvent.setup().upload(await screen.findByLabelText('Выбрать файлы'), new File(['x'], 'a.txt'))
    expect(await screen.findByText('Загружено')).toBeTruthy()
    expect(sent).toEqual(Array(2).fill('/api/public/shares/tok/uploads?name=a.txt'))
    expect(screen.queryByRole('alert')).toBeNull()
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

  it('builds an archive of the current folder, shows progress and downloads it when done', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    let polls = 0
    const task = { id: 't1', status: 'running', stage: 'archiving', progress: 40, queue_position: null, error: null, archive: null, created_at: '', updated_at: '' }
    const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.endsWith('/archives')) return json(202, { ...task, status: 'queued', progress: null, queue_position: 2 })
      if (url.endsWith('/archives/t1')) return json(200, ++polls > 1 ? { ...task, status: 'done', stage: 'done', progress: 100, archive: { name: 'Day 1.zip', format: 'zip', files: 1, size: 3, expires_at: null } } : task)
      if (url.endsWith('/archives/t1/download')) return new Response('x', { status: 206 })
      return json(200, url.includes('/items') ? page : info)
    })
    vi.stubGlobal('fetch', fetch)
    renderApp(<SharePage />, { path: '/s/tok?path=Day%201', route: '/s/:token' })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Скачать папку/ }))
    expect(await screen.findByText(/сборка архива · 40%/)).toBeTruthy()
    const post = fetch.mock.calls.find(([url]) => url.endsWith('/archives'))!
    expect([post[1]!.method, JSON.parse(post[1]!.body as string)]).toEqual(['POST', { folders: ['Day 1'], format: 'zip' }])
    expect((await screen.findByRole('link', { name: 'Архив готов: Day 1.zip' }, { timeout: 3000 })).getAttribute('href')).toBe('/api/public/shares/tok/archives/t1/download')
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/download'))[0][1]!.headers).toEqual({ Range: 'bytes=0-0' })
    expect((screen.getByRole('button', { name: /Скачать папку/ }) as HTMLButtonElement).disabled).toBe(false)
    click.mockRestore()
  })

  it.each([
    [409, { code: 'archive_in_progress' }, 'Архив по этой ссылке уже собирается — подождите и попробуйте снова'],
    [507, { code: 'temp_quota_exceeded', used: 1, limit: 2 }, 'На сервере сейчас нет места для архива — попробуйте позже'],
    [422, { code: 'too_many_items', limit: 1000 }, 'Слишком много элементов: не больше 1000 за раз'],
    [403, { code: 'share_forbidden' }, 'Эта ссылка не позволяет такое действие'],
  ])('maps a %s archive error to text', async (status, error, text) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/archives') ? json(status, { error: { message: 'x', ...error } }) : json(200, url.includes('/items') ? page : info))))
    open()
    await userEvent.setup().click(await screen.findByRole('button', { name: /Скачать папку/ }))
    expect((await screen.findByRole('alert')).textContent).toBe(text)
  })

  it('counts down a 429 on archive start without the shared toast', async () => {
    vi.mocked(toast.error).mockClear()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/archives') ? json(429, { error: { code: 'rate_limited', message: 'x', retry_after: 60 } }) : json(200, url.includes('/items') ? page : info))))
    open()
    await userEvent.setup().click(await screen.findByRole('button', { name: /Скачать папку/ }))
    expect(((await screen.findByRole('button', { name: /Подождите/ })) as HTMLButtonElement).disabled).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('shows the failure of an archive task', async () => {
    const task = { id: 't1', status: 'failed', stage: 'archiving', progress: null, queue_position: null, error: { code: 'too_large', message: 'x', limit: 1024 }, archive: null, created_at: '', updated_at: '' }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/archives') ? json(202, { ...task, status: 'queued', error: null }) : url.endsWith('/archives/t1') ? json(200, task) : json(200, url.includes('/items') ? page : info))))
    open()
    await userEvent.setup().click(await screen.findByRole('button', { name: /Скачать папку/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Файл больше лимита сервера/)
  })

  it('archives the selection with link-relative folders and file ids, then clears it', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const more = { ...page, direct_files: 2, items: [...page.items, { ...page.items[1], id: 'f2', name: 'b.jpg' }] }
    const task = { id: 't2', status: 'done', stage: 'done', progress: 100, queue_position: null, error: null, archive: { name: 'shared.zip', format: 'zip', files: 2, size: 6, expires_at: null }, created_at: '', updated_at: '' }
    const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.endsWith('/archives')) return json(202, { ...task, status: 'queued', archive: null })
      if (url.endsWith('/archives/t2')) return json(200, task)
      if (url.endsWith('/download')) return new Response('x', { status: 206 })
      return json(200, url.includes('/items') ? more : info)
    })
    vi.stubGlobal('fetch', fetch)
    open()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Выбрать «Day 1»' }))
    await user.keyboard('{Shift>}')
    await user.click(screen.getByRole('checkbox', { name: 'Выбрать «b.jpg»' }))
    await user.keyboard('{/Shift}')
    expect(screen.getByText('Выбрано 3 из 3')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Скачать выбранное/ }))
    const post = fetch.mock.calls.find(([url]) => url.endsWith('/archives'))!
    expect(JSON.parse(post[1]!.body as string)).toEqual({ folders: ['Day 1'], files: ['f1', 'f2'], format: 'zip' })
    expect(await screen.findByRole('link', { name: 'Архив готов: shared.zip' })).toBeTruthy()
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('button', { name: /Скачать выбранное/ })).toBeNull()
    click.mockRestore()
  })

  it('downloads a single selected file directly and drops the selection on navigation', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const fetch = vi.fn(async (url: string) => (url.includes('/download') ? new Response('x', { status: 206 }) : json(200, url.includes('/items') ? page : info)))
    vi.stubGlobal('fetch', fetch)
    open()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Выбрать «<b>a</b>.jpg»' }))
    await user.click(screen.getByRole('button', { name: /Скачать выбранное/ }))
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/archives'))).toBe(false)
    await user.click(screen.getByRole('link', { name: 'Day 1' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Скачать выбранное/ })).toBeNull())
    click.mockRestore()
  })
})
