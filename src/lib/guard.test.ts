import { describe, expect, it } from 'vitest'
import { configPatch, guardAlert, guardRings, limitRows, limitsAlert, loadRows, loadTone, secondsLeft, sparkPoints } from './guard'
import type { GuardAction, GuardConfig, GuardLoad, GuardStatus } from './types'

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
  restricted_probe_seconds: 21600,
  restricted_max_probe_seconds: 172800,
}
const load = (send: number): GuardLoad => ({
  actions: {
    send: { used: send, limit: 10, remaining: Math.max(10 - send, 0) },
    read: { used: 40, limit: null, remaining: null },
    create: { used: 1, limit: null, remaining: null },
    download: { used: 5, limit: null, remaining: null },
  },
  origins: {},
  flood_waits: { total: 0, actions: {} },
})
const status = (patch: Partial<GuardStatus> = {}): GuardStatus => ({
  stats: { windows: { '1': load(7), '30': load(12), '60': load(3) }, series: { send: [0, 2, 4] } },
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

  it('colors load green, amber, red', () => {
    expect([0, 0.59, 0.6, 0.89, 0.9, 2].map(loadTone)).toEqual(['ok', 'ok', 'busy', 'busy', 'fail', 'fail'])
  })

  it('builds load rows for the chosen window with budgets for create and download', () => {
    const rows = loadRows(status(), '1')
    expect(rows.map((row) => row.id)).toEqual(['send', 'read', 'create', 'download'])
    expect(rows[0]).toMatchObject({ used: 7, limit: 10, remaining: 3, ratio: 0.7, tone: 'busy', series: [0, 2, 4] })
    expect(rows[1]).toMatchObject({ used: 40, limit: null, remaining: null, ratio: 0, tone: 'ok', series: [] })
    expect(rows[2]).toMatchObject({ used: 2, limit: 10, remaining: 8 })
    expect(rows[3]).toMatchObject({ used: 3, limit: 8, remaining: 5 })
    expect(loadRows(status(), '30')[0]).toMatchObject({ used: 12, remaining: 0, tone: 'fail' })
  })

  it('scales the sparkline to its tallest minute', () => {
    expect(sparkPoints([0, 2, 4], 100, 20)).toBe('0,20 50,10 100,0')
    expect(sparkPoints([0, 0], 10, 4)).toBe('0,4 10,4')
  })

  it('alerts while the breaker is open or a class is paused', () => {
    expect(guardAlert(undefined, NOW)).toBeNull()
    expect(guardAlert(status(), NOW)).toEqual({ breaker: false, restricted: null, paused: ['send'], wait: 90 })
    expect(guardAlert(status(), NOW + 100_000)).toBeNull()
    expect(guardAlert(status({ breaker: { open: true, reason: 'x', since: at(-10), until: at(100) } }), NOW + 100_000)).toEqual({ breaker: true, restricted: null, paused: [], wait: 0 })
    const restricted = status({ breaker: { open: true, reason: 'x', kind: 'peer_flood', since: at(-10), until: at(100) }, restricted: { kind: 'peer_flood', action: 'send', at: at(-10) } })
    expect(guardAlert(restricted, NOW + 100_000)).toEqual({ breaker: true, restricted: 'peer_flood', paused: [], wait: 0 })
  })

  it('lists the limits hit in a window in a fixed order', () => {
    const hit: GuardLoad = { ...load(1), limits: { total: 9, items: { torrents: { count: 1, wait_seconds: 0 }, pacing: { count: 5, wait_seconds: 12.5 }, send_quota: { count: 3, wait_seconds: 0 }, daily_upload: { count: 0, wait_seconds: 0 } }, users: [] } }
    expect(limitRows(hit)).toEqual([
      { id: 'pacing', count: 5, wait: 12.5, rejects: false },
      { id: 'send_quota', count: 3, wait: 0, rejects: false },
      { id: 'torrents', count: 1, wait: 0, rejects: true },
    ])
    expect(limitRows(load(1))).toEqual([])
  })

  it('warns amber for queued limits and red for rejecting ones in the last minutes', () => {
    const stats = status().stats
    expect(limitsAlert(stats)).toBeNull()
    expect(limitsAlert({ ...stats, limits_recent: { pacing: 2, send_quota: 1 } })).toEqual({ tone: 'busy', ids: ['pacing', 'send_quota'] })
    expect(limitsAlert({ ...stats, limits_recent: { pacing: 2, daily_upload: 1, share_streams: 0 } })).toEqual({ tone: 'fail', ids: ['pacing', 'daily_upload'] })
  })

  it('patches only changed, filled, numeric keys', () => {
    expect(configPatch(config, { send_per_minute: '15', delete_per_minute: '30', edit_per_minute: '', read_per_minute: 'x', daily_upload_gb: ' 12.5 ' })).toEqual({ send_per_minute: 15, daily_upload_gb: 12.5 })
  })
})
