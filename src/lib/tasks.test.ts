import { describe, expect, it, vi } from 'vitest'
import { ApiError } from './api'
import { setLang } from './i18n'
import type { Task } from './types'
import { capTasks, clearNeedsConfirm, clearTasksUrl, forgetTask, isPending, pollInterval, REFRESH_MS, refreshFolders, reportTask, shownTasks, taskFolders, taskFraction, taskLoader, trackTask, waitingText, waitNotice, warningText } from './tasks'

describe('task progress', () => {
  it('reads the backend percent as a fraction', () => {
    expect(taskFraction({ progress: 37.5 })).toBe(0.375)
    expect(taskFraction({ progress: 100 })).toBe(1)
    expect(taskFraction({ progress: 0 })).toBe(0)
    expect(taskFraction({ progress: 140 })).toBe(1)
    expect(taskFraction({ progress: null })).toBeNull()
  })
})

describe('task reports', () => {
  it('reports a tracked task once, again after a retry', () => {
    trackTask('a')
    expect(isPending('a')).toBe(true)
    reportTask('a')
    expect(isPending('a')).toBe(false)
    trackTask('a')
    expect(isPending('a')).toBe(true)
    forgetTask('a')
    expect(isPending('a')).toBe(false)
  })
})

describe('task cap', () => {
  it('drops the oldest reported tasks and never a pending one', () => {
    expect(capTasks(['e', 'd', 'c', 'b', 'a'], ['d', 'a'], 2)).toEqual(['e', 'd', 'c', 'a'])
    expect(capTasks(['c', 'b', 'a'], ['c', 'b', 'a'], 2)).toEqual(['c', 'b', 'a'])
    expect(capTasks(['b', 'a'], [], 3)).toEqual(['b', 'a'])
  })
})

describe('shown tasks', () => {
  it('shows failed tasks first and queued ones last when there are too many', () => {
    const tasks = [{ status: 'queued' }, { status: 'running' }, { status: 'queued' }, { status: 'failed' }] as Task[]
    expect(shownTasks(tasks, 4)).toEqual(tasks)
    expect(shownTasks(tasks, 3).map((task) => task.status)).toEqual(['failed', 'running', 'queued'])
  })
})

describe('task folders', () => {
  it('lists the parent folder and its ancestors once, skipping archives', () => {
    const archive = { name: 'a.zip', format: 'zip' as const, files: 1, size: 1, expires_at: null }
    expect(
      taskFolders([
        { path: '/s1/a/b/x.txt', archive: null },
        { path: '/s1/a/y.txt', archive: null },
        { path: '/s2/z.txt', archive: null },
        { path: '/s3/docs', archive },
      ]),
    ).toEqual(['/s1/a/b', '/s1/a', '/s1', '/s2'])
    expect(taskFolders([{ path: '/s1/a/x.txt', archive: null, file: null } as Task])).toEqual(['/s1/a', '/s1'])
  })
})

describe('folder refresh', () => {
  it('batches finished uploads into one refresh per window', () => {
    vi.useFakeTimers()
    const flush = vi.fn()
    refreshFolders(['/s1/a', '/s1'], flush)
    refreshFolders(['/s1/a', '/s1'], flush)
    refreshFolders(['/s2'], flush)
    refreshFolders([], flush)
    vi.advanceTimersByTime(REFRESH_MS - 1)
    expect(flush).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(flush).toHaveBeenCalledOnce()
    expect(flush).toHaveBeenCalledWith(['/s1/a', '/s1', '/s2'])
    refreshFolders(['/s3'], flush)
    vi.advanceTimersByTime(REFRESH_MS)
    expect(flush).toHaveBeenLastCalledWith(['/s3'])
    vi.useRealTimers()
  })
})

describe('task polling', () => {
  it('polls queued tasks slower than running ones', () => {
    expect(pollInterval('queued')).toBe(5000)
    expect(pollInterval('running')).toBe(1000)
    expect(pollInterval(undefined)).toBe(1000)
  })
})

