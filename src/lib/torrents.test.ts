import { afterEach, describe, expect, it } from 'vitest'
import { claimTasks } from './tasks'
import { allIndices, clearTargets, deadline, filterFiles, isChoosing, isTorrent, MAX_TARGETS, rememberTarget, selectedSize, setAll, storable, targetOf, timeLeft, toggle, torrentMeta } from './torrents'
import type { Task, TorrentFile } from './types'

const files: TorrentFile[] = [
  { index: 1, path: 'Disk/a.iso', size: 100, skipped: null },
  { index: 2, path: null, size: 5, skipped: 'invalid_path' },
  { index: 4, path: 'Disk/docs/readme.txt', size: 10, skipped: null },
]

describe('torrent file choice', () => {
  it('selects only storable files', () => {
    expect(storable(files).map((f) => f.index)).toEqual([1, 4])
    expect([...allIndices(files)]).toEqual([1, 4])
  })

  it('sums the chosen sizes', () => {
    expect(selectedSize(files, new Set([1, 4]))).toBe(110)
    expect(selectedSize(files, new Set())).toBe(0)
  })

  it('filters by path, case-insensitive, and keeps all on an empty query', () => {
    expect(filterFiles(files, ' README ').map((f) => f.index)).toEqual([4])
    expect(filterFiles(files, '')).toBe(files)
  })

  it('selects all or none of the given files without touching the rest', () => {
    expect([...setAll(new Set([4]), [files[0], files[1]], true)].sort()).toEqual([1, 4])
    expect([...setAll(new Set([1, 4]), [files[0]], false)]).toEqual([4])
    expect([...toggle(new Set([1]), 4, true)]).toEqual([1, 4])
    expect([...toggle(new Set([1]), 1, false)]).toEqual([])
  })
})

describe('torrent tasks', () => {
  it('tells the parent torrent from its children', () => {
    expect(isTorrent({ source: 'torrent', batch_id: null })).toBe(true)
    expect(isTorrent({ source: 'torrent', batch_id: 'p' })).toBe(false)
    expect(isTorrent({ source: 'url', batch_id: null })).toBe(false)
    expect(isChoosing({ status: 'queued', step: 'choosing_files' })).toBe(true)
    expect(isChoosing({ status: 'running', step: 'downloading' })).toBe(false)
  })

  it('counts down the choice from the fetch time', () => {
    const task = { waiting: { code: 'torrent_files', reason: 'torrent_files', params: {}, seconds: 90 } } as Pick<Task, 'waiting'>
    expect(deadline(task, 1000)).toBe(91000)
    expect(deadline({ waiting: null }, 1000)).toBeNull()
    expect(timeLeft(91000, 30000)).toBe('1:01')
    expect(timeLeft(1000, 5000)).toBe('0:00')
  })

  it('shows speed and peers only while downloading', () => {
    const torrent = { name: 'x', info_hash: 'h', size: 1, files: 1, peers: 3, seeders: 2, download_speed: 1024, upload_speed: 0 }
    expect(torrentMeta({ status: 'running', torrent })).toContain('3')
    expect(torrentMeta({ status: 'queued', torrent })).toBeUndefined()
    expect(torrentMeta({ status: 'running', torrent: null })).toBeUndefined()
  })
})

describe('torrent targets', () => {
  afterEach(() => localStorage.clear())

  it('remembers the folder per user and caps the list', () => {
    claimTasks('u1')
    rememberTarget('t1', 'tcloud/s/a')
    expect(targetOf('t1')).toBe('tcloud/s/a')
    claimTasks('u2')
    expect(targetOf('t1')).toBeNull()
    for (let i = 0; i < MAX_TARGETS + 5; i++) rememberTarget(`x${i}`, 'tcloud/s')
    expect(JSON.parse(localStorage.getItem('tcloud.torrents.targets')!)).toHaveLength(MAX_TARGETS)
    clearTargets()
    expect(targetOf(`x${MAX_TARGETS}`)).toBeNull()
  })
})
