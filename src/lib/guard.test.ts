import { describe, expect, it } from 'vitest'
import { configPatch, guardAlert, guardRings, secondsLeft } from './guard'
import type { GuardAction, GuardConfig, GuardStatus } from './types'

const NOW = Date.parse('2026-12-10T12:00:00Z')
const at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString()
const action = (patch: Partial<GuardAction>): GuardAction => ({ limit: 20, window: 60, effective: 20, used: null, active: null, paused_until: null, slow_until: null, ...patch })
const config: GuardConfig = {
  send_per_minute: 20,
  delete_per_minute: 30,
  edit_per_minute: 10,
  read_per_minute: 300,
  create_per_day: 10,
  downloads: 8,
  background_slowdown: 2,
  cooldown_seconds: 600,
  account_wide_seconds: 30,
  breaker_seconds: 300,
  breaker_floods: 3,
  breaker_cooldown_seconds: 21600,
  daily_upload_gb: 50,
}
const status = (patch: Partial<GuardStatus> = {}): GuardStatus => ({
  actions: {
    send: action({ effective: 10, paused_until: at(90), slow_until: at(700) }),
    read: action({ limit: 0, effective: 0 }),
    create: action({ limit: 10, window: 86400, effective: null, used: 2 }),
    download: action({ limit: 8, window: null, effective: null, active: 3, slow_until: at(-5) }),
  },
  breaker: { open: false, reason: null, since: null, until: null },
  floods: [],
  config,
  ...patch,
})

describe('guard', () => {
  it('counts seconds left, never below zero', () => {
    expect(secondsLeft(at(1.2), NOW)).toBe(2)
    expect(secondsLeft(at(-3), NOW)).toBe(0)
    expect(secondsLeft(null, NOW)).toBe(0)
  })

  it('builds rings per class in a fixed order', () => {
    const rings = guardRings(status(), NOW)
    expect(rings.map((ring) => ring.id)).toEqual(['send', 'read', 'create', 'download'])
    expect(rings[0]).toMatchObject({ value: 0.5, current: 10, limit: 20, paused: 90, slow: 700 })
    expect(rings[1]).toMatchObject({ unpaced: true, value: 1 })
    expect(rings[2]).toMatchObject({ value: 0.2, current: 2 })
    expect(rings[3]).toMatchObject({ value: 3 / 8, current: 3, slow: 0 })
  })

  it('alerts while the breaker is open or a class is paused', () => {
    expect(guardAlert(undefined, NOW)).toBeNull()
    expect(guardAlert(status(), NOW)).toEqual({ breaker: false, paused: ['send'], wait: 90 })
    expect(guardAlert(status(), NOW + 100_000)).toBeNull()
    expect(guardAlert(status({ breaker: { open: true, reason: 'x', since: at(-10), until: at(100) } }), NOW + 100_000)).toEqual({ breaker: true, paused: [], wait: 0 })
  })

  it('patches only changed, filled, numeric keys', () => {
    expect(configPatch(config, { send_per_minute: '15', delete_per_minute: '30', edit_per_minute: '', read_per_minute: 'x', daily_upload_gb: ' 12.5 ' })).toEqual({ send_per_minute: 15, daily_upload_gb: 12.5 })
  })
})
