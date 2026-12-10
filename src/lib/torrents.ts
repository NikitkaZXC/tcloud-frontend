import { formatBytes, formatDuration } from './format'
import { t } from './i18n'
import { localOwner, ownedBy } from './tasks'
import type { Task, TorrentFile } from './types'

export const SEARCH_FROM = 50
export const MAX_ROWS = 300
export const MAX_TARGETS = 20

export const isTorrent = (task: Pick<Task, 'source' | 'batch_id'>) => task.source === 'torrent' && task.batch_id == null

export const isChoosing = (task: Pick<Task, 'status' | 'step'>) => task.status === 'queued' && task.step === 'choosing_files'

export const storable = (files: TorrentFile[]) => files.filter((file) => file.path != null && !file.skipped)

export const allIndices = (files: TorrentFile[]) => new Set(storable(files).map((file) => file.index))

export const selectedSize = (files: TorrentFile[], selected: Set<number>) => files.reduce((sum, file) => (selected.has(file.index) ? sum + file.size : sum), 0)

export function filterFiles(files: TorrentFile[], query: string): TorrentFile[] {
  const needle = query.trim().toLocaleLowerCase()
  return needle ? files.filter((file) => (file.path ?? '').toLocaleLowerCase().includes(needle)) : files
}

export function setAll(selected: Set<number>, files: TorrentFile[], on: boolean): Set<number> {
  const next = new Set(selected)
  for (const file of storable(files)) {
    if (on) next.add(file.index)
    else next.delete(file.index)
  }
  return next
}

export function toggle(selected: Set<number>, index: number, on: boolean): Set<number> {
  const next = new Set(selected)
  if (on) next.add(index)
  else next.delete(index)
  return next
}

export const deadline = (task: Pick<Task, 'waiting'>, fetchedAt: number) =>
  task.waiting?.code === 'torrent_files' && task.waiting.seconds != null ? fetchedAt + task.waiting.seconds * 1000 : null

export const timeLeft = (until: number, now: number) => formatDuration(Math.max(0, Math.ceil((until - now) / 1000)))

export function torrentMeta(task: Pick<Task, 'status' | 'torrent'>): string | undefined {
  const torrent = task.torrent
  if (task.status !== 'running' || !torrent) return undefined
  const parts = [
    torrent.download_speed != null && t('tasks.speed', { speed: formatBytes(torrent.download_speed) }),
    torrent.peers != null && t('torrent.peers', { peers: torrent.peers, seeders: torrent.seeders ?? 0 }),
  ]
  return parts.filter(Boolean).join(' · ') || undefined
}

const KEY = 'tcloud.torrents.targets'

type Target = { id: string; folder: string; user_id: string | null }

function readTargets(): Target[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((entry) => ownedBy(entry) && typeof entry.id === 'string' && typeof entry.folder === 'string') : []
  } catch {
    return []
  }
}

function writeTargets(list: Target[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    return
  }
}

export function rememberTarget(id: string, folder: string) {
  writeTargets([{ id, folder, user_id: localOwner() }, ...readTargets().filter((entry) => entry.id !== id)].slice(0, MAX_TARGETS))
}

export const targetOf = (id: string) => readTargets().find((entry) => entry.id === id)?.folder ?? null

export const clearTargets = () => writeTargets([])
