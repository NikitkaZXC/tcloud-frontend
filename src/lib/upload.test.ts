import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, RATE_LIMIT_TOAST } from './api'
import type { QueryClient } from '@tanstack/react-query'
import type { Task, UploadOptions } from './types'
import { logout } from '@/hooks/use-me'
import { abortUploads, answerConflict, type Batch, discardSession, forgetLocalUser, getConflicts, type Resolution, sendTracked, CANCELLED_HOLD_MS, cancelSending, CHUNK_RETRIES, CHUNK_SIZE, chunkRetryDelay, getPausedSessions, resumeUpload, sameFile, finishSending, getSending, isAbort, nextRate, SENDING_TICK_MS, sendingSignal, startSending, updateSending, uploadFile, withSendAs } from './upload'

describe('sending', () => {
  afterEach(() => vi.useRealTimers())

  it('tracks body progress until the upload is accepted', () => {
    vi.useFakeTimers()
    const a = startSending('tcloud/s/a.txt', 10)
    const b = startSending('tcloud/s/b.txt', 20)
    vi.advanceTimersByTime(SENDING_TICK_MS)
    updateSending(a, 5)
    expect(getSending()).toMatchObject([
      { id: a, path: 'tcloud/s/a.txt', loaded: 5, total: 10 },
      { id: b, path: 'tcloud/s/b.txt', loaded: 0, total: 20 },
    ])
    finishSending(a)
    finishSending(b)
    expect(getSending()).toEqual([])
  })

  it('throttles progress events but never drops the last one', () => {
    vi.useFakeTimers()
    const a = startSending('tcloud/s/a.txt', 10)
    updateSending(a, 3)
    expect(getSending()[0].loaded).toBe(0)
    vi.advanceTimersByTime(SENDING_TICK_MS)
    updateSending(a, 4)
    expect(getSending()[0].loaded).toBe(4)
    updateSending(a, 10)
    expect(getSending()[0].loaded).toBe(10)
    finishSending(a)
  })

  it('smooths the sending rate', () => {
    expect(nextRate({ loaded: 0, rate: null, at: 0 }, 1000, 1000)).toBe(1000)
    expect(nextRate({ loaded: 1000, rate: 1000, at: 1000 }, 3000, 2000)).toBe(1300)
    expect(nextRate({ loaded: 1000, rate: 500, at: 1000 }, 2000, 1000)).toBe(500)
  })

  it('turns encryption off for media and back on for file', () => {
    const media = withSendAs({ send_as: 'file', encrypt: true }, 'media')
    expect(media).toEqual({ send_as: 'media', encrypt: false })
    expect(withSendAs(media, 'file')).toEqual({ send_as: 'file', encrypt: true })
  })
})

describe('cancel sending', () => {
  afterEach(() => vi.useRealTimers())

  it('aborts the body upload, shows it as cancelled, then drops it', async () => {
    vi.useFakeTimers()
    const id = startSending('tcloud/s/c.txt', 10, true)
    const signal = sendingSignal(id)!
    cancelSending(id)
    expect(signal.aborted).toBe(true)
    expect(getSending()).toMatchObject([{ id, cancelled: true, encrypt: true }])
    await expect(uploadFile(new File(['x'], 'c.txt'), { path: 'tcloud/s/c.txt' } as UploadOptions, () => {}, signal)).rejects.toSatisfy(isAbort)
    finishSending(id)
    expect(getSending()).toHaveLength(1)
    vi.advanceTimersByTime(CANCELLED_HOLD_MS)
    expect(getSending()).toEqual([])
  })

  it('drops a finished upload at once', () => {
    const id = startSending('tcloud/s/d.txt', 10)
    finishSending(id)
    expect(getSending()).toEqual([])
  })
})

