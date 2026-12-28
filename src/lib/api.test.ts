import type { QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, errorMessage, leaveOn401, queryRetry, queryRetryDelay, RATE_LIMIT_TOAST, retryAfter, showError, withQuery } from './api'
import { publicInfo, unlockShare } from './shares'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => vi.unstubAllGlobals())

describe('api', () => {
  it('refreshes once on 401 and repeats the request', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(401, { error: { code: 'unauthorized', message: 'no' } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(200, { ok: true }))
    vi.stubGlobal('fetch', fetch)
    await expect(api.get('/users/me')).resolves.toEqual({ ok: true })
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['/api/users/me', '/api/auth/refresh', '/api/users/me'])
  })

  it('raises the backend error code', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(409, { error: { code: 'file_changed', message: 'changed' } })))
    const error = await api.del('/files/x').catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect([error.status, error.code]).toEqual([409, 'file_changed'])
  })

  it('shows the backend message and field for 422 instead of the status line', async () => {
    const body = { error: { code: 'validation_error', message: 'invalid request', details: [{ type: 'missing', loc: ['body', 'uploads', 'priority'], msg: 'Field required' }] } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(422, body)))
    expect(errorMessage(await api.patch('/account/settings', {}).catch((e) => e))).toBe('Поле «uploads.priority»: Field required')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(422, { detail: [{ loc: ['query', 'limit'], msg: 'Input should be 20' }] })))
    expect(errorMessage(await api.get('/folders').catch((e) => e))).toBe('Поле «limit»: Input should be 20')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(422, { error: { code: 'http_error', message: 'Bad path' } })))
    expect(errorMessage(await api.get('/folders').catch((e) => e))).toBe('Bad path')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(422, { error: { code: 'validation_error', message: 'invalid request', details: [] } })))
    expect(errorMessage(await api.get('/folders').catch((e) => e))).toBe('Проверьте введённые данные')
  })

  it('does not refresh for auth calls', async () => {
    const fetch = vi.fn().mockResolvedValue(json(401, { error: { code: 'invalid_credentials', message: 'bad' } }))
    vi.stubGlobal('fetch', fetch)
    await expect(api.post('/auth/signin', {})).rejects.toBeInstanceOf(ApiError)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('refreshes and repeats other /auth/* calls on 401', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(401, { error: { code: 'token_expired', message: 'x' } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(200, []))
    vi.stubGlobal('fetch', fetch)
    await expect(api.get('/auth/sessions')).resolves.toEqual([])
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['/api/auth/sessions', '/api/auth/refresh', '/api/auth/sessions'])
    for (const url of ['/auth/refresh', '/auth/logout']) {
      const once = vi.fn().mockResolvedValue(json(401, { error: { code: 'token_expired', message: 'x' } }))
      vi.stubGlobal('fetch', once)
      await expect(api.post(url)).rejects.toMatchObject({ status: 401 })
      expect(once).toHaveBeenCalledTimes(1)
    }
  })

  it('sends a wrong current password once, without a refresh', async () => {
    const fetch = vi.fn(async (url: string) => (url === '/api/auth/refresh' ? new Response(null, { status: 204 }) : json(401, { error: { code: 'invalid_credentials', message: 'bad' } })))
    vi.stubGlobal('fetch', fetch)
    await expect(api.post('/auth/password', {})).rejects.toMatchObject({ status: 401, code: 'invalid_credentials' })
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['/api/auth/password'])
  })

  it.each(['token_expired', 'token_invalid', 'unauthorized'])('refreshes and repeats a password change once on %s', async (code) => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(401, { error: { code, message: 'x' } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(401, { error: { code: 'invalid_credentials', message: 'bad' } }))
    vi.stubGlobal('fetch', fetch)
    await expect(api.post('/auth/password', {})).rejects.toMatchObject({ code: 'invalid_credentials' })
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['/api/auth/password', '/api/auth/refresh', '/api/auth/password'])
  })

  it.each([401, 403])('keeps the original 401 when the refresh answers %s', async (status) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => json(url === '/api/auth/refresh' ? status : 401, { error: { code: 'token_expired', message: 'x' } })))
    await expect(api.get('/users/me')).rejects.toMatchObject({ status: 401, code: 'token_expired' })
  })

  it('reports a failed refresh as a temporary error, not as signed out', async () => {
    const answer = (refresh: () => Promise<Response>) =>
      vi.stubGlobal('fetch', vi.fn((url: string) => (url === '/api/auth/refresh' ? refresh() : Promise.resolve(json(401, { error: { code: 'token_expired', message: 'x' } })))))
    answer(() => Promise.reject(new TypeError('Failed to fetch')))
    const network = await api.get('/users/me').catch((e) => e)
    expect(network).toBeInstanceOf(TypeError)
    expect(queryRetry(0, network)).toBe(true)
    answer(async () => new Response('bad gateway', { status: 502 }))
    const server = await api.get('/users/me').catch((e) => e)
    expect(server).toMatchObject({ status: 502 })
    expect(queryRetry(0, server)).toBe(true)
    answer(async () => json(429, { error: { code: 'rate_limited', message: 'x', retry_after: 7 } }))
    expect(retryAfter(await api.get('/users/me').catch((e) => e))).toBe(7)
    expect(toast.error).toHaveBeenCalledWith('Слишком много запросов — повторите через 7 с', { id: RATE_LIMIT_TOAST })
    vi.mocked(toast.error).mockClear()
  })

  it('drops undefined query values', () => {
    expect(withQuery('/a', { path: 'tcloud/x y', b: undefined, c: false })).toBe('/a?path=tcloud%2Fx+y&c=false')
  })
})