describe('task codes', () => {
  it('translates warnings and waiting by code and falls back to the message', () => {
    setLang('en')
    expect(warningText({ code: 'archive_file_gone', params: { name: 'a/b.txt' }, message: 'x' })).toBe('a/b.txt: no longer in Telegram, left out of the archive')
    expect(warningText({ code: 'archive_files_deleted', params: { count: 2 }, message: 'x' })).toBe('2 selected files were deleted before the archive was built')
    expect(warningText({ code: 'too_big_to_scan', params: { limit: 2 * 1024 ** 3 }, message: 'x' })).toBe('The file exceeds the antivirus limit (2.0 GB) — accepted without a virus scan')
    expect(warningText({ code: 'scan_skipped', params: { reason: 'requested' }, message: 'x' })).toBe('Accepted without an antivirus scan (your choice)')
    expect(warningText({ code: 'scan_skipped', params: { reason: 'disabled' }, message: 'x' })).toContain('turned off by the administrator')
    expect(warningText({ code: 'other', params: {}, message: 'legacy text' })).toBe('legacy text')
    expect(warningText({ code: 'brand_new', params: {}, message: 'new text' })).toBe('new text')
    expect(waitingText({ code: 'queue', params: { queue: 'uploads.telegram' }, reason: 'queue:uploads.telegram', seconds: null })).toBe('Telegram upload queue')
    expect(waitingText({ code: 'queue', params: { queue: 'other.queue' }, reason: 'queue:other.queue', seconds: null })).toBe('queue:other.queue')
    expect(waitingText({ code: 'flood_wait', params: {}, reason: 'flood', seconds: 30 })).toBe('Telegram pause (FloodWait)')
    expect(waitingText({ code: 'send_quota', params: {}, reason: 'send_quota', seconds: 30 })).toBe('the Telegram send limit')
    setLang('ru')
    expect(warningText({ code: 'archive_files_deleted', params: { count: 5 }, message: 'x' })).toBe('5 выбранных файлов удалены до сборки архива')
  })
})

describe('wait notices', () => {
  it('tells until when Telegram or the send limit holds a task', () => {
    setLang('en')
    const now = new Date(2026, 11, 10, 9, 0).getTime()
    const later = new Date(2026, 11, 10, 14, 5).toISOString()
    expect(waitNotice({ code: 'flood_wait', params: {}, reason: 'flood_wait', seconds: 100, until: later }, now)).toBe('Telegram asked to wait until 02:05 PM')
    expect(waitNotice({ code: 'send_quota', params: {}, reason: 'send_quota', seconds: 100, until: later }, now)).toBe('Telegram send limit: will be sent after 02:05 PM')
    setLang('ru')
    expect(waitNotice({ code: 'flood_wait', params: {}, reason: 'flood_wait', seconds: 100, until: later }, now)).toBe('Telegram попросил подождать до 14:05')
    expect(waitNotice({ code: 'telegram_restricted', params: {}, reason: 'telegram_restricted', seconds: 100, until: later }, now)).toBe('Аккаунт Telegram ограничен — повторим автоматически в 14:05')
    const tomorrow = new Date(2026, 11, 11, 8, 30).toISOString()
    expect(waitNotice({ code: 'send_quota', params: {}, reason: 'send_quota', seconds: 100, until: tomorrow }, now)).toBe('Лимит отправки в Telegram: отправится после 11.12.2026, 08:30')
    expect(waitNotice({ code: 'flood_wait', params: {}, reason: 'flood_wait', seconds: 30 }, now)).toBeNull()
    expect(waitNotice({ code: 'queue', params: {}, reason: 'queue:x', seconds: null, until: later }, now)).toBeNull()
    expect(waitNotice(null, now)).toBeNull()
  })
})