describe('chunked upload', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  type Reply = { status: number; body?: unknown }
  function fakeXhr(handle: (method: string, url: string) => Reply | null) {
    const calls: string[] = []
    class Fake {
      status = 0
      statusText = ''
      responseText = ''
      upload = { onprogress: null as null | ((event: { loaded: number }) => void) }
      onload: null | (() => void) = null
      onabort: null | (() => void) = null
      onerror: null | (() => void) = null
      private target = ''
      open(method: string, url: string) {
        this.target = `${method} ${url}`
      }
      aborted = false
      abort() {
        this.aborted = true
        this.onabort?.()
      }
      getResponseHeader() {
        return null
      }
      send() {
        calls.push(this.target)
        const [method, url] = this.target.split(' ')
        const reply = handle(method, url)
        if (!reply) return
        this.status = reply.status
        this.responseText = reply.body === undefined ? '' : JSON.stringify(reply.body)
        queueMicrotask(() => !this.aborted && this.onload?.())
      }
    }
    vi.stubGlobal('XMLHttpRequest', Fake)
    return calls
  }

  const big = { name: 'big.bin', size: CHUNK_SIZE + 10, lastModified: 1, slice: () => new Blob(['x']) } as unknown as File
  const session = (offset: number) => ({ session_id: 's1', user_id: 'u1', path: 'tcloud/s/big.bin', size: big.size, offset, chunk_size: CHUNK_SIZE, expires_at: '2999-01-01T00:00:00Z' })
  const options = { path: 'tcloud/s/big.bin', send_as: 'file', on_conflict: 'error', priority: 'normal', allow_unscannable: false, encrypt: true } as UploadOptions

  const queryClient = { setQueryData: vi.fn() } as unknown as QueryClient
  const limited = (code: string, retry_after: number, extra = {}): Reply => ({ status: 429, body: { error: { code, message: 'x', retry_after, ...extra } } })
  const small = new File(['x'], 'a.txt')
  const track = (id: number, file: File, batch?: Batch) =>
    sendTracked(queryClient, id, file.name, true, (onProgress, signal, onConflict) => uploadFile(file, { ...options, on_conflict: onConflict ?? 'error' }, onProgress, signal), batch)

  it.each([
    ['a small file', small, '/api/uploads'],
    ['the creation of a session', big, '/api/uploads/sessions'],
  ])('waits out a rate limit on %s and keeps the chosen conflict resolution', async (_, file, url) => {
    vi.useFakeTimers()
    const errors = vi.spyOn(toast, 'error')
    const replies: Reply[] = [
      { status: 409, body: { error: { code: 'conflict', message: 'x' } } },
      limited('rate_limited', 30),
      limited('too_many_tasks', 30),
      { status: 200, body: { id: 't-limited', status: 'queued' } },
    ]
    const calls = fakeXhr(() => replies.shift()!)
    const id = startSending('tcloud/s/a.txt', file.size)
    const done = track(id, file, { size: 1 })
    await vi.advanceTimersByTimeAsync(0)
    answerConflict(getConflicts()[0], 'keep_both')
    await vi.advanceTimersByTimeAsync(29_000)
    expect(calls).toHaveLength(2)
    expect(getSending()).toMatchObject([{ id }])
    await vi.advanceTimersByTimeAsync(31_000)
    await done
    expect(calls.map((call) => call.split(' ')[1].split('?')[0])).toEqual([url, url, url, url])
    expect(calls.map((call) => new URL(call.split(' ')[1], 'http://x').searchParams.get('on_conflict'))).toEqual(['error', 'keep_both', 'keep_both', 'keep_both'])
    expect(getSending()).toEqual([])
    expect(errors.mock.calls.every(([, data]) => data?.id === RATE_LIMIT_TOAST)).toBe(true)
  })

  it.each([small, big])('cancels at once while waiting out a rate limit', async (file) => {
    vi.useFakeTimers()
    const calls = fakeXhr(() => limited('rate_limited', 30))
    const id = startSending('tcloud/s/a.txt', file.size)
    const done = track(id, file)
    await vi.advanceTimersByTimeAsync(1000)
    const errors = vi.spyOn(toast, 'error')
    cancelSending(id)
    await done
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toHaveLength(1)
    expect(errors).not.toHaveBeenCalled()
    expect(getSending()).toEqual([])
  })

  it.each([
    ['a daily limit', limited('daily_upload_limit', 3600, { limit: 10, used: 10 }), 0],
    ['a long wait', limited('rate_limited', 3600), 1],
  ])('gives up on %s with one error naming the file', async (_, reply, dismissed) => {
    const errors = vi.spyOn(toast, 'error')
    const dismiss = vi.spyOn(toast, 'dismiss')
    const calls = fakeXhr(() => reply)
    await track(startSending('tcloud/s/a.txt', 1), small)
    expect(calls).toHaveLength(1)
    expect(errors.mock.calls.filter(([text]) => String(text).startsWith('a.txt: '))).toHaveLength(1)
    expect(dismiss).toHaveBeenCalledTimes(dismissed)
    expect(getSending()).toEqual([])
  })

  it('sends parts from the server offset and returns the queued task', async () => {
    let mismatched = false
    const calls = fakeXhr((method, url) => {
      if (method === 'POST') return { status: 201, body: session(0) }
      if (url.endsWith('offset=0') && !mismatched) {
        mismatched = true
        return { status: 409, body: { error: { code: 'offset_mismatch', message: 'x', offset: CHUNK_SIZE } } }
      }
      if (url.endsWith(`offset=${CHUNK_SIZE}`)) return { status: 202, body: { id: 's1', status: 'queued' } }
      return { status: 500 }
    })
    const progress: number[] = []
    const task = await uploadFile(big, options, (loaded) => progress.push(loaded))
    expect(task).toMatchObject({ id: 's1', status: 'queued' })
    expect(calls).toEqual([
      `POST /api/uploads/sessions?path=tcloud%2Fs%2Fbig.bin&send_as=file&on_conflict=error&priority=normal&allow_unscannable=false&encrypt=true&size=${big.size}`,
      'PUT /api/uploads/sessions/s1?offset=0',
      `PUT /api/uploads/sessions/s1?offset=${CHUNK_SIZE}`,
    ])
    expect(getPausedSessions()).toEqual([])
  })

  it('returns the skipped task when the session is not created', async () => {
    fakeXhr(() => ({ status: 200, body: { id: 't1', status: 'done' } }))
    expect(await uploadFile(big, { ...options, on_conflict: 'skip' }, () => {})).toMatchObject({ id: 't1' })
  })

  it('deletes the session on a non-retryable error', async () => {
    const calls = fakeXhr((method) => (method === 'POST' ? { status: 201, body: session(0) } : method === 'PUT' ? { status: 507, body: { error: { code: 'insufficient_storage', message: 'x' } } } : { status: 204 }))
    await expect(uploadFile(big, options, () => {})).rejects.toMatchObject({ code: 'insufficient_storage' })
    await Promise.resolve()
    expect(calls.at(-1)).toBe('DELETE /api/uploads/sessions/s1')
    expect(getPausedSessions()).toEqual([])
  })

  it('falls back to the task when the session is gone after the last part', async () => {
    fakeXhr((method, url) => {
      if (method === 'GET' && url.startsWith('/api/tasks/')) return { status: 200, body: { id: 's1', status: 'queued' } }
      return { status: 404, body: { error: { code: 'upload_session_not_found', message: 'x' } } }
    })
    const entry = { session_id: 's1', user_id: 'u1', path: 'tcloud/s/big.bin', size: big.size, name: big.name, lastModified: 1, expires_at: '2999-01-01T00:00:00Z', encrypt: true }
    expect(await resumeUpload(entry, big, () => {})).toMatchObject({ id: 's1' })
  })

  it('retries transient errors with backoff or retry_after', () => {
    expect(chunkRetryDelay(new Error('network error'), 1)).toBe(1000)
    expect(chunkRetryDelay(new Error('network error'), 3)).toBe(4000)
    expect(chunkRetryDelay(new ApiError(503, { code: 'http_error', message: 'x' }), 2)).toBe(2000)
    expect(chunkRetryDelay(new ApiError(409, { code: 'upload_session_busy', message: 'x', retry_after: 5 }), 1)).toBe(5000)
    expect(chunkRetryDelay(new ApiError(507, { code: 'insufficient_storage', message: 'x' }), 1)).toBeNull()
    expect(chunkRetryDelay(new ApiError(409, { code: 'conflict', message: 'x' }), 1)).toBeNull()
    expect(chunkRetryDelay(new DOMException('x', 'AbortError'), 1)).toBeNull()
    expect(chunkRetryDelay(new Error('network error'), CHUNK_RETRIES + 1)).toBeNull()
  })

  it('keeps the session paused when the login expires between parts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
    const calls = fakeXhr((method) => (method === 'POST' ? { status: 201, body: session(0) } : { status: 401, body: { error: { code: 'token_expired', message: 'x' } } }))
    await expect(uploadFile(big, options, () => {})).rejects.toMatchObject({ status: 401 })
    expect(calls.some((call) => call.startsWith('DELETE'))).toBe(false)
    expect(getPausedSessions().map((entry) => entry.session_id)).toEqual(['s1'])
    forgetLocalUser()
    expect(getPausedSessions()).toEqual([])
  })

  it('repeats a part when the refresh fails for a moment', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValue(new Response(null, { status: 204 })))
    let parts = 0
    fakeXhr((method) => {
      if (method === 'POST') return { status: 201, body: session(0) }
      return ++parts < 3 ? { status: 401, body: { error: { code: 'token_expired', message: 'x' } } } : { status: 202, body: { id: 's1', status: 'queued' } }
    })
    expect(await uploadFile(big, options, () => {})).toMatchObject({ id: 's1' })
    expect(parts).toBe(3)
  })

  it('waits and repeats a part while the session is busy', async () => {
    let busy = true
    const calls = fakeXhr((method) => {
      if (method === 'POST') return { status: 201, body: session(0) }
      if (busy) {
        busy = false
        return { status: 409, body: { error: { code: 'upload_session_busy', message: 'x', retry_after: 0.001 } } }
      }
      return { status: 202, body: { id: 's1', status: 'queued' } }
    })
    expect(await uploadFile(big, options, () => {})).toMatchObject({ id: 's1' })
    expect(calls.filter((call) => call.startsWith('PUT'))).toHaveLength(2)
  })

  it('cancel while the session is being created deletes it once created and sends no part', async () => {
    const controller = new AbortController()
    const calls = fakeXhr((method) => {
      if (method !== 'POST') return { status: 204 }
      controller.abort()
      return { status: 201, body: session(0) }
    })
    await expect(uploadFile(big, options, () => {}, controller.signal)).rejects.toSatisfy(isAbort)
    expect(calls.map((call) => call.split('?')[0])).toEqual(['POST /api/uploads/sessions', 'DELETE /api/uploads/sessions/s1'])
    expect(getPausedSessions()).toEqual([])
  })

  it('cancel while the session is being created ends as a cancel, not a conflict', async () => {
    const controller = new AbortController()
    fakeXhr(() => {
      controller.abort()
      return { status: 409, body: { error: { code: 'conflict', message: 'x' } } }
    })
    await expect(uploadFile(big, options, () => {}, controller.signal)).rejects.toSatisfy(isAbort)
  })

  it('stops and forgets the session when the grant is revoked', async () => {
    const calls = fakeXhr((method) => (method === 'POST' ? { status: 201, body: session(0) } : { status: 403, body: { error: { code: 'forbidden', message: 'x' } } }))
    await expect(uploadFile(big, options, () => {})).rejects.toMatchObject({ code: 'forbidden' })
    expect(calls.filter((call) => call.startsWith('PUT'))).toHaveLength(1)
    expect(calls.some((call) => call.startsWith('DELETE'))).toBe(false)
    expect(getPausedSessions()).toEqual([])
    expect(JSON.parse(localStorage.getItem('tcloud.uploads.sessions')!)).toEqual([])
  })

  it('logout aborts uploads and deletes their sessions before signing out', async () => {
    const calls = fakeXhr((method) => (method === 'POST' ? { status: 201, body: session(0) } : method === 'PUT' ? null : { status: 204 }))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(`fetch ${url}`)
      return new Response(null, { status: 204 })
    }))
    const id = startSending('tcloud/s/big.bin', big.size)
    const upload = uploadFile(big, options, () => {}, sendingSignal(id)).catch((e) => e)
    await vi.waitFor(() => expect(calls.some((call) => call.startsWith('PUT'))).toBe(true))
    await logout()
    expect(isAbort(await upload)).toBe(true)
    expect(calls.slice(-2)).toEqual(['DELETE /api/uploads/sessions/s1', 'fetch /api/auth/logout'])
    finishSending(id)
  })

  it('ending the current session aborts uploads and deletes their sessions first', async () => {
    const calls = fakeXhr((method) => (method === 'POST' ? { status: 201, body: session(0) } : method === 'PUT' ? null : { status: 204 }))
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`fetch ${init?.method} ${url}`)
      return new Response(null, { status: 204 })
    }))
    const id = startSending('tcloud/s/big.bin', big.size)
    const upload = uploadFile(big, options, () => {}, sendingSignal(id)).catch((e) => e)
    await vi.waitFor(() => expect(calls.some((call) => call.startsWith('PUT'))).toBe(true))
    await logout(() => api.del('/auth/sessions/x1'))
    expect(isAbort(await upload)).toBe(true)
    expect(calls.slice(-2)).toEqual(['DELETE /api/uploads/sessions/s1', 'fetch DELETE /api/auth/sessions/x1'])
    finishSending(id)
  })

  it('waits for session deletes no longer than the bound', async () => {
    fakeXhr(() => null)
    const pending = discardSession('s8')
    const started = Date.now()
    await abortUploads(20)
    expect(Date.now() - started).toBeLessThan(1000)
    void pending
  })

  function fakeLocks() {
    type Waiter = { name: string; mode: string; grant: () => void }
    let held: { name: string; mode: string }[] = []
    let queue: Waiter[] = []
    const blocked = (name: string, mode: string) => held.some((lock) => lock.name === name && (mode === 'exclusive' || lock.mode === 'exclusive'))
    const pump = () => {
      const ready = queue.filter((item) => !blocked(item.name, item.mode))
      queue = queue.filter((item) => !ready.includes(item))
      ready.forEach((item) => item.grant())
    }
    const locks = {
      query: async () => ({ held: [...held], pending: [] }),
      request: (name: string, ...args: [LockOptions, (lock: unknown) => unknown] | [(lock: unknown) => unknown]) =>
        new Promise((resolve, reject) => {
          const [{ mode = 'exclusive', ifAvailable = false }, run] = args.length === 2 ? args : [{} as LockOptions, args[0]]
          const grant = () => {
            const lock = { name, mode }
            held.push(lock)
            Promise.resolve(run(lock)).then(resolve, reject).finally(() => {
              held = held.filter((item) => item !== lock)
              pump()
            })
          }
          if (!blocked(name, mode)) grant()
          else if (ifAvailable) Promise.resolve(run(null)).then(resolve, reject)
          else queue.push({ name, mode, grant })
        }),
    }
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
    return {
      closeTab() {
        held = []
        pump()
      },
    }
  }

  async function openTab() {
    vi.resetModules()
    const tab = await import('./upload')
    tab.claimLocalState('u1')
    await tab.syncPausedSessions?.()
    return tab
  }

  const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
  const pausedIds = (tab: { getPausedSessions: typeof getPausedSessions }) => tab.getPausedSessions().map((entry) => entry.session_id)

  describe('in two tabs', () => {
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'locks')
      localStorage.clear()
    })

    async function sendInFirstTab() {
      let hang = true
      const calls = fakeXhr((method) => {
        if (method === 'POST') return { status: 201, body: session(0) }
        if (method === 'GET') return { status: 200, body: session(0) }
        if (method === 'DELETE') return { status: 204 }
        return hang ? null : { status: 202, body: { id: 's1', status: 'queued' } }
      })
      const a = await openTab()
      const controller = new AbortController()
      const upload = a.uploadFile(big, options, () => {}, controller.signal).catch((e) => e)
      await vi.waitFor(() => expect(calls.some((call) => call.startsWith('PUT'))).toBe(true))
      const entry = JSON.parse(localStorage.getItem('tcloud.uploads.sessions')!)[0]
      return { a, calls, controller, upload, entry, answer: () => (hang = false) }
    }

    it('neither lists nor touches an upload another tab is sending', async () => {
      fakeLocks()
      const { a, calls, controller, upload, entry } = await sendInFirstTab()
      const b = await openTab()
      expect(pausedIds(b)).toEqual([])
      const before = [...calls]
      await expect(b.discardSession('s1')).rejects.toMatchObject({ code: 'upload_session_busy' })
      await expect(b.resumeUpload(entry, big, () => {})).rejects.toMatchObject({ code: 'upload_session_busy' })
      expect(calls).toEqual(before)
      expect(JSON.parse(localStorage.getItem('tcloud.uploads.sessions')!)).toEqual([entry])
      controller.abort()
      expect(isAbort(await upload)).toBe(true)
      expect(calls.at(-1)).toBe('DELETE /api/uploads/sessions/s1')
      await settled()
      expect(pausedIds(a)).toEqual([])
      expect(pausedIds(b)).toEqual([])
    })

    it('lists the upload once its tab is closed and can discard it', async () => {
      const locks = fakeLocks()
      const { calls } = await sendInFirstTab()
      const b = await openTab()
      expect(pausedIds(b)).toEqual([])
      locks.closeTab()
      await vi.waitFor(() => expect(pausedIds(b)).toEqual(['s1']))
      await b.discardSession('s1')
      expect(calls.at(-1)).toBe('DELETE /api/uploads/sessions/s1')
      expect(pausedIds(b)).toEqual([])
    })

    it('resumes the upload of a closed tab that started after this one was opened', async () => {
      const locks = fakeLocks()
      const b = await openTab()
      const { entry, answer } = await sendInFirstTab()
      window.dispatchEvent(new StorageEvent('storage', { key: 'tcloud.uploads.sessions' }))
      await settled()
      expect(pausedIds(b)).toEqual([])
      locks.closeTab()
      await vi.waitFor(() => expect(pausedIds(b)).toEqual(['s1']))
      answer()
      expect(await b.resumeUpload(entry, big, () => {})).toMatchObject({ id: 's1' })
      await settled()
      expect(pausedIds(b)).toEqual([])
    })

    it('releases the lock when the upload fails', async () => {
      fakeLocks()
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
      fakeXhr((method) => (method === 'POST' ? { status: 201, body: session(0) } : method === 'PUT' ? { status: 401, body: { error: { code: 'token_expired', message: 'x' } } } : { status: 204 }))
      const a = await openTab()
      await expect(a.uploadFile(big, options, () => {})).rejects.toMatchObject({ status: 401 })
      await vi.waitFor(() => expect(pausedIds(a)).toEqual(['s1']))
      const b = await openTab()
      expect(pausedIds(b)).toEqual(['s1'])
      await b.discardSession('s1')
      expect(pausedIds(b)).toEqual([])
    })

    it('lists and discards every session when Web Locks is missing', async () => {
      const { calls } = await sendInFirstTab()
      const b = await openTab()
      expect(pausedIds(b)).toEqual(['s1'])
      await b.discardSession('s1')
      expect(calls.at(-1)).toBe('DELETE /api/uploads/sessions/s1')
    })
  })

  it('retries the session delete on transient errors', async () => {
    let failed = false
    const calls = fakeXhr(() => {
      if (failed) return { status: 204 }
      failed = true
      return { status: 503, body: { error: { code: 'http_error', message: 'x', retry_after: 0.001 } } }
    })
    await discardSession('s9')
    expect(calls).toEqual(['DELETE /api/uploads/sessions/s9', 'DELETE /api/uploads/sessions/s9'])
  })

  it('matches a re-picked file by name, size and modification time', () => {
    const entry = { session_id: 's', user_id: 'u1', path: 'p', size: 3, name: 'a.txt', lastModified: 5, expires_at: '', encrypt: false }
    expect(sameFile(entry, new File(['abc'], 'a.txt', { lastModified: 5 }))).toBe(true)
    expect(sameFile(entry, new File(['abc'], 'a.txt', { lastModified: 6 }))).toBe(false)
    expect(sameFile(entry, new File(['ab'], 'a.txt', { lastModified: 5 }))).toBe(false)
  })

  it('keeps only the signed-in user sessions and drops untagged ones', async () => {
    const at = new Date(Date.now() + 60000).toISOString()
    const own = { session_id: 'a', user_id: 'u1', path: 'p', size: 1, name: 'a', lastModified: 1, expires_at: at, encrypt: false }
    localStorage.setItem('tcloud.uploads.sessions', JSON.stringify([own, { ...own, session_id: 'b', user_id: 'u2' }, { ...own, session_id: 'old', user_id: undefined }]))
    vi.resetModules()
    const fresh = await import('./upload')
    fresh.claimLocalState('u1')
    expect(fresh.getPausedSessions()).toEqual([own])
    expect(JSON.parse(localStorage.getItem('tcloud.uploads.sessions')!)).toEqual([own])
    fresh.claimLocalState('u1')
    expect(fresh.getPausedSessions()).toEqual([own])
    fresh.claimLocalState('u2')
    expect(fresh.getPausedSessions()).toEqual([])
    localStorage.clear()
  })
})

