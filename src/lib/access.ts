import { api } from './api'
import { t } from './i18n'
import { MODE_LABELS, modeOf, PRESET_LABELS, presetOf } from './shares'
import type { AccessEntry } from './types'

export const ACCESS_CHANGED = [['folder'], ['storages'], ['access'], ['storage-invitations']]

export const accessKey = (storageId: string, path: string) => ['access', storageId, path] as const

export const storageAccess = (storageId: string, path: string) => api.get<AccessEntry[]>(`/storages/${storageId}/access`, { path })

const REVOKE: Record<AccessEntry['kind'], (storageId: string, id: string) => string> = {
  user: (storageId, id) => `/storages/${storageId}/grants/${id}`,
  invitation: (storageId, id) => `/storages/${storageId}/invitations/${id}`,
  link: (_, id) => `/shares/${id}`,
}

export const revokeAccess = (storageId: string, entry: Pick<AccessEntry, 'kind' | 'id'>) => api.del(REVOKE[entry.kind](storageId, entry.id))

export function entryFolder(entry: Pick<AccessEntry, 'type' | 'path'>): string {
  return entry.type === 'file' ? entry.path.split('/').slice(0, -1).join('/') : entry.path
}

export function relationText(entry: Pick<AccessEntry, 'relation' | 'relative' | 'type'>, storage: string): string {
  const where = entry.relative || storage
  if (entry.relation === 'self') return t(entry.type === 'storage' ? 'access.selfStorage' : 'access.self')
  return t(entry.relation === 'inside' ? 'access.inside' : 'access.above', { path: where })
}

export function rightsText(entry: AccessEntry): string {
  if (entry.kind === 'link') return t(MODE_LABELS[modeOf(entry)])
  const preset = presetOf(entry)
  const flags = preset ? [t(PRESET_LABELS[preset])] : (['can_read', 'can_upload', 'can_delete'] as const).filter((flag) => entry[flag]).map((flag) => t(`grants.${flag.slice(4) as 'read' | 'upload' | 'delete'}`))
  return [...flags, ...(entry.recursive ? [] : [t('access.directOnly')])].join(' · ')
}

export function whoText(entry: AccessEntry): string {
  if (entry.kind === 'user') return entry.user?.login ?? '—'
  if (entry.kind === 'invitation') return t('access.invited', { login: entry.invitation?.login ?? '—' })
  return entry.link?.label || t('shares.untitled')
}