describe('task loader', () => {
  it('batches ids of one tick, chunks by 100 and rejects omitted ids as 404', async () => {
    const fetchMany = vi.fn(async (ids: string[]) => ids.filter((id) => id !== 'gone').map((id) => ({ id }) as Task))
    const load = taskLoader(fetchMany, 0)
    const ids = Array.from({ length: 150 }, (_, i) => `t${i}`)
    const [first, again, gone, ...rest] = await Promise.allSettled([load('t0'), load('t0'), load('gone'), ...ids.slice(1).map(load)])
    expect(fetchMany).toHaveBeenCalledTimes(2)
    expect(fetchMany.mock.calls.map(([chunk]) => chunk.length)).toEqual([100, 51])
    expect(first).toEqual({ status: 'fulfilled', value: { id: 't0' } })
    expect(again).toEqual(first)
    expect(gone.status === 'rejected' && gone.reason instanceof ApiError && gone.reason.status).toBe(404)
    expect(rest.every((result) => result.status === 'fulfilled')).toBe(true)
  })

  it('keeps the request rate bounded for 1000 tasks polled out of step', async () => {
    vi.useFakeTimers()
    const fetchMany = vi.fn(async (ids: string[]) => ids.map((id) => ({ id }) as Task))
    const load = taskLoader(fetchMany)
    const poll = (id: string) => void load(id).then(() => setTimeout(() => poll(id), 1000))
    for (let i = 0; i < 1000; i++) setTimeout(() => poll(`t${i}`), i)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(new Set(fetchMany.mock.calls.flatMap(([ids]) => ids)).size).toBe(1000)
    expect(fetchMany.mock.calls.length).toBeLessThanOrEqual(310)
    vi.useRealTimers()
  })

  it('rejects the whole chunk when the request fails', async () => {
    const load = taskLoader(() => Promise.reject(new Error('down')), 0)
    await expect(load('a')).rejects.toThrow('down')
  })
})

describe('stored task ids', () => {
  it('ignores non-array or mixed JSON in localStorage', async () => {
    localStorage.setItem('tcloud.tasks', '{"a":1}')
    localStorage.setItem('tcloud.tasks.pending', '[1,"p",null]')
    vi.resetModules()
    const tasks = await import('./tasks')
    tasks.claimTasks('u1')
    tasks.trackTask('n')
    expect(JSON.parse(localStorage.getItem('tcloud.tasks')!)).toEqual([{ id: 'n', user_id: 'u1' }])
    expect(tasks.isPending('n')).toBe(true)
    localStorage.clear()
  })

  it('keeps only the signed-in user tasks and drops untagged ones', async () => {
    localStorage.setItem('tcloud.tasks', JSON.stringify(['old', { id: 'a', user_id: 'u1' }, { id: 'b', user_id: 'u2' }]))
    localStorage.setItem('tcloud.tasks.pending', JSON.stringify([{ id: 'a', user_id: 'u1' }, { id: 'b', user_id: 'u2' }]))
    vi.resetModules()
    const tasks = await import('./tasks')
    tasks.claimTasks('u1')
    expect(JSON.parse(localStorage.getItem('tcloud.tasks')!)).toEqual([{ id: 'a', user_id: 'u1' }])
    expect(tasks.isPending('a')).toBe(true)
    expect(tasks.isPending('b')).toBe(false)
    localStorage.clear()
  })
})

describe('clearing tasks', () => {
  it('builds repeated status params and asks only for archives or all users', () => {
    expect(clearTasksUrl('failed', false)).toBe('/tasks?status=failed')
    expect(clearTasksUrl('finished', true)).toBe('/tasks?status=failed&status=cancelled&status=done&all_users=true')
    expect(clearNeedsConfirm('cancelled', false)).toBe(false)
    expect(clearNeedsConfirm('cancelled', true)).toBe(true)
    expect(clearNeedsConfirm('finished', false)).toBe(true)
  })
})
