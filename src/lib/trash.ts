import { api, ApiError } from './api'
import { t } from './i18n'
import { foundLocation, storageName } from './names'
import type { Settings } from './settings'
import type { Me, Storage, TrashItem, TrashList, TrashPurge, TrashRestore } from './types'

export const TRASH_KEY = ['trash'] as const
export const TRASH_COUNT_KEY = ['trash', 'count'] as const
export const TRASH_PAGE = 50
export const TRASH_PURGING_POLL_MS = 5000
export const RESTORED = [['trash'], ['folder'], ['storages'], ['account'], ['activity'], ['search'], ['mimes']]
export const DELETED = RESTORED

const DAY_MS = 86_400_000

export const trashListKey = (storageId: string) => ['trash', 'list', storageId] as const

export function fetchTrash(storageId: string, offset = 0, limit: number = TRASH_PAGE): Promise<TrashList> {
  return api.get<TrashList>('/trash', { storage_id: storageId || undefined, limit, offset })
}

export const restoreTrash = (id: string, onConflict?: 'replace' | 'keep_both') => api.post<TrashRestore>(`/trash/${id}/restore`, undefined, { on_conflict: onConflict })
export const purgeEntry = (id: string) => api.del<TrashPurge>(`/trash/${id}`)
export const emptyTrash = (storageId?: string) => api.del<TrashPurge>('/trash', { storage_id: storageId || undefined })

export function nextOffset(last: TrashList): number | undefined {
  return last.has_more ? last.offset + last.items.length : undefined
}

export function daysLeft(purgeAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((Date.parse(purgeAt) - now) / DAY_MS))
}

const isStorageRoot = (item: TrashItem) => item.path.split('/').length <= 2

export function trashWhere(item: TrashItem): string {
  if (isStorageRoot(item)) return storageName({ name: item.storage_name || item.name })
  return foundLocation(item.path.split('/').slice(0, -1).join('/'), item)
}

export function trashName(item: TrashItem): string {
  return isStorageRoot(item) ? t('trash.contents', { name: trashWhere(item) }) : item.name
}

export function ownsStorage(me: Pick<Me, 'id' | 'role'> | undefined, storage: Pick<Storage, 'owner_id'> | undefined): boolean {
  if (!me || !storage) return false
  return me.role === 'root' || me.role === 'admin' || storage.owner_id === me.id
}

export function canEmptyAll(me: Pick<Me, 'id' | 'role'> | undefined, storages: Pick<Storage, 'owner_id'>[]): boolean {
  return storages.some((storage) => ownsStorage(me, storage))
}

export function trashPolicy(me: Pick<Me, 'id' | 'role'> | undefined, storage: Pick<Storage, 'owner_id'> | undefined, trash: Settings['trash']): Settings['trash'] | null {
  if (!me || !storage) return null
  const mine = storage.owner_id === me.id || (storage.owner_id === null && me.role === 'root')
  return mine ? trash : null
}

export type Clash = { item: TrashItem; suggested: string | null; conflicts: number }

export async function restoreOrClash(item: TrashItem, onConflict?: 'replace' | 'keep_both'): Promise<TrashRestore | Clash> {
  try {
    return await restoreTrash(item.id, onConflict)
  } catch (error) {
    if (onConflict || !(error instanceof ApiError && error.code === 'conflict')) throw error
    const suggested = error.body.suggested_name
    return { item, suggested: typeof suggested === 'string' ? suggested : null, conflicts: Number(error.body.conflicts) || 0 }
  }
}

export function restoredText(result: Pick<TrashRestore, 'restored_files' | 'lost_files'>): string {
  const text = t('trash.restored', { n: result.restored_files })
  return result.lost_files ? `${text} · ${t('trash.restoredLost', { n: result.lost_files })}` : text
}

export interface RestoreSummary {
  restored_files: number
  lost_files: number
  unrestored: number
}

export async function restoreMany(ids: string[]): Promise<RestoreSummary> {
  const summary = { restored_files: 0, lost_files: 0, unrestored: 0 }
  for (const id of ids) {
    try {
      const result = await restoreTrash(id)
      summary.restored_files += result.restored_files
      summary.lost_files += result.lost_files
    } catch {
      summary.unrestored++
    }
  }
  return summary
}

export function undoText(summary: RestoreSummary): string {
  if (!summary.unrestored) return restoredText(summary)
  const left = t('trash.undoLeft', { n: summary.unrestored })
  return summary.restored_files ? `${restoredText(summary)} · ${left}` : left
}
