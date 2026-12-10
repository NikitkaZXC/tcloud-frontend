import { afterEach, describe, expect, it, vi } from 'vitest'
import { json } from '@/test-utils'
import { canEmptyAll, daysLeft, nextOffset, ownsStorage, restoredText, restoreOrClash, trashPolicy, trashWhere } from './trash'
import type { TrashItem, TrashList } from './types'

afterEach(() => vi.unstubAllGlobals())

const item: TrashItem = {
  id: 'e1',
  storage_id: 's1',
  storage_name: 'Photos',
  path: 'tcloud/s1/trip/day',
  name: 'day',
  kind: 'folder',
  size: 10,
  files: 2,
  deleted_by: 'ann',
  deleted_at: '2026-12-09T10:00:00Z',
  purge_at: '2027-01-08T10:00:00Z',
  lost: false,
  lost_files: 0,
}
const user = { id: 'u1', role: 'user' as const }
const trash = { enabled: true, retention_days: 30 as const }

describe('trash', () => {
  it('pages by offset while has_more', () => {
    const page: TrashList = { items: [item, item], total: 5, limit: 2, offset: 2, has_more: true, purging: 0 }
    expect(nextOffset(page)).toBe(4)
    expect(nextOffset({ ...page, has_more: false })).toBeUndefined()
  })

  it('counts whole days left, never below zero', () => {
    const now = Date.parse('2027-01-07T11:00:00Z')
    expect(daysLeft(item.purge_at, now)).toBe(1)
    expect(daysLeft(item.purge_at, Date.parse('2026-12-09T10:00:00Z'))).toBe(30)
    expect(daysLeft(item.purge_at, Date.parse('2027-02-01T00:00:00Z'))).toBe(0)
  })

  it('names the parent folder with the storage name', () => {
    expect(trashWhere(item)).toBe('Photos › trip')
    expect(trashWhere({ ...item, path: 'tcloud/s1/day' })).toBe('Photos')
  })

  it('lets owners and admins purge', () => {
    expect(ownsStorage(user, { owner_id: 'u1' })).toBe(true)
    expect(ownsStorage(user, { owner_id: 'u2' })).toBe(false)
    expect(ownsStorage({ id: 'a', role: 'admin' }, { owner_id: 'u2' })).toBe(true)
    expect(ownsStorage(user, undefined)).toBe(false)
    expect(canEmptyAll(user, [{ owner_id: 'u2' }, { owner_id: 'u1' }])).toBe(true)
    expect(canEmptyAll(user, [{ owner_id: 'u2' }])).toBe(false)
  })

  it('knows the trash policy only for own storages', () => {
    expect(trashPolicy(user, { owner_id: 'u1' }, trash)).toBe(trash)
    expect(trashPolicy(user, { owner_id: 'u2' }, trash)).toBeNull()
    expect(trashPolicy({ id: 'r', role: 'root' }, { owner_id: null }, trash)).toBe(trash)
    expect(trashPolicy(user, { owner_id: null }, trash)).toBeNull()
  })

  it('turns a restore conflict into a question and retries with a choice', async () => {
    const fetch = vi.fn(async (url: string) =>
      url.includes('on_conflict') ? json(200, { path: item.path, kind: 'folder', restored_files: 2, lost_files: 1, replaced: 1, renamed: 0 }) : json(409, { error: { code: 'conflict', message: '', conflicts: 3 } }),
    )
    vi.stubGlobal('fetch', fetch)
    expect(await restoreOrClash(item)).toEqual({ item, suggested: null, conflicts: 3 })
    const result = await restoreOrClash(item, 'replace')
    expect(fetch.mock.calls[1][0]).toBe('/api/trash/e1/restore?on_conflict=replace')
    expect(restoredText(result as never)).toBe('Восстановлено 2 файла · потерян 1')
  })

  it('throws other restore errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(410, { error: { code: 'trash_item_lost', message: '' } })))
    await expect(restoreOrClash(item)).rejects.toMatchObject({ code: 'trash_item_lost' })
  })
})
