import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { TorrentFile } from '@/lib/types'
import { json, renderApp } from '@/test-utils'
import { TorrentDialog, TorrentFiles } from './torrent-dialog'

afterEach(() => {
  vi.unstubAllGlobals()
})

const files: TorrentFile[] = [
  { index: 1, path: 'Disk/a.iso', size: 1024, skipped: null },
  { index: 2, path: null, size: 5, skipped: 'invalid_path' },
  { index: 3, path: 'Disk/b.txt', size: 1024, skipped: null },
]

function Chooser({ list }: { list: TorrentFile[] }) {
  const [selected, setSelected] = useState(new Set([1, 3]))
  return <TorrentFiles files={list} selected={selected} onChange={setSelected} />
}

it('shows skipped files disabled with the reason and counts the selection', async () => {
  const user = userEvent.setup()
  renderApp(<Chooser list={files} />)
  expect(screen.getByText('Недопустимое имя — файл не будет сохранён')).toBeTruthy()
  const boxes = screen.getAllByRole('checkbox')
  expect(boxes[1].hasAttribute('disabled')).toBe(true)
  expect(screen.getByText(/^Выбрано 2 из 2 · 2/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Снять все' }))
  expect(screen.getByText(/^Выбрано 0 из 2 · 0/)).toBeTruthy()
  await user.click(screen.getByText('Disk/b.txt'))
  expect(screen.getByText(/^Выбрано 1 из 2 · 1/)).toBeTruthy()
  expect(screen.queryByRole('searchbox')).toBeNull()
}, 30000)

it('offers a search over more than 50 files', () => {
  const many = Array.from({ length: 51 }, (_, i) => ({ index: i + 1, path: `Disk/file${i + 1}.bin`, size: 1, skipped: null }))
  renderApp(<Chooser list={many} />)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'file51' } })
  expect(screen.getAllByRole('checkbox')).toHaveLength(1)
}, 30000)

it('starts the torrent into the folder with the chosen files', async () => {
  const task = { id: 't1', status: 'queued', step: 'choosing_files', path: 'Disk', source: 'torrent', batch_id: null, waiting: { code: 'torrent_files', reason: 'torrent_files', params: {}, seconds: 600 }, torrent: { name: 'Disk', info_hash: 'h' } }
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/uploads/torrents/t1') return json(200, { task, files })
    if (url === '/api/uploads/torrents/t1/start' && init?.method === 'POST') return json(202, { task: { ...task, status: 'running', step: 'downloading' }, items: [{ path: 'tcloud/s/Disk/a.iso', task: { id: 'c1' }, error: null }] })
    if (url === '/api/users/me') return json(200, { id: 'u1', role: 'user', settings: {} })
    return json(200, [])
  })
  vi.stubGlobal('fetch', fetch)
  const onOpenChange = vi.fn()
  const user = userEvent.setup()
  renderApp(<TorrentDialog folder="tcloud/s" id="t1" open onOpenChange={onOpenChange} />)
  expect(await screen.findByText(/На выбор осталось \d/, {}, { timeout: 15000 })).toBeTruthy()
  await user.click(screen.getByText('Disk/b.txt'))
  await user.click(screen.getByRole('button', { name: 'Скачать' }))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false), { timeout: 15000 })
  const call = fetch.mock.calls.find(([url]) => url === '/api/uploads/torrents/t1/start')!
  expect(JSON.parse(call[1]!.body as string)).toMatchObject({ path: 'tcloud/s', files: [1], send_as: 'file' })
}, 60000)
