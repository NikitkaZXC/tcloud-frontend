import { useQueryClient } from '@tanstack/react-query'
import { PlayIcon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { Ring, Section, StatusLight } from '@/components/fx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAction } from '@/hooks/use-action'
import { useNow } from '@/hooks/use-countdown'
import { GUARD_KEY, useGuard } from '@/hooks/use-guard'
import { isAdmin, useMe } from '@/hooks/use-me'
import { api, errorMessage } from '@/lib/api'
import { formatShortDate, formatSpan } from '@/lib/format'
import { configPatch, GUARD_FIELDS, guardAlert, guardRings, type GuardRing, SAFETY_DOC } from '@/lib/guard'
import { type Key, t } from '@/lib/i18n'
import type { GuardConfig, GuardStatus } from '@/lib/types'

const className = (id: string) => t(`guard.class.${id}` as Key)

function caption(ring: GuardRing) {
  if (ring.unpaced) return t('guard.unpaced')
  return t(ring.id === 'create' ? 'guard.perDay' : ring.id === 'download' ? 'guard.slots' : 'guard.perMinute', { n: ring.limit })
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
      {alert.breaker && (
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
