import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query'
import { act } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { trackTask } from '@/lib/tasks'
import { json, renderApp } from '@/test-utils'
import { TaskWatcher } from './task-watcher'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }))

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('lets a long listing reload finish while uploads keep finishing and still shows the last file', async () => {
  vi.useFakeTimers()
  try {
    const started = Date.now()
    const uploads = Array.from({ length: 8 }, (_, i) => ({ id: `long-${i}`, at: (i + 1) * 1000 }))
    const finished = () => uploads.filter(({ at }) => Date.now() - started >= at).map(({ id }) => id)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (!url.startsWith('/api/tasks?')) return json(200, [])
        const done = finished()
        const ids = new URL(url, 'http://localhost').searchParams.getAll('ids')
        return json(200, { items: ids.map((id) => ({ id, status: done.includes(id) ? 'done' : 'running', path: `tcloud/s/${id}`, archive: null, file: null, error: null })) })
      }),
    )
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const pages = 20
    const queryKey = ['folder', 'tcloud/s', {}]
    client.setQueryData(queryKey, { pages: Array.from({ length: pages }, () => [] as string[]), pageParams: Array.from({ length: pages }, (_, i) => i) })
    const observer = new InfiniteQueryObserver(client, {
      queryKey,
      queryFn: async ({ pageParam }) => {
        const files = pageParam === 0 ? finished() : []
        await new Promise((resolve) => setTimeout(resolve, 200))
        return files
      },
      initialPageParam: 0,
      getNextPageParam: (_last, _all, param: number) => (param + 1 < pages ? param + 1 : undefined),
      staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    const listed = () => observer.getCurrentResult().data!.pages.flat()
    uploads.forEach(({ id }) => trackTask(id))
    renderApp(<TaskWatcher />, { client })
    await act(() => vi.advanceTimersByTimeAsync(8000))
    expect(listed()).not.toEqual([])
    expect(listed()).not.toContain('long-7')
    await act(() => vi.advanceTimersByTimeAsync(12000))
    expect(listed()).toEqual(uploads.map(({ id }) => id))
    expect(client.isFetching({ queryKey })).toBe(0)
    unsubscribe()
  } finally {
    vi.useRealTimers()
  }
})
