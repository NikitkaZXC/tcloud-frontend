import { QueryClient } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '@/lib/types'
import { json, renderApp } from '@/test-utils'
import { FolderView } from './folder-view'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() } }))

const PATH = 'tcloud/s1/docs'
const NAMES = ['a', 'b', 'c', 'd']
const undo = { action: expect.objectContaining({ label: 'Отменить' }) }

async function deleteAll(replies: Record<string, () => Response>) {
  const left = new Set(NAMES)
  const sent: string[] = []
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost')
    if (init?.method === 'DELETE') {
      const name = searchParams.get('path')!.split('/').pop()!
      sent.push(name)
      if (replies[name]) return replies[name]()
      left.delete(name)
      return json(200, { path: `${PATH}/${name}`, deleted_files: 0, trash_id: `t-${name}` })
    }
    if (pathname === '/api/folders') {
      const items = [...left].map((name) => ({ type: 'folder', id: name, path: `${PATH}/${name}`, name, size: 0, files: 0, created_at: '', updated_at: '', access: null }))
      return json(200, { path: PATH, size: 0, total_files: 0, total_folders: items.length, direct_files: 0, next_cursor: null, items })
    }
    return json(200, [])
  }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['me'], { id: 'me', role: 'user', grants: [], settings: {} } as unknown as Me)
  renderApp(<FolderView path={PATH} />, { client, path: `/files?path=${PATH}` })
  const user = userEvent.setup()
  for (const name of NAMES) await user.click(await screen.findByRole('checkbox', { name: `Выбрать «${name}»` }))
  await user.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Удалить' }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Удалить' }))
  await waitFor(() => expect(screen.queryAllByRole('checkbox', { name: /^Выбрать «/ })).toHaveLength(left.size))
  return sent
}

const selected = () => NAMES.filter((name) => screen.queryByRole('checkbox', { name: `Выбрать «${name}»`, checked: true }))

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.unstubAllGlobals())

describe('deleting the selection', () => {
  it('stops at the first 429 and keeps the rest selected', async () => {
    const sent = await deleteAll({ c: () => json(429, { error: { code: 'rate_limited', message: 'x', retry_after: 480 } }) })
    expect(sent).toEqual(['a', 'b', 'c'])
    expect(selected()).toEqual(['c', 'd'])
    expect(toast.dismiss).toHaveBeenCalledWith('rate-limited')
    expect(vi.mocked(toast.error).mock.lastCall).toEqual([
      expect.stringMatching(/^Перемещено в корзину 2 объекта\. Не удалено 2 объекта, они остались выделенными: Слишком много запросов — повторите через 8 мин$/),
      undo,
    ])
    expect(toast.success).not.toHaveBeenCalled()
  })

  it.each([
    [404, 'folder_not_found', /Не удалён 1 объект, он остался выделенным: /],
    [500, 'internal_error', /Не удалён 1 объект, он остался выделенным: /],
  ])('goes on after a %s and keeps that item selected', async (status, code, text) => {
    const sent = await deleteAll({ b: () => json(status, { error: { code, message: 'x' } }) })
    expect(sent).toEqual(NAMES)
    expect(selected()).toEqual(['b'])
    expect(vi.mocked(toast.error).mock.calls).toEqual([[expect.stringMatching(text), undo]])
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('shows one message for equal errors when nothing was deleted', async () => {
    const fail = () => json(500, { error: { code: 'internal_error', message: 'x' } })
    await deleteAll({ a: fail, b: fail, c: fail, d: fail })
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(selected()).toEqual(NAMES)
    expect(vi.mocked(toast.error).mock.calls).toEqual([[expect.stringMatching(/^Не удалено 4 объекта, они остались выделенными: [^;]+$/)]])
  })

  it('clears the selection when everything is deleted', async () => {
    const sent = await deleteAll({})
    expect(sent).toEqual(NAMES)
    expect(screen.queryByRole('toolbar')).toBeNull()
    expect(vi.mocked(toast.success).mock.calls).toEqual([['Перемещено в корзину 4 объекта', undo]])
    expect(toast.error).not.toHaveBeenCalled()
  })
})
