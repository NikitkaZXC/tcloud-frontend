import type { Settings } from './settings'

export type Role = 'root' | 'admin' | 'user'
export type Priority = 'low' | 'normal' | 'high'
export type SendAs = 'file' | 'media'
export type OnConflict = 'error' | 'replace' | 'keep_both' | 'skip'
export type ArchiveFormat = 'zip' | '7z' | 'tar.gz' | 'tar.bz2' | 'tar.xz'
export type TaskStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export type TaskStep =
  | 'queued_for_download'
  | 'downloading'
  | 'queued_for_prepare'
  | 'analyzing'
  | 'scanning'
  | 'converting'
  | 'encrypting'
  | 'previewing'
  | 'queued_for_telegram'
  | 'sending'
  | 'finishing'
  | 'queued_for_archive'
  | 'archiving'
  | 'fetching_metadata'
  | 'choosing_files'
export type TelegramSessionName = 'api' | 'upload' | 'download'

export interface ApiErrorBody {
  code: string
  message: string
  [key: string]: unknown
}

export interface Grant {
  id: string
  storage_id: string
  folder: string
  path: string
  recursive: boolean
  can_read: boolean
  can_upload: boolean
  can_delete: boolean
}

export interface StorageGrant extends Grant {
  user_id: string
  login: string
}

export interface RegisterChallenge {
  challenge: string
  difficulty: number
  expires_at: string
}

export interface User {
  id: string
  login: string
  role: Role
  blocked: boolean
  pending: boolean
  can_share: boolean
  last_login_at: string | null
  created_at: string
  updated_at: string
}

export interface Me extends User {
  grants: Grant[]
  settings: Settings
}

export interface UserSession {
  id: string
  user_agent: string | null
  ip_address: string | null
  signed_in_at: string
  last_active_at: string
  expires_at: string
  is_current: boolean
}

export interface ApiKey {
  id: string
  user_id: string
  name: string
  last_used_at: string | null
  created_at: string
  key: string | null
}

export interface Storage {
  id: string
  path: string
  name: string | null
  description: string | null
  has_photo: boolean
  available: boolean
  telegram: { chat_id: number }
  owner_id: string | null
  created_at: string
  updated_at: string
  files: number | null
  total_size: number | null
  preview_count?: number
  preview_bytes?: number
  access?: Access | null
}

export interface TFile {
  uuid: string
  path: string
  storage_id: string
  name: string
  size: number
  mime: string
  kind: 'photo' | 'video' | 'audio' | 'animation' | 'document'
  sent_as: SendAs
  width: number | null
  height: number | null
  duration: number | null
  sha256: string
  encrypted: boolean
  created_at: string
  updated_at: string
  telegram: { chat_id: number; message_id: number; link: string; search: string }
  access?: Access | null
}

export interface Folder {
  id: string
  path: string
  name: string
  created_at: string
  updated_at: string
  size: number
  files: number
  access?: Access | null
}

export interface FolderListing {
  path: string
  size: number | null
  total_files: number | null
  total_folders: number | null
  direct_files: number | null
  items: ((Folder & { type: 'folder' }) | (TFile & { type: 'file' }))[]
  next_cursor: string | null
}

export interface TaskWaiting {
  reason: string
  code: string
  params: Record<string, string | number>
  seconds: number | null
  until?: string | null
}

export interface TaskWarning {
  code: string
  params: Record<string, string | number>
  message: string
}

export interface Task {
  id: string
  batch_id: string | null
  user_id: string | null
  status: TaskStatus
  stage: string
  step: TaskStep | null
  step_progress: number | null
  priority: Priority
  path: string
  bytes_done: number
  bytes_total: number | null
  progress: number | null
  speed: number | null
  eta: number | null
  queue_position: number | null
  waiting: TaskWaiting | null
  cancel_requested: boolean
  error: ApiErrorBody | null
  warnings: string[]
  warning_details: TaskWarning[]
  file: TFile | null
  source: 'device' | 'url' | 'archive' | 'torrent' | null
  retryable: boolean
  archive: TaskArchive | null
  torrent?: TaskTorrent | null
  created_at: string
  updated_at: string
}

export interface TaskTorrent {
  name: string | null
  info_hash: string
  size: number | null
  files: number | null
  peers: number | null
  seeders: number | null
  download_speed: number | null
  upload_speed: number | null
}

export interface TorrentFile {
  index: number
  path: string | null
  size: number
  skipped: string | null
}

export interface Torrent {
  task: Task
  files: TorrentFile[] | null
}

export interface TorrentStart extends Omit<UploadOptions, 'path'> {
  path: string
  files: number[]
}