describe('upload conflicts', () => {
  const queryClient = { setQueryData: vi.fn() } as unknown as QueryClient
  const conflict = new ApiError(409, { code: 'conflict', message: 'x', suggested_name: 'a-2.txt' })
  const tick = () => new Promise((resolve) => setTimeout(resolve))

  function runner(fails = 1) {
    const calls: (Resolution | undefined)[] = []
    const run = async (_: unknown, __: unknown, onConflict?: Resolution) => {
      calls.push(onConflict)
      if (calls.length <= fails) throw conflict
      return { id: `t${calls.length}`, status: 'queued' } as Task
    }
    return { calls, run }
  }

  it('waits for a choice and retries with it', async () => {
    const id = startSending('tcloud/s/a.txt', 10)
    const { calls, run } = runner()
    const done = sendTracked(queryClient, id, 'a.txt', false, run, { size: 1 })
    await tick()
    expect(getConflicts()).toMatchObject([{ id, path: 'tcloud/s/a.txt', suggested: 'a-2.txt' }])
    expect(getSending()).toMatchObject([{ id, conflict: true }])
    answerConflict(getConflicts()[0], 'keep_both')
    await done
    expect(calls).toEqual([undefined, 'keep_both'])
    expect(getConflicts()).toEqual([])
    expect(getSending()).toEqual([])
  })

  it('asks without a suggested name when the backend hides it', async () => {
    const id = startSending('tcloud/s/c.txt', 10)
    const hidden = new ApiError(409, { code: 'conflict', message: 'x' })
    const calls: (Resolution | undefined)[] = []
    const run = async (_: unknown, __: unknown, onConflict?: Resolution) => {
      calls.push(onConflict)
      if (calls.length === 1) throw hidden
      return { id: 't-hidden', status: 'queued' } as Task
    }
    const done = sendTracked(queryClient, id, 'c.txt', false, run, { size: 1 })
    await tick()
    expect(getConflicts()).toMatchObject([{ id, path: 'tcloud/s/c.txt', suggested: null }])
    answerConflict(getConflicts()[0], 'replace')
    await done
    expect(calls).toEqual([undefined, 'replace'])
  })

  it('cancel sends nothing more and drops the upload', async () => {
    const id = startSending('tcloud/s/b.txt', 10)
    const { calls, run } = runner()
    const done = sendTracked(queryClient, id, 'b.txt', false, run, { size: 1 })
    await tick()
    answerConflict(getConflicts()[0], null)
    await done
    expect(calls).toEqual([undefined])
    expect(getSending()).toEqual([])
  })

  it('aborting the upload answers its question', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const id = startSending('tcloud/s/c.txt', 10)
    const { calls, run } = runner()
    const done = sendTracked(queryClient, id, 'c.txt', false, run, { size: 1 })
    await Promise.resolve()
    await Promise.resolve()
    cancelSending(id)
    await done
    expect(calls).toEqual([undefined])
    expect(getConflicts()).toEqual([])
    vi.advanceTimersByTime(CANCELLED_HOLD_MS)
    vi.useRealTimers()
  })

  it('queues questions one by one and applies a choice to the rest of the batch', async () => {
    const batch: Batch = { size: 3 }
    const other: Batch = { size: 2 }
    const a = runner()
    const b = runner()
    const c = runner()
    const first = sendTracked(queryClient, startSending('tcloud/s/1', 1), '1', false, a.run, batch)
    const second = sendTracked(queryClient, startSending('tcloud/s/2', 1), '2', false, b.run, other)
    await tick()
    expect(getConflicts().map((item) => item.path)).toEqual(['tcloud/s/1', 'tcloud/s/2'])
    answerConflict(getConflicts()[0], 'replace', true)
    await first
    expect(getConflicts().map((item) => item.path)).toEqual(['tcloud/s/2'])
    await sendTracked(queryClient, startSending('tcloud/s/3', 1), '3', false, c.run, batch)
    expect(a.calls).toEqual([undefined, 'replace'])
    expect(c.calls).toEqual([undefined, 'replace'])
    answerConflict(getConflicts()[0], null)
    await second
    expect(b.calls).toEqual([undefined])
  })

  it('asks only once and never without a batch', async () => {
    const twice = runner(2)
    const id = startSending('tcloud/s/d', 1)
    const done = sendTracked(queryClient, id, 'd', false, twice.run, { size: 1 })
    await tick()
    answerConflict(getConflicts()[0], 'replace')
    await done
    expect(twice.calls).toEqual([undefined, 'replace'])
    const resumed = runner()
    await sendTracked(queryClient, startSending('tcloud/s/e', 1), 'e', false, resumed.run)
    expect(resumed.calls).toEqual([undefined])
    expect(getConflicts()).toEqual([])
  })

  it('treats upload_in_progress as a plain error', async () => {
    const run = vi.fn(async () => {
      throw new ApiError(409, { code: 'upload_in_progress', message: 'x' })
    })
    await sendTracked(queryClient, startSending('tcloud/s/f', 1), 'f', false, run, { size: 1 })
    expect(run).toHaveBeenCalledTimes(1)
    expect(getConflicts()).toEqual([])
  })
})
