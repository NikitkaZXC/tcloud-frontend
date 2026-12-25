import { useSyncExternalStore } from 'react'
import { api, ApiError, errorMessage } from './api'
import { type PageSize, pageSize, parseSort, type Sort } from './files'
import { load } from './prefs'
import type { ArchiveFormat, OnConflict, Priority, SendAs, UploadOptions } from './types'
import { t } from './i18n'
import type { ColumnWidths } from './columns'

export type Language = 'ru' | 'en'
export const THEMES = ['system', 'dark', 'light'] as const
export type Theme = (typeof THEMES)[number]
export type SortBy = 'name' | 'modified' | 'uploaded' | 'type' | 'size'
export type StartPage = 'dashboard' | 'storages' | 'tasks'
export type TasksFilter = 'all' | 'active_and_failed'

export interface Settings {
  uploads: {
    encrypt: boolean
    send_as: SendAs
    priority: Priority
    on_conflict: OnConflict
    allow_unscannable: boolean
    previews: boolean
    antivirus: boolean
    max_file_size: number
    webhook_url: string | null
  }
  archives: { format: ArchiveFormat; priority: Priority }
  interface: {
    language: Language | null
    theme: Theme
    folder_view: 'list' | 'grid'
    sort_by: SortBy
    sort_order: 'asc' | 'desc'
    folders_first: boolean
    animations: boolean
    confirm_delete: boolean
    start_page: StartPage
    tasks_filter: TasksFilter
    fx_sounds: boolean
    fx_easter_eggs: boolean
    dashboard_layout?: string[]
    dashboard_hidden?: string[]
    file_columns?: ColumnWidths
    page_size?: PageSize
  }
  telegram: { chat_folder: boolean }
  trash: { enabled: boolean; retention_days: RetentionDays }
  webdav: { enabled: boolean; max_uploads: number }
  torrents: TorrentLimits
}

export interface TorrentLimits {
  max_size_mb: number
  max_files: number
  max_per_user: number
  max_active: number
  stall_minutes: number
  metadata_minutes: number
  choose_minutes: number
  file_max_kb: number
}

export const RETENTION_DAYS = [1, 7, 30, 90] as const
export type RetentionDays = (typeof RETENTION_DAYS)[number]

export type SettingsPatch = { [G in keyof Settings]?: Partial<Settings[G]> }

export const DEFAULT_SETTINGS: Settings = {
  uploads: { encrypt: true, send_as: 'file', priority: 'normal', on_conflict: 'error', allow_unscannable: false, previews: true, antivirus: true, max_file_size: 0, webhook_url: null },
  archives: { format: 'zip', priority: 'normal' },
  interface: {
    language: null,
    theme: 'dark',
    folder_view: 'list',
    sort_by: 'name',
    sort_order: 'asc',
    folders_first: true,
    animations: true,
    confirm_delete: true,
    start_page: 'dashboard',
    tasks_filter: 'all',
    fx_sounds: false,
    fx_easter_eggs: true,
  },
  telegram: { chat_folder: true },
  torrents: { max_size_mb: 0, max_files: 1000, max_per_user: 2, max_active: 3, stall_minutes: 30, metadata_minutes: 10, choose_minutes: 60, file_max_kb: 8192 },
  webdav: { enabled: true, max_uploads: 4 },
  trash: { enabled: true, retention_days: 30 },
}

function knownTheme(theme: string): Theme {
  if (theme === 'lavender' || theme === 'clay') return 'light'
  return THEMES.find((known) => known === theme) ?? 'dark'
}

export function mergeSettings(base: Settings, patch: SettingsPatch): Settings {
  const ui = { ...base.interface, ...patch.interface }
  return {
    uploads: { ...base.uploads, ...patch.uploads },
    archives: { ...base.archives, ...patch.archives },
    interface: { ...ui, theme: knownTheme(ui.theme) },
    telegram: { ...base.telegram, ...patch.telegram },
    torrents: { ...base.torrents, ...patch.torrents },
    webdav: { ...base.webdav, ...patch.webdav },
    trash: { ...base.trash, ...patch.trash },
  }
}

export const MIRROR_KEY = 'tcloud.mirror'
export const LEGACY_KEYS = ['view', 'sort', 'theme', 'feature.pet', 'feature.sounds', 'feature.confetti', 'feature.cursor', 'feature.eggs', 'achievements'].map((key) => `tcloud.${key}`)

const FEATURE_KEYS = { sounds: 'fx_sounds', eggs: 'fx_easter_eggs' } as const

export function legacyPatch(read: (key: string) => string | null): SettingsPatch['interface'] {
  const patch: SettingsPatch['interface'] = {}
  const view = read('tcloud.view')
  if (view === 'grid' || view === 'list') patch.folder_view = view
  const theme = read('tcloud.theme')
  if (theme === 'light' || theme === 'dark') patch.theme = theme
  const rawSort = read('tcloud.sort')
  if (rawSort) {
    const sort = parseSort(rawSort)
    Object.assign(patch, { sort_by: sort.key, sort_order: sort.desc ? 'desc' : 'asc', folders_first: sort.foldersFirst })
  }
  for (const [feature, key] of Object.entries(FEATURE_KEYS)) {
    const value = read(`tcloud.feature.${feature}`)
    if (value === 'on' || value === 'off') patch[key] = value === 'on'
  }
  return patch
}

