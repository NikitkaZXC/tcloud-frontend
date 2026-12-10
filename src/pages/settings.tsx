import { useQueryClient } from '@tanstack/react-query'
import { CopyIcon, RotateCcwIcon } from 'lucide-react'
import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { GuardSettings } from '@/components/guard'
import { PageTitle, PixelToggle, Section } from '@/components/fx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAction } from '@/hooks/use-action'
import { isAdmin, useMe } from '@/hooks/use-me'
import { api } from '@/lib/api'
import { copy } from '@/lib/clipboard'
import type { WebhookSecret as WebhookSecretBody } from '@/lib/types'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PAGE_SIZES, pageSize } from '@/lib/files'
import { save as saveLocal } from '@/lib/prefs'
import { pageSizeOf, resetSettings, RETENTION_DAYS, type RetentionDays, type Settings, settingsError, type SettingsPatch, type TorrentLimits, updateSettings, useSettings } from '@/lib/settings'
import { type Key, t } from '@/lib/i18n'
import { type Theme, THEME_SWATCHES, THEMES } from '@/lib/theme'
import { cn } from '@/lib/utils'

type Ui = Settings['interface']

function save(patch: SettingsPatch) {
  updateSettings(patch).catch((error) => toast.error(settingsError(error)))
}

function Row({ label, hint, children }: { label: string; hint?: string; children: (ids: { label: string; hint?: string }) => ReactNode }) {
  const id = useId()
  const ids = { label: `${id}l`, hint: hint ? `${id}h` : undefined }
  return (
    <div className="fx-dotted flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b py-2.5 last:border-b-0">
      <div className="grid min-w-0 flex-1 basis-56 gap-0.5">
        <span id={ids.label} className="text-base">
          {label}
        </span>
        {hint && (
          <span id={ids.hint} className="text-xs text-muted-foreground">
            {hint}
          </span>
        )}
      </div>
      {children(ids)}
    </div>
  )
}

function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void }) {
  return (
    <Row label={label} hint={hint}>
      {(ids) => <PixelToggle checked={checked} disabled={disabled} onChange={onChange} labelledBy={ids.label} describedBy={ids.hint} />}
    </Row>
  )
}

