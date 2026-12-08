import { QueryClient } from '@tanstack/react-query'
import { act, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'
import { isPending, trackTask } from '@/lib/tasks'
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