export function migrationPatch(settings: Settings, read: (key: string) => string | null): SettingsPatch | null {
  const isDefault = (Object.keys(DEFAULT_SETTINGS.interface) as (keyof Settings['interface'])[]).every((key) => settings.interface[key] === DEFAULT_SETTINGS.interface[key])
  if (!isDefault) return null
  const patch = legacyPatch(read)!
  const changed = Object.fromEntries(Object.entries(patch).filter(([key, value]) => DEFAULT_SETTINGS.interface[key as keyof Settings['interface']] !== value))
  return Object.keys(changed).length ? { interface: changed } : null
}

export function startPath(settings: Settings): string {
  return { dashboard: '/dashboard', storages: '/files', tasks: '/tasks' }[settings.interface.start_page] ?? '/dashboard'
}

function storage(): Storage | null {
  try {
    return localStorage
  } catch {
    return null
  }
}

function readMirror(): SettingsPatch['interface'] {
  try {
    const value = JSON.parse(storage()?.getItem(MIRROR_KEY) ?? '{}')
    return {
      theme: value.theme,
      ...(value.language === 'ru' || value.language === 'en' ? { language: value.language } : {}),
    }
  } catch {
    return {}
  }
}

function writeMirror(settings: Settings) {
  try {
    storage()?.setItem(MIRROR_KEY, JSON.stringify({ theme: settings.interface.theme, language: settings.interface.language }))
  } catch {
    return
  }
}

const listeners = new Set<() => void>()
let confirmed: Settings = mergeSettings(DEFAULT_SETTINGS, { interface: readMirror() })
let current = confirmed
let pending = 0
let queue: Promise<unknown> = Promise.resolve()

function publish(next: Settings) {
  current = next
  writeMirror(next)
  listeners.forEach((listener) => listener())
}

export function getSettings(): Settings {
  return current
}

export function subscribeSettings(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings)
}

export function hydrateSettings(settings: Settings | undefined) {
  if (!settings || pending) return
  confirmed = mergeSettings(DEFAULT_SETTINGS, settings)
  publish(confirmed)
}

async function commit(optimistic: Settings, send: () => Promise<Settings>): Promise<Settings> {
  const id = ++pending
  publish(optimistic)
  const sent = queue.then(send)
  queue = sent.catch(() => undefined)
  try {
    confirmed = mergeSettings(DEFAULT_SETTINGS, await sent)
    if (id === pending) publish(confirmed)
    return confirmed
  } catch (error) {
    if (id === pending) publish(confirmed)
    throw error
  } finally {
    if (id === pending) pending = 0
  }
}

export function updateSettings(patch: SettingsPatch): Promise<Settings> {
  return commit(mergeSettings(current, patch), () => api.patch<Settings>('/account/settings', patch))
}

export function resetSettings(): Promise<Settings> {
  return commit(DEFAULT_SETTINGS, () => api.del<Settings>('/account/settings'))
}

export function migrateLegacy(): Promise<unknown> | null {
  const store = storage()
  if (!store) return null
  const read = (key: string) => {
    try {
      return store.getItem(key)
    } catch {
      return null
    }
  }
  if (!LEGACY_KEYS.some((key) => read(key) !== null)) return null
  const patch = migrationPatch(current, read)
  const clear = () => LEGACY_KEYS.forEach((key) => store.removeItem(key))
  if (!patch) {
    clear()
    return null
  }
  return updateSettings(patch).then(clear, () => undefined)
}

export function sortOf(ui: Settings['interface']): Sort {
  return { key: ui.sort_by, desc: ui.sort_order === 'desc', foldersFirst: ui.folders_first }
}

export function pageSizeOf(ui: Settings['interface'], read: (key: string) => string | null = load): PageSize {
  return pageSize(ui.page_size ?? read('page_size'))
}

export function sortPatch(sort: Sort): SettingsPatch {
  return { interface: { sort_by: sort.key, sort_order: sort.desc ? 'desc' : 'asc', folders_first: sort.foldersFirst } }
}

export function visibleTasks<T extends { status: string }>(tasks: T[], filter: TasksFilter): T[] {
  return filter === 'all' ? tasks : tasks.filter((task) => task.status !== 'done' && task.status !== 'cancelled')
}

export function uploadOptions(uploads: Settings['uploads'], admin: boolean): Omit<UploadOptions, 'path'> {
  return {
    send_as: uploads.send_as,
    on_conflict: uploads.on_conflict,
    priority: uploads.priority,
    allow_unscannable: admin && uploads.allow_unscannable,
    skip_scan: false,
    encrypt: uploads.send_as === 'file' && uploads.encrypt,
  }
}

export function settingsError(error: unknown): string {
  if (!(error instanceof ApiError)) return errorMessage(error)
  if (error.code === 'unsafe_url') return t('settings.webhookUnsafe')
  if (error.code !== 'validation_error') return errorMessage(error)
  const detail = (Array.isArray(error.body.details) ? error.body.details : [])[0] as { loc?: unknown[]; type?: string } | undefined
  const field = String(detail?.loc?.at(-1) ?? '')
  if (field === 'webhook_url') return t(detail?.type === 'string_too_long' ? 'settings.webhookTooLong' : 'settings.webhookInvalid')
  return field ? t('settings.invalidField', { field }) : t('settings.invalidValue')
}