function Choice<T extends string>({ label, hint, value, options, onChange }: { label: string; hint?: string; value: T; options: [T, string, boolean?][]; onChange: (next: T) => void }) {
  return (
    <Row label={label} hint={hint}>
      {(ids) => (
        <Select value={value} onValueChange={(next) => onChange(next as T)}>
          <SelectTrigger className="w-full sm:w-56" aria-labelledby={ids.label} aria-describedby={ids.hint}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map(([option, text, disabled]) => (
              <SelectItem key={option} value={option} disabled={disabled}>
                {text}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Row>
  )
}

const THEME_LABELS = {
  system: 'settings.themeSystem',
  dark: 'settings.themeDark',
  light: 'settings.themeLight',
  sunset: 'settings.themeSunset',
  navy: 'settings.themeNavy',
  lavender: 'settings.themeLavender',
  clay: 'settings.themeClay',
} as const

function swatch(theme: Theme) {
  if (theme === 'system') return `linear-gradient(135deg, ${THEME_SWATCHES.dark[0]} 50%, ${THEME_SWATCHES.light[0]} 50%)`
  return `linear-gradient(135deg, ${THEME_SWATCHES[theme].join(', ')})`
}

function ThemePicker({ value, onChange }: { value: Theme; onChange: (next: Theme) => void }) {
  return (
    <Row label={t('settings.theme')} hint={t('settings.themeHint')}>
      {(ids) => (
        <div role="radiogroup" aria-labelledby={ids.label} aria-describedby={ids.hint} className="flex flex-wrap gap-2">
          {(['system', ...THEMES] as Theme[]).map((theme) => (
            <button
              key={theme}
              type="button"
              role="radio"
              aria-checked={value === theme}
              onClick={() => onChange(theme)}
              className={cn('grid w-18 gap-1 border p-1 text-xs', value === theme ? 'border-foreground' : 'text-muted-foreground hover:border-ring')}
            >
              <span aria-hidden className="h-8 border border-border" style={{ background: swatch(theme) }} />
              {t(THEME_LABELS[theme])}
            </button>
          ))}
        </div>
      )}
    </Row>
  )
}

const priorities = (admin: boolean): [Settings['uploads']['priority'], string, boolean][] => [
  ['low', t('priority.low'), false],
  ['normal', t('priority.normal'), false],
  ['high', t(admin ? 'priority.high' : 'priority.highAdmin'), !admin],
]

const MIB = 1024 * 1024

function NumberSetting({ label, hint, value, min = 0, max, scale = 1, onSave }: { label: string; hint: string; value: number; min?: number; max?: number; scale?: number; onSave: (next: number) => Promise<unknown> }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const text = draft ?? (value ? String(Math.round(value / scale)) : '')
  const next = Math.min(max ?? Infinity, Math.max(min, Math.round(Number(text) || 0))) * scale

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await onSave(next)
      setDraft(null)
    } catch (e) {
      toast.error(settingsError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Row label={label} hint={hint}>
      {(ids) => (
        <form onSubmit={submit} className="flex gap-2">
          <Input
            type="number"
            min={min}
            max={max}
            step={1}
            inputMode="numeric"
            placeholder={String(min)}
            value={text}
            onChange={(e) => setDraft(e.target.value)}
            aria-labelledby={ids.label}
            aria-describedby={ids.hint}
            className="w-32"
          />
          <Button type="submit" disabled={busy || next === value}>
            {t('common.save')}
          </Button>
        </form>
      )}
    </Row>
  )
}

const TORRENT_FIELDS: [keyof TorrentLimits, Key, Key, number, number?][] = [
  ['max_size_mb', 'settings.torrentMaxSize', 'settings.torrentMaxSizeHint', 0],
  ['max_files', 'settings.torrentMaxFiles', 'settings.torrentMaxFilesHint', 1, 10000],
  ['max_per_user', 'settings.torrentPerUser', 'settings.torrentPerUserHint', 0],
  ['max_active', 'settings.torrentActive', 'settings.torrentActiveHint', 0],
  ['stall_minutes', 'settings.torrentStall', 'settings.torrentStallHint', 1],
  ['metadata_minutes', 'settings.torrentMetadata', 'settings.torrentMetadataHint', 1],
  ['choose_minutes', 'settings.torrentChoose', 'settings.torrentChooseHint', 1],
  ['file_max_kb', 'settings.torrentFileMax', 'settings.torrentFileMaxHint', 1, 16384],
]

function Webhook({ value }: { value: string | null }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const text = draft ?? value ?? ''
  const id = useId()

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await updateSettings({ uploads: { webhook_url: text.trim() || null } })
      setDraft(null)
      toast.success(t(text.trim() ? 'settings.webhookSaved' : 'settings.webhookOff'))
    } catch (e) {
      setError(settingsError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-2">
      <label htmlFor={id} className="text-base">
        {t('settings.webhook')}
      </label>
      <p id={`${id}h`} className="max-w-xl text-xs text-muted-foreground">
        {t('settings.webhookHint')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Input
          id={id}
          type="url"
          inputMode="url"
          placeholder="https://hooks.example.com/tcloud"
          value={text}
          maxLength={2048}
          onChange={(e) => {
            setDraft(e.target.value)
            setError('')
          }}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${id}e` : `${id}h`}
          className="min-w-0 flex-1 basis-64"
        />
        <Button type="submit" disabled={busy || text === (value ?? '')}>
          {t('common.save')}
        </Button>
        {value && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => setDraft('')}>
            {t('common.clear')}
          </Button>
        )}
      </div>
      {error && (
        <p id={`${id}e`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <WebhookSecret />
    </form>
  )
}

function WebhookSecret() {
  const [secret, setSecret] = useState<WebhookSecretBody | null>(null)
  const reveal = useAction(() => api.get<WebhookSecretBody>('/account/webhook-secret'), { onSuccess: setSecret })
  return (
    <div className="grid gap-2 border-t pt-2">
      <p className="max-w-xl text-xs text-muted-foreground">{t('settings.webhookSignature')}</p>
      {secret ? (
        <div className="flex flex-wrap gap-2">
          <Input readOnly value={secret.secret} aria-label={t('settings.webhookSecret')} className="min-w-0 flex-1 basis-64" onFocus={(e) => e.target.select()} />
          <Button type="button" variant="outline" onClick={() => copy(secret.secret, t('settings.webhookSecret'))}>
            <CopyIcon /> {t('common.copy')}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setSecret(null)}>
            {t('settings.webhookSecretHide')}
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" className="justify-self-start" disabled={reveal.isPending} onClick={() => reveal.mutate()}>
          {t('settings.webhookSecretShow')}
        </Button>
      )}
    </div>
  )
}

export function SettingsPage() {
  const settings = useSettings()
  const { data: me } = useMe()
  const queryClient = useQueryClient()
  const { uploads, archives } = settings
  const ui = settings.interface
  const setUi = (patch: Partial<Ui>) => save({ interface: patch })
  const [resetting, setResetting] = useState(false)

  async function reset() {
    setResetting(true)
    try {
      await resetSettings()
      toast.success(t('settings.resetDone'))
    } catch (error) {
      toast.error(settingsError(error))
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="grid">
      <header className="grid gap-4 pb-6">
        <PageTitle text={t('nav.settings')} eyebrow={t('settings.eyebrow')} />
      </header>

      <Section label={t('settings.uploads')}>
        <div className="grid">
          <Choice
            label={t('settings.sendAs')}
            hint={t('settings.sendAsHint')}
            value={uploads.send_as}
            options={[
              ['file', t('sendAs.file')],
              ['media', t('sendAs.media')],
            ]}
            onChange={(send_as) => save({ uploads: { send_as } })}
          />
          <Toggle
            label={t('settings.encrypt')}
            hint={t(uploads.send_as === 'media' ? 'settings.encryptMedia' : 'settings.encryptHint')}
            checked={uploads.encrypt && uploads.send_as === 'file'}
            disabled={uploads.send_as === 'media'}
            onChange={(encrypt) => save({ uploads: { encrypt } })}
          />
          <Choice
            label={t('settings.onConflict')}
            value={uploads.on_conflict}
            options={[
              ['error', t('conflict.error')],
              ['replace', t('conflict.replace')],
              ['keep_both', t('conflict.keepBoth')],
              ['skip', t('conflict.skip')],
            ]}
            onChange={(on_conflict) => save({ uploads: { on_conflict } })}
          />
          <Choice label={t('settings.uploadPriority')} value={uploads.priority} options={priorities(isAdmin(me))} onChange={(priority) => save({ uploads: { priority } })} />
          {isAdmin(me) && (
            <Toggle
              label={t('settings.unscannable')}
              hint={t('settings.unscannableHint')}
              checked={uploads.allow_unscannable}
              onChange={(allow_unscannable) => save({ uploads: { allow_unscannable } })}
            />
          )}
          {me?.role === 'root' && (
            <Toggle
              label={t('settings.previews')}
              hint={t('settings.previewsHint')}
              checked={uploads.previews}
              onChange={(previews) => updateSettings({ uploads: { previews } }).then(() => queryClient.invalidateQueries({ queryKey: ['account'] }), (error) => toast.error(settingsError(error)))}
            />
          )}
          {me?.role === 'root' && (
            <Toggle
              label={t('settings.antivirus')}
              hint={t('settings.antivirusHint')}
              checked={uploads.antivirus}
              onChange={(antivirus) => updateSettings({ uploads: { antivirus } }).then(() => queryClient.invalidateQueries({ queryKey: ['account'] }), (error) => toast.error(settingsError(error)))}
            />
          )}
          {me?.role === 'root' && (
            <NumberSetting
              label={t('settings.maxFileSize')}
              hint={t('settings.maxFileSizeHint')}
              value={uploads.max_file_size}
              min={0}
              scale={MIB}
              onSave={(max_file_size) => updateSettings({ uploads: { max_file_size } })}
            />
          )}
        </div>
      </Section>

      {me?.role === 'root' && (
        <Section label={t('settings.torrents')}>
          <div className="grid">
            {TORRENT_FIELDS.map(([key, label, hint, min, max]) => (
              <NumberSetting key={key} label={t(label)} hint={t(hint)} value={settings.torrents[key]} min={min} max={max} onSave={(next) => updateSettings({ torrents: { [key]: next } })} />
            ))}
          </div>
        </Section>
      )}

      <Section label={t('settings.archives')}>
        <div className="grid">
          <Choice
            label={t('settings.archiveFormat')}
            hint={t('settings.archiveFormatHint')}
            value={archives.format}
            options={(['zip', '7z', 'tar.gz', 'tar.bz2', 'tar.xz'] as const).map((format) => [format, format])}
            onChange={(format) => save({ archives: { format } })}
          />
          <Choice label={t('settings.archivePriority')} value={archives.priority} options={priorities(isAdmin(me))} onChange={(priority) => save({ archives: { priority } })} />
        </div>
      </Section>

      <Section label={t('nav.trash')}>
        <div className="grid">
          <Toggle label={t('settings.trash')} hint={t('settings.trashHint')} checked={settings.trash.enabled} onChange={(enabled) => save({ trash: { enabled } })} />
          <Choice
            label={t('settings.trashRetention')}
            hint={t('settings.trashRetentionHint')}
            value={String(settings.trash.retention_days)}
            options={RETENTION_DAYS.map((days) => [String(days), t('trash.days', { n: days })])}
            onChange={(days) => save({ trash: { retention_days: Number(days) as RetentionDays } })}
          />
        </div>
      </Section>

      <Section label={t('settings.interface')}>
        <div className="grid">
          <Choice
            label={t('settings.language')}
            hint={t('settings.languageHint')}
            value={ui.language ?? 'auto'}
            options={[
              ['auto', t('settings.languageAuto')],
              ['ru', 'Русский'],
              ['en', 'English'],
            ]}
            onChange={(language) => setUi({ language: language === 'auto' ? null : language })}
          />
          <ThemePicker value={ui.theme} onChange={(theme) => setUi({ theme })} />
          <Choice
            label={t('settings.startPage')}
            hint={t('settings.startPageHint')}
            value={ui.start_page}
            options={[
              ['dashboard', t('nav.dashboard')],
              ['storages', t('nav.storages')],
              ['tasks', t('nav.tasks')],
            ]}
            onChange={(start_page) => setUi({ start_page })}
          />
          <Choice
            label={t('settings.folderView')}
            value={ui.folder_view}
            options={[
              ['list', t('folder.list')],
              ['grid', t('folder.grid')],
            ]}
            onChange={(folder_view) => setUi({ folder_view })}
          />
          <Choice
            label={t('settings.pageSize')}
            hint={t('settings.pageSizeHint')}
            value={String(pageSizeOf(ui))}
            options={PAGE_SIZES.map((size) => [String(size), String(size)])}
            onChange={(size) => {
              const page_size = pageSize(size)
              saveLocal('page_size', String(page_size))
              setUi({ page_size })
            }}
          />
          <Choice
            label={t('settings.tasksFilter')}
            hint={t('settings.tasksFilterHint')}
            value={ui.tasks_filter}
            options={[
              ['all', t('tasks.filterAll')],
              ['active_and_failed', t('tasks.filterActive')],
            ]}
            onChange={(tasks_filter) => setUi({ tasks_filter })}
          />
          <Toggle label={t('settings.animations')} hint={t('settings.animationsHint')} checked={ui.animations} onChange={(animations) => setUi({ animations })} />
          <Toggle
            label={t('settings.confirmDelete')}
            hint={t('settings.confirmDeleteHint')}
            checked={ui.confirm_delete}
            onChange={(confirm_delete) => setUi({ confirm_delete })}
          />
        </div>
      </Section>

      <Section label={t('settings.telegram')}>
        <div className="grid">
          <Toggle
            label={t('settings.chatFolder')}
            hint={t('settings.chatFolderHint')}
            checked={settings.telegram.chat_folder}
            onChange={(chat_folder) => save({ telegram: { chat_folder } })}
          />
        </div>
      </Section>

      {me?.role === 'root' && (
        <Section label={t('guard.settings')}>
          <GuardSettings />
        </Section>
      )}

      {me?.role === 'root' && (
        <Section label={t('settings.webdav')}>
          <div className="grid">
            <Toggle
              label={t('settings.davEnabled')}
              hint={t('settings.davEnabledHint')}
              checked={settings.webdav.enabled}
              onChange={(enabled) => updateSettings({ webdav: { enabled } }).then(() => queryClient.invalidateQueries({ queryKey: ['account'] }), (error) => toast.error(settingsError(error)))}
            />
            {settings.webdav.enabled && (
              <NumberSetting
                label={t('settings.davUploads')}
                hint={t('settings.davUploadsHint')}
                value={settings.webdav.max_uploads}
                min={1}
                max={64}
                onSave={(max_uploads) => updateSettings({ webdav: { max_uploads } })}
              />
            )}
          </div>
        </Section>
      )}

      <Section label={t('settings.extras')}>
        <div className="grid">
          <Toggle label={t('settings.sounds')} hint={t('settings.soundsHint')} checked={ui.fx_sounds} onChange={(fx_sounds) => setUi({ fx_sounds })} />
          <Toggle label={t('settings.eggs')} hint={t('settings.eggsHint')} checked={ui.fx_easter_eggs} onChange={(fx_easter_eggs) => setUi({ fx_easter_eggs })} />
        </div>
      </Section>

      <Section label={t('settings.webhooks')}>
        <Webhook value={uploads.webhook_url} />
      </Section>

      <Section label={t('settings.reset')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-sm text-muted-foreground">{t('settings.resetHint')}</p>
          <Confirm title={t('settings.resetQ')} description={t('settings.resetConfirm')} action={t('user.reset')} onConfirm={reset}>
            <Button variant="destructive" disabled={resetting}>
              <RotateCcwIcon /> {t('settings.resetButton')}
            </Button>
          </Confirm>
        </div>
      </Section>
    </div>
  )
}
