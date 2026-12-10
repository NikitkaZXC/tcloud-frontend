import { afterEach, describe, expect, it, vi } from 'vitest'
import { json } from '@/test-utils'
import { toast } from 'sonner'
import { ApiError } from './api'
import {
  canShare,
  closeShares,
  createShare,
  deleteShare,
  EMPTY_FORM,
  formOf,
  linkBody,
  modeOf,
  MODES,
  myShares,
  presetOf,
  PRESETS,
  publicArchive,
  publicArchiveError,
  publicArchiveUrl,
  publicDownloadUrl,
  publicInfo,
  publicItems,
  publicThumbUrl,
  publicUpload,
  shareUrl,
  startPublicArchive,
  storageShares,
  unlockShare,
  updateShare,
  uploadProblem,
} from './shares'
import type { ShareLink } from './types'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

afterEach(() => vi.unstubAllGlobals())

const link = {
  id: 'l1',
  storage_id: 's1',
  kind: 'folder',
  path: 'tcloud/s1/docs',
  can_read: true,
  can_upload: true,
  has_password: true,
  label: 'team',
  expires_at: null,
  max_file_size: 10 * 1024 * 1024,
  max_upload_bytes: 1536 * 1024 * 1024,
  uploaded_bytes: 0,
  creator_login: 'ann',
} as ShareLink

const calls = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.map(([url, init]) => [init.method, url, init.body ? JSON.parse(init.body as string) : undefined])

describe('can share', () => {
  it('allows admins and root always and users only with can_share', () => {
    expect(canShare({ role: 'admin', can_share: false })).toBe(true)
    expect(canShare({ role: 'root', can_share: false })).toBe(true)
    expect(canShare({ role: 'user', can_share: true })).toBe(true)
    expect(canShare({ role: 'user', can_share: false })).toBe(false)
    expect(canShare(undefined)).toBe(false)
  })
})

describe('presets and modes', () => {
  it('maps grant presets to flags and back', () => {
    expect(PRESETS.view).toEqual({ can_read: true, can_upload: false, can_delete: false })
    expect(PRESETS.upload).toEqual({ can_read: false, can_upload: true, can_delete: false })
    expect(PRESETS.edit).toEqual({ can_read: true, can_upload: true, can_delete: true })
    for (const preset of ['view', 'upload', 'edit'] as const) expect(presetOf(PRESETS[preset])).toBe(preset)
    expect(presetOf({ can_read: true, can_upload: false, can_delete: true })).toBeNull()
  })

  it('maps link modes to flags and back', () => {
    for (const mode of ['view', 'upload', 'both'] as const) expect(modeOf(MODES[mode])).toBe(mode)
  })
})

describe('link form', () => {
  it('sends only the limits of the mode, empty fields as null, MB as bytes', () => {
    const form = { ...EMPTY_FORM, label: ' x ', password: 'pw', expires: '2030-01-02T03:04', fileMb: '1.5', totalMb: '' }
    expect(linkBody(form, 'view')).toEqual({ label: 'x', password: 'pw', expires_at: new Date('2030-01-02T03:04').toISOString() })
    expect(linkBody(form, 'upload')).toEqual({ label: 'x', password: 'pw', expires_at: new Date('2030-01-02T03:04').toISOString(), max_file_size: 1572864, max_upload_bytes: null })
    expect(linkBody(EMPTY_FORM, 'view')).toEqual({ label: null, expires_at: null })
  })

  it('keeps the password unless a new one is typed or removal is asked', () => {
    expect(linkBody(formOf(link), 'view')).not.toHaveProperty('password')
    expect(linkBody({ ...formOf(link), dropPassword: true }, 'view')).toMatchObject({ password: null })
  })

  it('prefills an edit from the link', () => {
    expect(formOf(link)).toMatchObject({ label: 'team', password: '', fileMb: '10', totalMb: '1536', expires: '' })
    const local = formOf({ ...link, expires_at: '2030-05-06T07:08:00Z' }).expires
    expect(new Date(local).toISOString()).toBe('2030-05-06T07:08:00.000Z')
  })
})

describe('upload limits', () => {
  const info = { max_file_size: 100, upload_bytes_left: 150 }
  it('checks the file size and the bytes left before sending', () => {
    expect(uploadProblem(100, info)).toBeNull()
    expect(uploadProblem(101, info)).toContain('100 B')
    expect(uploadProblem(60, info, 100)).toBe('Файл не помещается в оставшийся лимит загрузки по ссылке')
    expect(uploadProblem(10 ** 9, { max_file_size: 0, upload_bytes_left: null })).toBeNull()
  })
})

describe('management api', () => {
  it('calls the share endpoints', async () => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => (init.method === 'DELETE' ? new Response(null, { status: 204 }) : json(200, {})))
    vi.stubGlobal('fetch', fetch)
    await createShare({ path: 'tcloud/s1/docs' }, 'upload', { ...EMPTY_FORM, totalMb: '1' })
    await createShare({ file_id: 'f1' }, 'view', EMPTY_FORM)
    await storageShares('s1', { path: 'tcloud/s1/docs' })
    await storageShares('s1', { file_id: 'f1' })
    await myShares()
    await updateShare(link, { ...formOf(link), label: '' })
    await deleteShare(link)
    await closeShares({ path: 'tcloud/s1/docs' })
    expect(calls(fetch)).toEqual([
      ['POST', '/api/shares', { path: 'tcloud/s1/docs', can_read: false, can_upload: true, label: null, expires_at: null, max_file_size: null, max_upload_bytes: 1048576 }],
      ['POST', '/api/shares', { file_id: 'f1', can_read: true, can_upload: false, label: null, expires_at: null }],
      ['GET', '/api/storages/s1/shares?path=tcloud%2Fs1%2Fdocs', undefined],
      ['GET', '/api/storages/s1/shares?file_id=f1', undefined],
      ['GET', '/api/shares', undefined],
      ['PATCH', '/api/shares/l1', { label: null, expires_at: null, max_file_size: 10485760, max_upload_bytes: 1610612736 }],
      ['DELETE', '/api/shares/l1', undefined],
      ['POST', '/api/shares/close', { path: 'tcloud/s1/docs' }],
    ])
  })

  it('builds the public url from the current origin', () => {
    expect(shareUrl('abc')).toBe(`${location.origin}/s/abc`)
  })
})

