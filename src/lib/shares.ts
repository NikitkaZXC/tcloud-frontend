import { api, ApiError, request, toError, withQuery } from './api'
import { archiveError } from './archive'
import { formatBytes } from './format'
import { type Key, t } from './i18n'
import { call, retryLimited } from './upload'
import type { ArchiveFormat, Grant, Me, PublicArchive, PublicListing, PublicShare, ShareClosed, ShareCreated, ShareLink } from './types'

export type ShareMode = 'view' | 'upload' | 'both'
export type ShareTarget = { path: string } | { file_id: string }

export const MODES: Record<ShareMode, { can_read: boolean; can_upload: boolean }> = {
  view: { can_read: true, can_upload: false },
  upload: { can_read: false, can_upload: true },
  both: { can_read: true, can_upload: true },
}

export const MODE_LABELS: Record<ShareMode, Key> = { view: 'shares.modeView', upload: 'shares.modeUpload', both: 'shares.modeBoth' }

export function modeOf(link: Pick<ShareLink, 'can_read' | 'can_upload'>): ShareMode {
  return link.can_upload ? (link.can_read ? 'both' : 'upload') : 'view'
}

export type Preset = 'view' | 'upload' | 'edit'
type GrantRights = Pick<Grant, 'can_read' | 'can_upload' | 'can_delete'>

export const PRESETS: Record<Preset, GrantRights> = {
  view: { can_read: true, can_upload: false, can_delete: false },
  upload: { can_read: false, can_upload: true, can_delete: false },
  edit: { can_read: true, can_upload: true, can_delete: true },
}

export const PRESET_LABELS: Record<Preset, Key> = { view: 'shares.presetView', upload: 'shares.presetUpload', edit: 'shares.presetEdit' }

export function presetOf(grant: GrantRights): Preset | null {
  return (Object.keys(PRESETS) as Preset[]).find((key) => (['can_read', 'can_upload', 'can_delete'] as const).every((flag) => PRESETS[key][flag] === grant[flag])) ?? null
}

export const canShare = (me: Pick<Me, 'role' | 'can_share'> | undefined) => me?.role === 'root' || me?.role === 'admin' || !!me?.can_share

export const PASSWORD_MIN = 8

export const shareUrl = (token: string) => `${location.origin}/s/${token}`

export interface LinkForm {
  label: string
  password: string
  dropPassword: boolean
  expires: string
  fileMb: string
  totalMb: string
}

export const EMPTY_FORM: LinkForm = { label: '', password: '', dropPassword: false, expires: '', fileMb: '', totalMb: '' }

const MB = 1024 * 1024
const mb = (value: string) => (value.trim() ? Math.round(Number(value) * MB) : null)
const toMb = (bytes: number | null) => (bytes == null ? '' : String(Math.round((bytes / MB) * 100) / 100))

function localInput(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function formOf(link: ShareLink): LinkForm {
  return {
    ...EMPTY_FORM,
    label: link.label ?? '',
    expires: localInput(link.expires_at),
    fileMb: toMb(link.max_file_size),
    totalMb: toMb(link.max_upload_bytes),
  }
}

export function linkBody(form: LinkForm, mode: ShareMode): Record<string, unknown> {
  const body: Record<string, unknown> = { label: form.label.trim() || null, expires_at: form.expires ? new Date(form.expires).toISOString() : null }
  if (form.password) body.password = form.password
  else if (form.dropPassword) body.password = null
  if (MODES[mode].can_upload) {
    body.max_file_size = mb(form.fileMb)
    body.max_upload_bytes = mb(form.totalMb)
  }
  return body
}

export const sharesKey = (storageId: string, target: ShareTarget) => ['shares', storageId, target] as const

export const createShare = (target: ShareTarget, mode: ShareMode, form: LinkForm) => api.post<ShareCreated>('/shares', { ...target, ...MODES[mode], ...linkBody(form, mode) })
export const storageShares = (storageId: string, target: ShareTarget) => api.get<ShareLink[]>(`/storages/${storageId}/shares`, target)
export const myShares = () => api.get<ShareLink[]>('/shares')
export const updateShare = (link: ShareLink, form: LinkForm) => api.patch<ShareLink>(`/shares/${link.id}`, linkBody(form, modeOf(link)))
export const deleteShare = (link: ShareLink) => api.del(`/shares/${link.id}`)
export const closeShares = (target: ShareTarget) => api.post<ShareClosed>('/shares/close', target)

const base = (token: string) => `/public/shares/${encodeURIComponent(token)}`

export const publicInfo = (token: string) => request<PublicShare>('GET', base(token), { retry: false })
export const unlockShare = (token: string, password: string) => request('POST', `${base(token)}/unlock`, { json: { password }, retry: false })
export const publicItems = (token: string, query: Record<string, string | number | boolean | undefined>) => request<PublicListing>('GET', `${base(token)}/items`, { query, retry: false })
export const publicDownloadUrl = (token: string, id: string) => `/api${base(token)}/files/${id}/download`
export const publicThumbUrl = (token: string, file: { id: string; kind: string; updated_at: string }) =>
  file.kind === 'audio' ? null : `/api${base(token)}/files/${file.id}/thumb?v=${encodeURIComponent(file.updated_at)}`

export const publicDownload = (token: string, file: { id: string; name: string }) => probeDownload(publicDownloadUrl(token, file.id), file.name)

export const startPublicArchive = (token: string, body: { folders?: string[]; files?: string[]; format?: ArchiveFormat }) =>
  request<PublicArchive>('POST', `${base(token)}/archives`, { json: body, retry: false })
export const publicArchive = (token: string, id: string) => request<PublicArchive>('GET', `${base(token)}/archives/${id}`, { retry: false })
export const publicArchiveUrl = (token: string, id: string) => `/api${base(token)}/archives/${id}/download`

const PUBLIC_ARCHIVE_ERRORS: Record<string, Key> = {
  archive_in_progress: 'public.archiveBusy',
  temp_quota_exceeded: 'public.archiveNoSpace',
  insufficient_storage: 'public.archiveNoSpace',
}

export function publicArchiveError(error: unknown): string {
  const key = error instanceof ApiError ? PUBLIC_ARCHIVE_ERRORS[error.code] : undefined
  return key ? t(key) : archiveError(error)
}

export async function probeDownload(url: string, name: string) {
  const probe = await fetch(url, { credentials: 'same-origin', headers: { Range: 'bytes=0-0' } })
  if (!probe.ok) throw await toError(probe)
  await probe.body?.cancel()
  const anchor = Object.assign(document.createElement('a'), { href: url, download: name })
  anchor.click()
}

export function publicUpload(token: string, file: File, path: string, onProgress: (loaded: number) => void, signal?: AbortSignal) {
  return retryLimited(() => call<{ status: 'accepted'; size: number }>('POST', withQuery(`/api${base(token)}/uploads`, { name: file.name, path: path || undefined }), file, onProgress, signal, false), signal)
}

export function uploadProblem(size: number, info: Pick<PublicShare, 'max_file_size' | 'upload_bytes_left'>, pending = 0): string | null {
  if (info.max_file_size > 0 && size > info.max_file_size) return t('error.too_large', { limit: formatBytes(info.max_file_size) })
  if (info.upload_bytes_left != null && size > info.upload_bytes_left - pending) return t('error.share_quota_exceeded')
  return null
}