describe('refreshSession', () => {
  function twoTabBackend() {
    const server = { valid: 0, cookie: 0, inFlight: 0, maxInFlight: 0, reused: 0 }
    const fetch = vi.fn(async () => {
      const sent = server.cookie
      server.maxInFlight = Math.max(server.maxInFlight, ++server.inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      server.inFlight--
      if (sent !== server.valid) {
        server.reused++
        return new Response(null, { status: 401 })
      }
      server.cookie = ++server.valid
      return new Response(null, { status: 204 })
    })
    vi.stubGlobal('fetch', fetch)
    return { server, fetch }
  }

  async function openTab() {
    vi.resetModules()
    return import('./api')
  }

  function stubLocks(locks: unknown) {
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  }

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'locks')
  })

  it('never sends two refreshes at once from two tabs', async () => {
    const tails = new Map<string, Promise<unknown>>()
    stubLocks({
      request: (name: string, callback: () => Promise<unknown>) => {
        const result = (tails.get(name) ?? Promise.resolve()).then(callback)
        tails.set(name, result.catch(() => null))
        return result
      },
    })
    const { server, fetch } = twoTabBackend()
    const first = await openTab()
    const second = await openTab()
    expect(first.refreshSession).not.toBe(second.refreshSession)
    await expect(Promise.all([first.refreshSession(), first.refreshSession(), second.refreshSession()])).resolves.toEqual([true, true, true])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(server).toMatchObject({ maxInFlight: 1, reused: 0 })
  })

  it('refreshes once per tab without Web Locks', async () => {
    stubLocks(undefined)
    const { fetch } = twoTabBackend()
    const tab = await openTab()
    await expect(Promise.all([tab.refreshSession(), tab.refreshSession()])).resolves.toEqual([true, true])
    expect(fetch).toHaveBeenCalledTimes(1)
    await expect(tab.refreshSession()).resolves.toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe('quota errors', () => {
  afterEach(() => vi.mocked(toast.error).mockClear())

  it('formats counts, bytes and durations from the error body', () => {
    expect(errorMessage(new ApiError(429, { code: 'too_many_upload_sessions', message: 'x', limit: 10 }))).toBe('Слишком много незаконченных загрузок (не больше 10) — завершите или отмените часть')
    expect(errorMessage(new ApiError(507, { code: 'temp_quota_exceeded', message: 'x', limit: 1024 ** 3, used: 512 * 1024 ** 2 }))).toBe('Ваше место для временных файлов занято: 512,0 MB из 1,0 GB — дождитесь окончания загрузок и архивов')
    expect(errorMessage(new ApiError(413, { code: 'body_too_large', message: 'x', limit: 1048576 }))).toBe('Запрос слишком большой для сервера')
    const daily = new ApiError(429, { code: 'daily_upload_limit', message: 'x', retry_after: 3700, limit: 50 * 1024 ** 3, used: 49 * 1024 ** 3 })
    expect(errorMessage(daily)).toBe('Дневной лимит загрузок исчерпан: 49,0 GB из 50,0 GB, снова через 1 ч 1 мин')
    expect(retryAfter(daily)).toBeNull()
    const create = new ApiError(429, { code: 'telegram_limit', message: 'x', retry_after: 60, limit: 10 })
    expect(errorMessage(create)).toBe('Telegram-лимит на сегодня исчерпан (10) — снова через 1 мин')
    expect(retryAfter(create)).toBeNull()
  })

  it('shows quota 429s as their own error, not the shared rate limit toast', async () => {
    const body = { error: { code: 'daily_upload_limit', message: 'x', retry_after: 42, limit: 50 * 1024 ** 3, used: 49 * 1024 ** 3 } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 429, headers: { 'Retry-After': '42' } })))
    const error = await api.post('/uploads/from-url', {}).catch((e) => e)
    expect(toast.error).not.toHaveBeenCalled()
    expect(retryAfter(error)).toBeNull()
    expect(queryRetry(0, error)).toBe(false)
    showError(error)
    expect(toast.error).toHaveBeenCalledWith('Дневной лимит загрузок исчерпан: 49,0 GB из 50,0 GB, снова через 42 с')
  })

  it('reads a proxy 413 without a JSON body as body_too_large', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>413</html>', { status: 413, statusText: 'Request Entity Too Large' })))
    expect((await api.post('/folders/archive/selection', {}).catch((e) => e)).code).toBe('body_too_large')
  })
})

