import type { GuardClass, GuardConfig, GuardStatus } from './types'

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

export function guardAlert(status: GuardStatus | undefined, now: number): { breaker: boolean; paused: GuardClass[]; wait: number } | null {
  if (!status) return null
  const rings = guardRings(status, now).filter((ring) => ring.paused > 0)
  if (!status.breaker.open && !rings.length) return null
  return { breaker: status.breaker.open, paused: rings.map((ring) => ring.id), wait: Math.max(0, ...rings.map((ring) => ring.paused)) }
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