export interface TaskArchive {
  name: string
  format: ArchiveFormat
  files: number
  size: number | null
  expires_at: string | null
}

export interface StorageActivity {
  storage_id: string
  read: boolean
  write: boolean
}

export interface TaskCounts {
  total: number
  by_status: Partial<Record<TaskStatus, number>>
}

export interface TasksDeleteResponse {
  deleted: number
}

export interface TaskList {
  items: Task[]
  summary: TaskCounts & { bytes_done: number; bytes_total: number; finished: number; progress: number | null }
}

export interface BatchItem {
  path: string
  task: Task | null
  error: ApiErrorBody | null
}

export interface BatchResponse {
  batch_id: string
  items: BatchItem[]
}

export interface TorrentStartResponse {
  task: Task
  items: BatchItem[]
}

export interface Health {
  ok: boolean
  db: boolean
  telegram: boolean
  telegram_upload: boolean
  telegram_download: boolean
  antivirus: boolean
  redis: boolean
  queue: boolean
  workers: Record<string, boolean>
  details?: Record<string, HealthDetail>
}

export interface PublicHealth {
  status: 'ok' | 'degraded'
}

export interface HealthDetail {
  latency_ms: number | null
  last_seen_s: number | null
}

export interface Account {
  telegram_connected: boolean
  premium: boolean | null
  file_limit: number | null
  channels_used: number | null
  channels_limit: number | null
  previews_enabled: boolean
  antivirus_enabled: boolean
  webdav_enabled: boolean
}

export interface WebhookSecret {
  user_id: string
  secret: string
}

export interface TelegramLogin {
  step: 'starting' | 'qr' | 'code' | 'password' | 'expired' | 'failed'
  expires_at: string | null
  error: ApiErrorBody | null
}

export interface TelegramSessionState {
  session: TelegramSessionName
  authorized: boolean
  login: TelegramLogin | null
}

export interface TelegramAuthorization {
  id: string
  session: TelegramSessionName
  created_at: string | null
  active_at: string | null
  ip: string
  country: string
  current: boolean
}

export interface UploadOptions {
  path: string
  send_as: SendAs
  on_conflict: OnConflict
  priority: Priority
  allow_unscannable: boolean
  skip_scan: boolean
  encrypt: boolean
}

export interface UploadSession {
  session_id: string
  user_id: string
  path: string
  size: number
  offset: number
  chunk_size: number
  expires_at: string
}

export interface FolderDeleteResponse {
  path: string
  deleted_files: number
  trash_id: string | null
}

export interface FileDeleteResponse {
  trash_id: string | null
}

export interface TrashItem {
  id: string
  storage_id: string
  storage_name: string | null
  path: string
  name: string
  kind: 'file' | 'folder'
  size: number
  files: number
  deleted_by: string | null
  deleted_at: string
  purge_at: string
  lost: boolean
  lost_files: number
}

export interface TrashList {
  items: TrashItem[]
  total: number
  limit: number
  offset: number
  has_more: boolean
  purging: number
}

export interface TrashRestore {
  path: string
  kind: 'file' | 'folder'
  restored_files: number
  lost_files: number
  replaced: number
  renamed: number
}

export interface TrashPurge {
  entries: number
  files: number
}

export interface FoundFile extends TFile {
  folder: string
  storage_name: string | null
}

export interface FoundFolder {
  id: string
  path: string
  name: string
  storage_id: string
  storage_name: string | null
  created_at: string
  updated_at: string
}

export interface SearchResult {
  items: FoundFile[]
  total: number
  limit: number
  offset: number
  has_more: boolean
  folders: FoundFolder[]
}

export interface MimeCount {
  mime: string
  files: number
}

export type ShareKind = 'storage' | 'folder' | 'file'
export type AccessMark = 'self' | 'inside'

export interface Access {
  people: AccessMark | null
  links: AccessMark | null
}

export interface Invitation {
  status: 'invited'
  id: string
  storage_id: string
  folder: string
  path: string
  login: string
  recursive: boolean
  can_read: boolean
  can_upload: boolean
  can_delete: boolean
  expires_at: string
  inviter_login: string | null
}

export interface AccessEntry {
  kind: 'user' | 'link' | 'invitation'
  id: string
  type: ShareKind
  path: string
  relative: string
  folder_id: string | null
  file_id: string | null
  relation: 'self' | 'inside' | 'above'
  recursive: boolean
  can_read: boolean
  can_upload: boolean
  can_delete: boolean
  user: { id: string; login: string } | null
  link: ShareLink | null
  invitation?: { id: string; login: string; expires_at: string } | null
}