describe('rate limit', () => {
  afterEach(() => vi.mocked(toast.error).mockClear())

  const limited = (body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status: 429, headers: { 'Content-Type': 'application/json', ...headers } })

  it('shows one deduplicated toast with retry_after and skips the generic error toast', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(limited({ error: { code: 'rate_limited', message: 'slow', retry_after: 7 } }, { 'Retry-After': '7' })))
    const error = await api.get('/files').catch((e) => e)
    await api.get('/files').catch(() => null)
    expect(retryAfter(error)).toBe(7)
    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ['Слишком много запросов — повторите через 7 с', { id: RATE_LIMIT_TOAST }],
      ['Слишком много запросов — повторите через 7 с', { id: RATE_LIMIT_TOAST }],
    ])
    showError(error)
    expect(toast.error).toHaveBeenCalledTimes(2)
  })

  it('names a Telegram flood wait instead of blaming the user', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(limited({ error: { code: 'flood_wait', message: 'x', retry_after: 3700 } })))
    await api.post('/users/u1/approve').catch(() => null)
    expect(vi.mocked(toast.error).mock.calls).toEqual([['Telegram попросил подождать — повторите через 1 ч 1 мин', { id: RATE_LIMIT_TOAST }]])
  })

  it('leaves a public share unlock 429 to the inline countdown', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(limited({ error: { code: 'rate_limited', message: 'slow', retry_after: 9 } }, { 'Retry-After': '9' })))
    const error = await unlockShare('tok', 'password1').catch((e) => e)
    expect(retryAfter(error)).toBe(9)
    expect(toast.error).not.toHaveBeenCalled()
    await publicInfo('tok').catch(() => null)
    expect(toast.error).toHaveBeenCalledWith('Слишком много запросов — повторите через 9 с', { id: RATE_LIMIT_TOAST })
  })

  it('falls back to the Retry-After header and leaves sign-in errors to the form', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(limited({ detail: 'x' }, { 'Retry-After': '12' })))
    expect(retryAfter(await api.get('/tasks/counts').catch((e) => e))).toBe(12)
    vi.mocked(toast.error).mockClear()
    await api.post('/auth/signin', {}).catch(() => null)
    expect(toast.error).not.toHaveBeenCalled()
    await api.post('/auth/password', {}).catch(() => null)
    expect(toast.error).toHaveBeenCalledWith('Слишком много запросов — повторите через 12 с', { id: RATE_LIMIT_TOAST })
  })

  it('retries a 429 query only after retry_after seconds', () => {
    const error = new ApiError(429, { code: 'rate_limited', message: 'x', retry_after: 30 })
    expect(queryRetry(0, error)).toBe(true)
    expect(queryRetry(3, error)).toBe(false)
    expect(queryRetryDelay(0, error)).toBe(30000)
    expect(queryRetry(0, new ApiError(404, { code: 'not_found', message: 'x' }))).toBe(false)
    expect(queryRetry(1, new ApiError(500, { code: 'x', message: 'x' }))).toBe(true)
    expect(queryRetryDelay(1, new TypeError('net'))).toBe(2000)
    expect(retryAfter(new ApiError(409, { code: 'x', message: 'x' }))).toBeNull()
  })
})

describe('leaveOn401', () => {
  const router = (pathname: string) => ({ state: { location: { pathname, search: '?x=1' } }, navigate: vi.fn() })
  const client = () => ({ clear: vi.fn() }) as unknown as QueryClient

  it('clears the cache and goes to /login once on a 401 after a failed refresh', () => {
    const r = router('/files')
    const c = client()
    leaveOn401(new ApiError(401, { code: 'token_expired', message: 'x' }), c, r)
    expect(c.clear).toHaveBeenCalledTimes(1)
    expect(r.navigate).toHaveBeenCalledWith('/login', { replace: true, state: { from: '/files?x=1' } })
  })

  it('ignores wrong passwords, other errors and errors already on /login', () => {
    for (const [error, path] of [
      [new ApiError(401, { code: 'invalid_credentials', message: 'x' }), '/account'],
      [new ApiError(403, { code: 'forbidden', message: 'x' }), '/files'],
      [new ApiError(401, { code: 'unauthorized', message: 'x' }), '/login'],
      [new ApiError(401, { code: 'share_password_required', message: 'x' }), '/s/abc'],
    ] as const) {
      const r = router(path)
      const c = client()
      leaveOn401(error, c, r)
      expect([c.clear, r.navigate].map((f) => vi.mocked(f).mock.calls.length)).toEqual([0, 0])
    }
  })
})

it('translates every backend error code the UI can meet', () => {
  for (const code of ['token_expired', 'token_invalid', 'invalid_cursor', 'previews_disabled', 'cross_site_request', 'internal', 'interrupted', 'lost', 'client_disconnected', 'share_not_found', 'share_password_required', 'share_password_invalid', 'share_link_not_found', 'share_invalid_mode', 'share_forbidden', 'share_quota_exceeded', 'length_required', 'rate_limited']) {
    expect(errorMessage(new ApiError(400, { code, message: 'raw' })), code).not.toContain('raw')
  }
})
