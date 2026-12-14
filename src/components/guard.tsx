import { useQueryClient } from '@tanstack/react-query'
import { PlayIcon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { Ring, Section, StatusLight } from '@/components/fx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { useAction } from '@/hooks/use-action'
import { useNow } from '@/hooks/use-countdown'
import { GUARD_KEY, useGuard } from '@/hooks/use-guard'
import { isAdmin, useMe } from '@/hooks/use-me'
import { api, errorMessage } from '@/lib/api'
import { formatShortDate, formatSpan } from '@/lib/format'
import { configPatch, GUARD_FIELDS, GUARD_ORIGINS, GUARD_WINDOWS, guardAlert, guardRings, type GuardRing, type GuardWindow, limitRows, limitsAlert, type LoadTone, loadRows, SAFETY_DOC, sparkPoints } from '@/lib/guard'
import { type Key, t } from '@/lib/i18n'
import type { GuardConfig, GuardLoad, GuardStats, GuardStatus } from '@/lib/types'

const className = (id: string) => t(`guard.class.${id}` as Key)
const kindName = (id: string) => t(`guard.kind.${id}` as Key)
const limitName = (id: string) => t(`guard.limit.${id}` as Key)

function caption(ring: GuardRing) {
  if (ring.unpaced) return t('guard.unpaced')
  return t(ring.id === 'create' ? 'guard.perDay' : ring.id === 'download' ? 'guard.slots' : 'guard.perMinute', { n: ring.limit })
}

const BAR: Record<LoadTone, string> = {
  ok: '[&_[data-slot=progress-indicator]]:bg-success',
  busy: '[&_[data-slot=progress-indicator]]:bg-warning',
  fail: '[&_[data-slot=progress-indicator]]:bg-destructive',
}
const TEXT: Record<LoadTone, string> = { ok: 'text-success', busy: 'text-warning', fail: 'text-destructive' }

function Sparkline({ series, tone, label }: { series: number[]; tone: LoadTone; label: string }) {
  return (
    <svg viewBox="0 0 120 24" className={`h-6 w-30 shrink-0 ${TEXT[tone]}`} role="img" aria-label={label}>
      <polyline points={sparkPoints(series, 120, 22)} transform="translate(0 1)" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

function GuardLoadView({ status }: { status: GuardStatus }) {
  const [span, setSpan] = useState<GuardWindow>('1')
  const load = status.stats.windows[span]
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="fx-label mr-auto">{t('guard.load')}</h3>
        {GUARD_WINDOWS.map((key) => (
          <Button key={key} type="button" size="sm" variant={span === key ? 'default' : 'outline'} aria-pressed={span === key} onClick={() => setSpan(key)}>
            {t('guard.minutes', { n: key })}
          </Button>
        ))}
      </div>
      <ul className="grid gap-2 text-sm">
        {loadRows(status, span).map((row) => (
          <li key={row.id} className="fx-dotted flex flex-wrap items-center gap-x-4 gap-y-1 border-b pb-2">
            <span className="w-24 shrink-0">{className(row.id)}</span>
            {row.limit ? <Progress value={Math.min(row.ratio, 1) * 100} aria-label={className(row.id)} className={`h-2 min-w-24 flex-1 rounded-none ${BAR[row.tone]}`} /> : <span className="min-w-24 flex-1" />}
            <span className={`w-28 tabular-nums ${row.limit ? TEXT[row.tone] : ''}`}>{row.limit ? t('guard.usedOf', { used: row.used, limit: row.limit }) : `${row.used} · ${t('guard.unpaced')}`}</span>
            <span className="w-28 text-xs text-muted-foreground tabular-nums">{row.remaining != null && t('guard.left', { n: row.remaining })}</span>
            <Sparkline series={row.series} tone={row.tone} label={t('guard.spark', { n: row.series.reduce((sum, value) => sum + value, 0) })} />
          </li>
        ))}
      </ul>
      <div className="grid gap-2">
        <h3 className="fx-label">{t('guard.origins')}</h3>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {GUARD_ORIGINS.map((id) => {
            const counts = load.origins[id]
            const total = counts?.total ?? 0
            return (
              <li key={id} className={`flex flex-wrap gap-x-3 ${total ? '' : 'text-muted-foreground'}`}>
                <span className="w-36">{t(`guard.origin.${id}` as Key)}</span>
                <span className="tabular-nums">{total}</span>
                {total > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {Object.entries(counts?.actions ?? {})
                      .map(([action, n]) => `${className(action)} ${n}`)
                      .join(' · ')}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </div>
      <p className={`text-sm ${load.flood_waits.total ? 'text-destructive' : 'text-muted-foreground'}`}>
        {t('guard.floodWaits', { n: load.flood_waits.total })}
        {Object.entries(load.flood_waits.kinds ?? {}).map(([kind, n]) => (
          <span key={kind} className="ml-3 text-xs">
            {kindName(kind)} {n}
          </span>
        ))}
      </p>
      <GuardLimitsView load={load} stats={status.stats} />
    </div>
  )
}

function GuardLimitsView({ load, stats }: { load: GuardLoad; stats: GuardStats }) {
  const rows = limitRows(load)
  const alert = limitsAlert(stats)
  const users = load.limits?.users ?? []
  return (
    <div className="grid gap-2">
      <h3 className="fx-label">{t('guard.limits')}</h3>
      {alert && (
        <p role="status" className={`flex items-center gap-2 border px-3 py-2 text-sm ${alert.tone === 'fail' ? 'border-destructive bg-destructive/10 text-destructive' : 'border-warning bg-warning/10 text-warning'}`}>
          <StatusLight ok={false} />
          {t('guard.limitsRecent', { ids: alert.ids.map(limitName).join(', ') })}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('guard.limitsNone')}</p>
      ) : (
        <ul className="grid gap-1 text-sm">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap gap-x-4">
              <span className="w-64">{limitName(row.id)}</span>
              <span className={`tabular-nums ${row.rejects ? 'text-destructive' : 'text-warning'}`}>{row.count}</span>
              <span className="text-xs text-muted-foreground uppercase">{t(row.rejects ? 'guard.limitRejects' : 'guard.limitQueues')}</span>
              {row.wait > 0 && <span className="text-xs text-muted-foreground">{t('guard.limitWait', { time: formatSpan(Math.round(row.wait)) })}</span>}
            </li>
          ))}
        </ul>
      )}
      {users.length > 0 && (
        <div className="grid gap-1">
          <h4 className="text-xs text-muted-foreground uppercase">{t('guard.limitUsers')}</h4>
          <ul className="grid gap-1 text-sm">
            {users.map((user) => (
              <li key={user.user_id} className="flex flex-wrap gap-x-3">
                <span className="w-36 truncate">{user.login ?? '—'}</span>
                <span className="tabular-nums">{user.count}</span>
                <span className="text-xs text-muted-foreground">
                  {Object.entries(user.limits)
                    .map(([id, n]) => `${limitName(id)} ${n}`)
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

export function GuardBanner() {
  const { data: me } = useMe()
  const guard = useGuard(isAdmin(me))
  const now = useNow(!!guard.data)
  const alert = guardAlert(guard.data, now)
  if (!alert || !guard.data) return null
  const { breaker } = guard.data
  return (
    <div role="alert" className="mb-6 grid gap-1 border border-destructive bg-destructive/10 px-4 py-3 text-sm text-destructive">
      {alert.restricted && (
        <p className="flex flex-wrap items-center gap-2 text-base">
          <StatusLight ok={false} />
          {t('guard.bannerRestricted', { kind: kindName(alert.restricted) })}
          {guard.data.restricted?.probe_at && <span>{t('guard.restrictedProbe', { time: formatShortDate(guard.data.restricted.probe_at), n: (guard.data.restricted.probes ?? 0) + 1 })}</span>}
          <a href={SAFETY_DOC} target="_blank" rel="noreferrer" className="fx-more text-sm">
            {t('guard.restrictedMore')}
          </a>
        </p>
      )}
      {alert.breaker && !alert.restricted && (
        <p className="flex items-center gap-2">
          <StatusLight ok={false} />
          {t('guard.bannerBreaker', { reason: breaker.reason ?? '—', until: formatShortDate(breaker.until) })}
        </p>
      )}
      {alert.paused.length > 0 && (
        <p className="flex items-center gap-2">
          <StatusLight ok={false} />
          {t('guard.bannerPaused', { classes: alert.paused.map(className).join(', '), time: formatSpan(alert.wait) })}
        </p>
      )}
    </div>
  )
}

export function GuardSection({ root }: { root: boolean }) {
  const guard = useGuard(true)
  const queryClient = useQueryClient()
  const now = useNow(!!guard.data)
  const resume = useAction(() => api.post<GuardStatus>('/telegram/guard/resume'), {
    success: t('guard.resumed'),
    onSuccess: (status) => queryClient.setQueryData(GUARD_KEY, status),
  })
  const status = guard.data
  const breaker = status?.breaker

  return (
    <Section label={t('dashboard.telegram')}>
      {guard.error && <p className="text-sm text-destructive">{errorMessage(guard.error)}</p>}
      {status && breaker && (
        <>
          <ul className="flex flex-wrap justify-center gap-x-6 gap-y-5 sm:justify-start">
            {guardRings(status, now).map((ring) => (
              <li key={ring.id}>
                <Ring
                  size="sm"
                  value={ring.value}
                  center={ring.unpaced ? '∞' : Math.round(ring.current)}
                  label={className(ring.id)}
                  caption={
                    <>
                      {caption(ring)}
                      {ring.paused > 0 && <span className="block text-destructive">{t('guard.paused', { time: formatSpan(ring.paused) })}</span>}
                      {!ring.paused && ring.slow > 0 && <span className="block">{t('guard.slow', { time: formatSpan(ring.slow) })}</span>}
                    </>
                  }
                  tone={ring.paused ? 'fail' : ring.slow ? 'busy' : 'ok'}
                />
              </li>
            ))}
          </ul>
          {status.stats && <GuardLoadView status={status} />}
          <div className="fx-dotted flex flex-wrap items-center gap-3 border-t pt-5 text-sm">
            <StatusLight ok={!breaker.open} />
            <span className="fx-label">{t('guard.breaker')}</span>
            <span className={breaker.open ? 'text-destructive' : 'text-muted-foreground'}>{breaker.open ? `${t('guard.breakerOpen')}: ${breaker.reason ?? '—'}` : t('guard.breakerOk')}</span>
            {breaker.open && <span className="text-xs text-muted-foreground">{t('guard.breakerSince', { date: formatShortDate(breaker.since), until: formatShortDate(breaker.until) })}</span>}
            {root && (
              <Confirm title={t('guard.resumeQ')} description={t('guard.resumeHint')} action={t('guard.resume')} onConfirm={() => resume.mutate()}>
                <Button size="sm" variant="outline" className="ml-auto" disabled={resume.isPending}>
                  <PlayIcon />
                  {t('guard.resume')}
                </Button>
              </Confirm>
            )}
          </div>
          <div className="grid gap-2">
            <h3 className="fx-label">{t('guard.floods')}</h3>
            {status.floods.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('guard.noFloods')}</p>
            ) : (
              <ul className="grid gap-1 text-sm">
                {status.floods.slice(0, 10).map((flood) => (
                  <li key={`${flood.at}${flood.action}`} className="flex flex-wrap gap-x-4">
                    <span className="text-muted-foreground">{formatShortDate(flood.at)}</span>
                    <span>{formatSpan(flood.seconds)}</span>
                    <span>{className(flood.action)}</span>
                    {flood.kind && flood.kind !== 'flood_wait' && <span className={flood.kind === 'peer_flood' || flood.kind === 'frozen' ? 'text-destructive' : ''}>{kindName(flood.kind)}</span>}
                    <span className="text-xs text-muted-foreground uppercase">{t(flood.background ? 'guard.background' : 'guard.interactive')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Section>
  )
}

const TIPS: Key[] = ['guard.tip.sim', 'guard.tip.password', 'guard.tip.premium', 'guard.tip.sessions', 'guard.tip.share', 'guard.tip.deletes', 'guard.tip.spam']

export function GuardSettings() {
  const guard = useGuard(true)
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Partial<Record<keyof GuardConfig, string>>>({})
  const [busy, setBusy] = useState(false)
  const config = guard.data?.config
  const patch = config ? configPatch(config, draft) : {}

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      queryClient.setQueryData(GUARD_KEY, await api.patch<GuardStatus>('/telegram/guard/config', patch))
      setDraft({})
      toast.success(t('guard.saved'))
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-5">
      <p className="max-w-xl text-sm text-muted-foreground">{t('guard.settingsHint')}</p>
      {guard.error && <p className="text-sm text-destructive">{errorMessage(guard.error)}</p>}
      {config && (
        <form onSubmit={submit} className="grid">
          {GUARD_FIELDS.map(({ key, min, max, step }) => (
            <label key={key} className="fx-dotted flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b py-2.5">
              <span className="grid min-w-0 flex-1 basis-56 gap-0.5">
                <span className="text-base">{t(`guard.cfg.${key}` as Key)}</span>
                <span className="text-xs text-muted-foreground">{t(`guard.cfgHint.${key}` as Key)}</span>
              </span>
              <Input type="number" min={min} max={max} step={step ?? 1} inputMode="decimal" value={draft[key] ?? String(config[key])} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} className="w-32" />
            </label>
          ))}
          <Button type="submit" className="mt-4 justify-self-start" disabled={busy || !Object.keys(patch).length}>
            {t('common.save')}
          </Button>
        </form>
      )}
      <div className="grid gap-2">
        <h3 className="fx-label">{t('guard.tips')}</h3>
        <ul className="grid list-disc gap-1 pl-5 text-sm">
          {TIPS.map((tip) => (
            <li key={tip}>{t(tip)}</li>
          ))}
        </ul>
        <a href={SAFETY_DOC} target="_blank" rel="noreferrer" className="fx-more justify-self-start text-sm">
          {t('guard.more')}
        </a>
      </div>
    </div>
  )
}
