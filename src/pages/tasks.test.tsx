import { QueryClient } from '@tanstack/react-query'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me, Task } from '@/lib/types'
import { json, renderApp } from '@/test-utils'
import { ClearTasks, TaskCard } from './tasks'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const task = (id: string, extra: Partial<Task> = {}) =>
  ({ id, status: 'failed', stage: 'downloading', step: null, priority: 'normal', path: 'tcloud/s/a.txt', bytes_done: 0, bytes_total: null, progress: null, warnings: [], warning_details: [], archive: null, file: null, cancel_requested: false, error: null, ...extra }) as unknown as Task

function show(card: Task, role: Me['role'] = 'user') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['me'], { role } as Me)
  return renderApp(<TaskCard task={card} />, { client })
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => json(200, [])))
  Element.prototype.scrollIntoView ??= () => {}
  Element.prototype.hasPointerCapture ??= () => false
})

describe('TaskCard', () => {
  it('offers retry only when the backend says the task is retryable', () => {
    show(task('u1', { source: 'url', retryable: true }))
    expect(screen.getAllByRole('button', { name: 'Повторить' })).toHaveLength(1)
    show(task('d1', { source: 'device', retryable: false }))
    show(task('x1', { status: 'cancelled', source: 'url', retryable: false }))
    expect(screen.getAllByRole('button', { name: 'Повторить' })).toHaveLength(1)
  })

  it('disables high priority for non-admins', async () => {
    show(task('q1', { status: 'queued' }), 'user')
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    expect((await screen.findByRole('option', { name: /высокий/ })).getAttribute('aria-disabled')).toBe('true')
  })

  it('enables high priority for admins', async () => {
    show(task('q2', { status: 'queued' }), 'admin')
    await screen.findByRole('combobox')
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    expect((await screen.findByRole('option', { name: /высокий/ })).getAttribute('aria-disabled')).toBeNull()
  })
})

describe('ClearTasks', () => {
  const calls = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => String(url))

  function showClear(role: Me['role']) {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { deleted: 3 })))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    client.setQueryData(['me'], { role } as Me)
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    renderApp(<ClearTasks />, { client })
    return { user: userEvent.setup(), invalidate }
  }

  it('clears failed tasks at once and refreshes the lists', async () => {
    const { user, invalidate } = showClear('user')
    await user.click(screen.getByRole('button', { name: /Очистить/ }))
    expect(screen.queryByRole('menuitemcheckbox')).toBeNull()
    await user.click(screen.getByRole('menuitem', { name: 'Упавшие' }))
    await waitFor(() => expect(calls()).toEqual(['/api/tasks?status=failed']))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Удалено 3 задачи'))
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['task'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['task-counts'] })
  })

  it('asks before clearing every finished task', async () => {
    const { user } = showClear('user')
    await user.click(screen.getByRole('button', { name: /Очистить/ }))
    await user.click(screen.getByRole('menuitem', { name: 'Все завершённые' }))
    expect(calls()).toEqual([])
    expect(await screen.findByText(/Готовые архивы тоже удалятся/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Удалить' }))
    await waitFor(() => expect(calls()).toEqual(['/api/tasks?status=failed&status=cancelled&status=done']))
  })

  it('lets root clear tasks of all users after a confirm', async () => {
    const { user } = showClear('root')
    await user.click(screen.getByRole('button', { name: /Очистить/ }))
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Всех пользователей' }))
    await user.click(screen.getByRole('menuitem', { name: 'Отменённые' }))
    expect(await screen.findByText(/у всех пользователей/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Удалить' }))
    await waitFor(() => expect(calls()).toEqual(['/api/tasks?status=cancelled&all_users=true']))
  })
})
