import { QueryClient } from '@tanstack/react-query'
import { act, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'
import { clearTasks, isPending, trackTask } from '@/lib/tasks'
import { finishSending, startSending } from '@/lib/upload'
import { json, renderApp } from '@/test-utils'
import { TaskWatcher } from './task-watcher'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }))

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('reports a finished upload once and refreshes its folders, storages and search', async () => {
  const done = { id: 't1', status: 'done', path: 'tcloud/s/a/b.txt', archive: null, file: null, error: null }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.startsWith('/api/tasks?') ? json(200, { items: [done] }) : json(200, []))))
  trackTask('t1')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  renderApp(<TaskWatcher />, { client })
  await waitFor(() => expect(isPending('t1')).toBe(false))
  const keys = () => invalidate.mock.calls.map(([filter]) => JSON.stringify(filter?.queryKey))
  expect(keys()).not.toContain('["folder","tcloud/s/a"]')
  await waitFor(() => expect(keys()).toEqual(expect.arrayContaining(['["task-counts"]', '["folder","tcloud/s/a"]', '["folder","tcloud/s"]', '["storages"]', '["account"]', '["search"]', '["mimes"]'])), { timeout: 3000 })
  expect(toast.success).toHaveBeenCalledTimes(1)
})

it('asks before closing only while bytes are still being sent', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json(200, [])))
  renderApp(<TaskWatcher />)
  const closing = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect(closing()).toBe(false)
  let id = 0
  act(() => {
    id = startSending('tcloud/s/a.bin', 10)
  })
  await waitFor(() => expect(closing()).toBe(true))
  act(() => finishSending(id))
  await waitFor(() => expect(closing()).toBe(false))
})

it('announces unfinished uploads unless another tab is sending them', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json(200, [])))
  localStorage.setItem(
    'tcloud.uploads.sessions',
    JSON.stringify([{ session_id: 's1', user_id: 'u1', path: 'tcloud/s/big.iso', size: 100, name: 'big.iso', lastModified: 1, expires_at: '2999-01-01T00:00:00Z', encrypt: false }]),
  )
  const held = [{ name: 'tcloud.upload.s1', mode: 'exclusive' }]
  const query = vi.fn(async () => ({ held: [...held] }))
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { query, request: () => new Promise(() => {}) } })
  try {
    const first = renderApp(<TaskWatcher />)
    await waitFor(() => expect(query).toHaveBeenCalled())
    await act(async () => {})
    expect(toast.info).not.toHaveBeenCalled()
    first.unmount()
    held.length = 0
    renderApp(<TaskWatcher />)
    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1))
  } finally {
    Reflect.deleteProperty(navigator, 'locks')
  }
})

it.each([60, 1000])('keeps all of %i pending tasks and reports a failure of the oldest', async (count) => {
  vi.mocked(toast.error).mockClear()
  clearTasks()
  const ids = Array.from({ length: count }, (_, i) => `many-${i}`)
  const fetchTasks = vi.fn((url: string) =>
    new URL(url, 'http://localhost').searchParams.getAll('ids').map((id) => ({ id, status: id === 'many-0' ? 'failed' : 'queued', path: `tcloud/s/${id}`, archive: null, file: null, error: null })),
  )
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.startsWith('/api/tasks?') ? json(200, { items: fetchTasks(url) }) : json(200, []))))
  ids.forEach(trackTask)
  renderApp(<TaskWatcher />)
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1), { timeout: 4000 })
  expect(ids.filter(isPending)).toHaveLength(count - 1)
  expect(isPending('many-0')).toBe(false)
  expect(fetchTasks).toHaveBeenCalledTimes(Math.ceil(count / 100))
})
