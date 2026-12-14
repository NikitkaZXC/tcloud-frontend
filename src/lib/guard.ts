import type { GuardClass, GuardConfig, GuardFloodKind, GuardLimitId, GuardLoad, GuardOrigin, GuardStats, GuardStatus } from './types'

export const GUARD_POLL_MS = 5000

export const GUARD_CLASSES: GuardClass[] = ['send', 'delete', 'edit', 'read', 'create', 'download']

export const SAFETY_DOC = 'https://github.com/NikitkaZXC/tcloud-backend/blob/main/docs/account-safety.md'

export function secondsLeft(iso: string | null | undefined, now: number): number {
  return iso ? Math.max(Math.ceil((Date.parse(iso) - now) / 1000), 0) : 0
}

export interface GuardRing {
  id: GuardClass
  value: number
  current: number
  limit: number
  unpaced: boolean
  paused: number
  slow: number
}

export function guardRings(status: GuardStatus, now: number): GuardRing[] {
  return GUARD_CLASSES.flatMap((id) => {
    const action = status.actions[id]
    if (!action) return []
    const limit = action.limit ?? 0
    const current = id === 'create' ? (action.used ?? 0) : id === 'download' ? (action.active ?? 0) : (action.effective ?? limit)
    const unpaced = id === 'read' && limit === 0
    return [{ id, value: unpaced ? 1 : limit ? current / limit : 0, current, limit, unpaced, paused: secondsLeft(action.paused_until, now), slow: secondsLeft(action.slow_until, now) }]
  })
}

export const GUARD_WINDOWS = ['1', '30', '60'] as const

export type GuardWindow = (typeof GUARD_WINDOWS)[number]

export const GUARD_ORIGINS: GuardOrigin[] = ['api', 'share', 'webdav', 'torrent', 'upload', 'archive', 'previews', 'trash', 'other']

export type LoadTone = 'ok' | 'busy' | 'fail'

export function loadTone(ratio: number): LoadTone {
  return ratio < 0.6 ? 'ok' : ratio < 0.9 ? 'busy' : 'fail'
}

export interface LoadRow {
  id: GuardClass
  used: number
  limit: number | null
  remaining: number | null
  ratio: number
  tone: LoadTone
  series: number[]
}

export function loadRows(status: GuardStatus, window: GuardWindow): LoadRow[] {
  const load = status.stats.windows[window]
  return GUARD_CLASSES.flatMap((id) => {
    const action = status.actions[id]
    const usage = load.actions[id]
    if (!action || !usage) return []
    const budget = id === 'create' ? action.used : id === 'download' ? action.active : null
    const used = budget ?? usage.used
    const limit = budget == null ? usage.limit : action.limit
    const remaining = budget == null ? usage.remaining : Math.max((limit ?? 0) - used, 0)
    const ratio = limit ? used / limit : 0
    return [{ id, used, limit, remaining, ratio, tone: loadTone(ratio), series: status.stats.series[id] ?? [] }]
  })
}

export function sparkPoints(series: number[], width: number, height: number): string {
  const top = Math.max(1, ...series)
  const step = series.length > 1 ? width / (series.length - 1) : 0
  return series.map((value, index) => `${+(index * step).toFixed(2)},${+(height - (value / top) * height).toFixed(2)}`).join(' ')
}

export interface GuardAlert {
  breaker: boolean
  restricted: GuardFloodKind | null
  paused: GuardClass[]
  wait: number
}

export function guardAlert(status: GuardStatus | undefined, now: number): GuardAlert | null {
  if (!status) return null
  const rings = guardRings(status, now).filter((ring) => ring.paused > 0)
  const restricted = status.restricted?.kind ?? null
  if (!status.breaker.open && !rings.length && !restricted) return null
  return { breaker: status.breaker.open, restricted, paused: rings.map((ring) => ring.id), wait: Math.max(0, ...rings.map((ring) => ring.paused)) }
}

export const GUARD_LIMITS: GuardLimitId[] = ['pacing', 'send_quota', 'daily_upload', 'channel_create', 'download_slots', 'share_streams', 'webdav_uploads', 'torrents']

const REJECTING = new Set<GuardLimitId>(['daily_upload', 'channel_create', 'download_slots', 'share_streams', 'webdav_uploads', 'torrents'])

export interface LimitRow {
  id: GuardLimitId
  count: number
  wait: number
  rejects: boolean
}

export function limitRows(load: GuardLoad): LimitRow[] {
  const items = load.limits?.items ?? {}
  return GUARD_LIMITS.flatMap((id) => {
    const item = items[id]
    return item?.count ? [{ id, count: item.count, wait: item.wait_seconds, rejects: REJECTING.has(id) }] : []
  })
}

export function limitsAlert(stats: GuardStats): { tone: 'busy' | 'fail'; ids: GuardLimitId[] } | null {
  const recent = stats.limits_recent ?? {}
  const ids = GUARD_LIMITS.filter((id) => (recent[id] ?? 0) > 0)
  if (!ids.length) return null
  return { tone: ids.some((id) => REJECTING.has(id)) ? 'fail' : 'busy', ids }
}

export interface GuardField {
  key: keyof GuardConfig
  min: number
  max?: number
  step?: number
}

const DAY = 86400

export const GUARD_FIELDS: GuardField[] = [
  { key: 'send_per_minute', min: 1, max: 600 },
  { key: 'delete_per_minute', min: 1, max: 600 },
  { key: 'edit_per_minute', min: 1, max: 600 },
  { key: 'read_per_minute', min: 0, max: 6000 },
  { key: 'create_per_day', min: 0, max: 100 },
  { key: 'downloads', min: 1, max: 64 },
  { key: 'daily_upload_gb', min: 0, step: 0.1 },
  { key: 'background_slowdown', min: 1, max: 20, step: 0.1 },
  { key: 'cooldown_seconds', min: 0, max: DAY },
  { key: 'account_wide_seconds', min: 1, max: DAY },
  { key: 'breaker_seconds', min: 1, max: DAY },
  { key: 'breaker_floods', min: 1, max: 100 },
  { key: 'breaker_cooldown_seconds', min: 60, max: 7 * DAY },
  { key: 'restricted_probe_seconds', min: 60, max: 7 * DAY },
  { key: 'restricted_max_probe_seconds', min: 60, max: 30 * DAY },
]

export function configPatch(config: GuardConfig, draft: Partial<Record<keyof GuardConfig, string>>): Partial<GuardConfig> {
  const patch: Partial<GuardConfig> = {}
  for (const { key } of GUARD_FIELDS) {
    const text = draft[key]?.trim()
    if (!text) continue
    const value = Number(text)
    if (Number.isFinite(value) && value !== config[key]) patch[key] = value
  }
  return patch
}
