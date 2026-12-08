import { afterEach, describe, expect, it, vi } from 'vitest'
import { json } from '@/test-utils'
import { entryFolder, relationText, revokeAccess, rightsText, storageAccess, whoText } from './access'
import type { AccessEntry } from './types'

afterEach(() => vi.unstubAllGlobals())

const user: AccessEntry = {
  kind: 'user', id: 'g1', type: 'folder', path: 'tcloud/s1/docs', relative: 'docs', folder_id: null, file_id: null, relation: 'inside', recursive: true,
  can_read: true, can_upload: false, can_delete: false, user: { id: 'u1', login: 'bob' }, link: null,
}

describe('access', () => {
  it('labels the relation to the open folder', () => {
    expect(relationText({ relation: 'self', relative: 'docs', type: 'folder' }, 'Box')).toBe('эта папка')
    expect(relationText({ relation: 'self', relative: '', type: 'storage' }, 'Box')).toBe('это хранилище')
    expect(relationText({ relation: 'inside', relative: 'docs/a', type: 'folder' }, 'Box')).toBe('вложенная: docs/a')
    expect(relationText({ relation: 'above', relative: '', type: 'storage' }, 'Box')).toBe('унаследовано от Box')
  })

  it('navigates a file entry to its folder', () => {
    expect(entryFolder({ type: 'file', path: 'tcloud/s1/docs/a.txt' })).toBe('tcloud/s1/docs')
    expect(entryFolder({ type: 'folder', path: 'tcloud/s1/docs' })).toBe('tcloud/s1/docs')
  })

  it('describes who and rights', () => {
    expect(whoText(user)).toBe('bob')
    expect(rightsText(user)).toBe('Просмотр')
    expect(rightsText({ ...user, can_upload: true, recursive: false })).toContain('только файлы папки')
    const link = { ...user, kind: 'link' as const, user: null, can_upload: true, link: { label: null } as AccessEntry['link'] }
    expect(whoText(link)).toBe('Без названия')
    expect(rightsText(link)).toBe('Просмотр и загрузка')
    expect(whoText({ ...user, kind: 'invitation', user: null, invitation: { id: 'i1', login: 'eve', expires_at: '' } })).toBe('eve — приглашён')
  })

  it('calls the access and revoke routes', async () => {
    const fetch = vi.fn(async (_url: string) => json(200, []))
    vi.stubGlobal('fetch', fetch)
    await storageAccess('s1', 'tcloud/s1/docs')
    await revokeAccess('s1', { kind: 'user', id: 'g1' })
    await revokeAccess('s1', { kind: 'link', id: 'l1' })
    await revokeAccess('s1', { kind: 'invitation', id: 'i1' })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/storages/s1/access?path=tcloud%2Fs1%2Fdocs', '/api/storages/s1/grants/g1', '/api/shares/l1', '/api/storages/s1/invitations/i1'])
  })
})