describe('public api', () => {
  it('never refreshes the session on 401 and keeps the password in the body only', async () => {
    const fetch = vi.fn(async () => json(401, { error: { code: 'share_password_required', message: 'x' } }))
    vi.stubGlobal('fetch', fetch)
    await expect(publicInfo('t/1')).rejects.toBeInstanceOf(ApiError)
    await expect(unlockShare('t1', 'secret')).rejects.toMatchObject({ code: 'share_password_required' })
    await expect(publicItems('t1', { path: 'a/b', limit: 50 })).rejects.toBeInstanceOf(ApiError)
    expect(calls(fetch)).toEqual([
      ['GET', '/api/public/shares/t%2F1', undefined],
      ['POST', '/api/public/shares/t1/unlock', { password: 'secret' }],
      ['GET', '/api/public/shares/t1/items?path=a%2Fb&limit=50', undefined],
    ])
  })

  it('builds download and thumbnail urls', () => {
    expect(publicDownloadUrl('t1', 'f1')).toBe('/api/public/shares/t1/files/f1/download')
    expect(publicThumbUrl('t1', { id: 'f1', kind: 'photo', updated_at: 'v' })).toBe('/api/public/shares/t1/files/f1/thumb?v=v')
    expect(publicThumbUrl('t1', { id: 'f1', kind: 'audio', updated_at: 'v' })).toBeNull()
  })

  it('uploads the raw file and does not refresh on 401', async () => {
    const opened: string[] = []
    const sent: unknown[] = []
    class Fake {
      status = 0
      statusText = ''
      responseText = ''
      upload = { onprogress: null as null | ((event: { loaded: number }) => void) }
      onload: null | (() => void) = null
      onabort: null | (() => void) = null
      onerror: null | (() => void) = null
      open(method: string, url: string) {
        opened.push(`${method} ${url}`)
      }
      getResponseHeader() {
        return null
      }
      send(body: unknown) {
        sent.push(body)
        this.upload.onprogress?.({ loaded: 1 })
        this.status = opened.length === 1 ? 202 : 401
        this.responseText = JSON.stringify(opened.length === 1 ? { status: 'accepted', size: 1 } : { error: { code: 'share_password_required', message: 'x' } })
        queueMicrotask(() => this.onload?.())
      }
    }
    vi.stubGlobal('XMLHttpRequest', Fake)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const file = new File(['x'], 'a b.txt')
    const progress: number[] = []
    await expect(publicUpload('t1', file, 'sub', (n) => progress.push(n))).resolves.toEqual({ status: 'accepted', size: 1 })
    await expect(publicUpload('t1', file, '', () => {})).rejects.toMatchObject({ status: 401 })
    expect(opened).toEqual(['POST /api/public/shares/t1/uploads?name=a+b.txt&path=sub', 'POST /api/public/shares/t1/uploads?name=a+b.txt'])
    expect(sent[0]).toBe(file)
    expect(progress).toEqual([1])
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('public archives', () => {
  it('starts, polls and downloads through the link routes without the shared 429 toast', async () => {
    const fetch = vi.fn(async (url: string) => (url.endsWith('/archives') ? json(429, { error: { code: 'rate_limited', message: 'x', retry_after: 9 } }) : json(200, { id: 't1' })))
    vi.stubGlobal('fetch', fetch)
    vi.mocked(toast.error).mockClear()
    await expect(startPublicArchive('a/b', { folders: [''], format: 'zip' })).rejects.toBeInstanceOf(ApiError)
    await publicArchive('a/b', 't1')
    expect(calls(fetch)).toEqual([
      ['POST', '/api/public/shares/a%2Fb/archives', { folders: [''], format: 'zip' }],
      ['GET', '/api/public/shares/a%2Fb/archives/t1', undefined],
    ])
    expect(toast.error).not.toHaveBeenCalled()
    expect(publicArchiveUrl('a/b', 't1')).toBe('/api/public/shares/a%2Fb/archives/t1/download')
  })

  it('maps archive errors for visitors', () => {
    const error = (status: number, body: Record<string, unknown>) => new ApiError(status, { message: 'x', ...body } as never)
    expect(publicArchiveError(error(409, { code: 'archive_in_progress' }))).toBe('Архив по этой ссылке уже собирается — подождите и попробуйте снова')
    expect(publicArchiveError(error(507, { code: 'insufficient_storage' }))).toBe('На сервере сейчас нет места для архива — попробуйте позже')
    expect(publicArchiveError(error(413, { code: 'too_large', limit: 1024 }))).toMatch(/^Архив больше лимита сервера/)
    expect(publicArchiveError(error(410, { code: 'archive_expired' }))).toBe('Срок хранения архива истёк')
    expect(publicArchiveError(error(404, { code: 'folder_not_found' }))).toBe('Часть выбранного уже удалена — обновите папку')
  })
})