export interface ShareLink {
  id: string
  storage_id: string
  kind: ShareKind
  path: string
  folder_id: string | null
  file_id: string | null
  label: string | null
  can_read: boolean
  can_upload: boolean
  has_password: boolean
  expires_at: string | null
  max_file_size: number | null
  max_upload_bytes: number | null
  uploaded_bytes: number
  created_by: string
  creator_login: string
  created_at: string
  updated_at: string
}

export interface ShareCreated extends ShareLink {
  token: string
  url: string
}

export interface ShareClosed {
  links: number
  grants: number
}

export interface PublicFile {
  type: 'file'
  id: string
  name: string
  size: number
  mime: string
  kind: TFile['kind']
  width: number | null
  height: number | null
  duration: number | null
  encrypted: boolean
  created_at: string
  updated_at: string
}

export interface PublicFolder {
  type: 'folder'
  id: string
  name: string
  path: string
  size: number
  files: number
  created_at: string
  updated_at: string
}

export interface PublicShare {
  kind: ShareKind
  name: string
  can_read: boolean
  can_upload: boolean
  expires_at: string | null
  max_file_size: number
  upload_bytes_left: number | null
  file: PublicFile | null
}

export type PublicArchive = Pick<Task, 'id' | 'status' | 'stage' | 'progress' | 'queue_position' | 'error' | 'archive' | 'created_at' | 'updated_at'>

export interface PublicListing {
  path: string
  size: number | null
  total_files: number | null
  total_folders: number | null
  direct_files: number | null
  items: (PublicFolder | PublicFile)[]
  next_cursor: string | null
}

export type GuardClass = 'send' | 'delete' | 'edit' | 'read' | 'create' | 'download'

export interface GuardAction {
  limit: number | null
  window: number | null
  effective: number | null
  used: number | null
  active: number | null
  paused_until: string | null
  slow_until: string | null
}

export interface GuardBreaker {
  open: boolean
  reason: string | null
  kind?: GuardFloodKind | null
  since: string | null
  until: string | null
}

export type GuardFloodKind = 'flood_wait' | 'premium_wait' | 'slowmode_wait' | 'other_wait' | 'peer_flood' | 'frozen'

export interface GuardFlood {
  at: string
  seconds: number
  action: string
  kind?: GuardFloodKind
  origin?: GuardOrigin | null
  background: boolean
  paused: string[]
}

export interface GuardConfig {
  send_per_minute: number
  delete_per_minute: number
  edit_per_minute: number
  read_per_minute: number
  create_per_day: number
  downloads: number
  background_slowdown: number
  cooldown_seconds: number
  account_wide_seconds: number
  breaker_seconds: number
  breaker_floods: number
  breaker_cooldown_seconds: number
  daily_upload_gb: number
  restricted_probe_seconds: number
  restricted_max_probe_seconds: number
}

export type GuardOrigin = 'api' | 'share' | 'webdav' | 'torrent' | 'upload' | 'archive' | 'previews' | 'trash' | 'other'

export interface GuardUsage {
  used: number
  limit: number | null
  remaining: number | null
}

export interface GuardCounts {
  total: number
  actions: Partial<Record<GuardClass, number>>
}

export type GuardLimitId = 'pacing' | 'send_quota' | 'daily_upload' | 'channel_create' | 'download_slots' | 'share_streams' | 'webdav_uploads' | 'torrents'

export interface GuardLimitUser {
  user_id: string
  login: string | null
  count: number
  limits: Partial<Record<GuardLimitId, number>>
}

export interface GuardLimits {
  total: number
  items: Partial<Record<GuardLimitId, { count: number; wait_seconds: number }>>
  users: GuardLimitUser[]
}

export interface GuardLoad {
  actions: Partial<Record<GuardClass, GuardUsage>>
  origins: Partial<Record<GuardOrigin, GuardCounts>>
  flood_waits: GuardCounts & { kinds?: Partial<Record<GuardFloodKind, number>> }
  limits?: GuardLimits
}

export interface GuardStats {
  windows: Record<'1' | '30' | '60', GuardLoad>
  series: Partial<Record<GuardClass, number[]>>
  limits_series?: number[]
  limits_recent?: Partial<Record<GuardLimitId, number>>
}

export interface GuardRestricted {
  kind: GuardFloodKind
  action: string
  at: string
  probe_at?: string | null
  backoff?: number | null
  probes?: number
}

export interface GuardStatus {
  stats: GuardStats
  actions: Partial<Record<GuardClass, GuardAction>>
  breaker: GuardBreaker
  restricted?: GuardRestricted | null
  floods: GuardFlood[]
  config: GuardConfig
}

export interface Drive {
  storage_id: string
  title: string
  name: string
  url: string
  login: string
  has_password: boolean
}

export interface DrivePassword {
  storage_id: string
  login: string
  password: string
}
