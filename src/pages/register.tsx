import { type FormEvent, useEffect, useRef, useState } from 'react'
import { StatusLight } from '@/components/fx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useCountdown } from '@/hooks/use-countdown'
import { ApiError } from '@/lib/api'
import { describeError, register, retryAfterOf } from '@/lib/auth'
import { formatDuration } from '@/lib/format'
import { t } from '@/lib/i18n'
import { AuthError, AuthShell, AuthSwitch, PasswordInput } from './login'

export function RegisterPage() {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [until, setUntil] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const wait = useCountdown(until)
  const abort = useRef<AbortController>(null)

  useEffect(() => () => abort.current?.abort(), [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    setError('')
    setUntil(null)
    try {
      await register(login, password, controller.signal)
      setDone(true)
    } catch (e) {
      if (controller.signal.aborted) return
      setError(e instanceof ApiError && e.code === 'rate_limited' ? t('register.rateLimited') : describeError(e))
      const retry = retryAfterOf(e)
      if (retry) setUntil(Date.now() + retry * 1000)
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <AuthShell title={t('register.doneTitle')} subtitle={t('register.subtitle')}>
        <div className="grid gap-4" role="status">
          <p className="fx-well flex items-center gap-2 px-4 py-3 text-sm">
            <StatusLight ok /> {t('register.done')}
          </p>
          <AuthSwitch text="" to="/login" link={t('register.toLogin')} />
        </div>
      </AuthShell>
    )

  return (
    <AuthShell title={t('register.title')} subtitle={t('register.subtitle')}>
      <form onSubmit={submit} className="grid gap-4" aria-busy={busy}>
        <div className="grid gap-2">
          <Label htmlFor="login">{t('login.login')}</Label>
          <Input
            id="login"
            autoComplete="username"
            minLength={3}
            maxLength={64}
            pattern="[A-Za-z0-9_.\-]{3,64}"
            title={t('register.loginHint')}
            aria-describedby="login-hint"
            autoFocus
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            required
          />
          <p id="login-hint" className="text-xs text-muted-foreground">{t('register.loginHint')}</p>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="password">{t('login.password')}</Label>
          <PasswordInput id="password" autoComplete="new-password" minLength={8} maxLength={256} aria-describedby="password-hint" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <p id="password-hint" className="text-xs text-muted-foreground">{t('register.passwordHint')}</p>
        </div>
        <AuthError error={error} wait={wait} />
        <Button type="submit" size="lg" className="mt-1 h-11" disabled={busy || wait > 0}>
          {busy ? (
            <>
              <StatusLight ok="wait" /> {t('register.checking')}
            </>
          ) : wait > 0 ? (
            t('login.wait', { time: formatDuration(wait) })
          ) : (
            t('register.submit')
          )}
        </Button>
        <AuthSwitch text={t('register.haveAccount')} to="/login" link={t('onboarding.signIn')} />
      </form>
    </AuthShell>
  )
}
