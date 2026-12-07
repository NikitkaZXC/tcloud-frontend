import { LogOutIcon, XIcon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'
import { PageTitle } from '@/components/fx'
import { ApiKeys } from '@/components/api-keys'
import { Confirm } from '@/components/confirm'
import { GrantList } from '@/components/grants'
import { SessionsCard } from '@/components/sessions'
import { MyLinks } from '@/components/share-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAction } from '@/hooks/use-action'
import { isAdmin, logout, useMe, useSignedOut } from '@/hooks/use-me'
import { api } from '@/lib/api'
import type { UserSession } from '@/lib/types'
import { t } from '@/lib/i18n'

export function AccountPage() {
  const { data: me } = useMe()
  if (!me) return null

  return (
    <div className="grid gap-4">
      <PageTitle text={me.login} className="normal-case">
        <Badge variant="outline">{me.role}</Badge>
      </PageTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        {me.role !== 'root' && <PasswordCard />}
        <ApiKeys userId={me.id} />
        <Sessions />
        <MyLinks />
        {!isAdmin(me) && (
          <Card>
            <CardHeader>
              <CardTitle>{t('account.grants')}</CardTitle>
            </CardHeader>
            <CardContent>
              <GrantList grants={me.grants} />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}

function PasswordCard() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const change = useAction(() => api.post('/auth/password', { current_password: current, new_password: next }), {
    success: t('account.passwordChanged'),
    invalidate: [['sessions'], ['api-keys']],
    onSuccess: () => {
      setCurrent('')
      setNext('')
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    change.mutate()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('login.password')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="current-password">{t('account.current')}</Label>
            <Input id="current-password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-password">{t('account.new')}</Label>
            <Input id="new-password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
          </div>
          <p className="text-xs text-muted-foreground">{t('account.passwordNote')}</p>
          <Button type="submit" className="justify-self-start" disabled={change.isPending}>
            {t('account.change')}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

function Sessions() {
  const signedOut = useSignedOut()
  const end = (session: UserSession) => {
    const send = () => api.del(`/auth/sessions/${session.id}`)
    return session.is_current ? logout(send) : send()
  }
  const endOthers = useAction(() => api.del<{ revoked: number }>('/auth/sessions'), {
    invalidate: [['sessions']],
    onSuccess: (result) => toast.success(t('account.endedOthers', { n: result.revoked })),
  })
  const logoutAll = useAction(() => logout(() => api.post('/auth/logout/all')), { onSuccess: signedOut })

  return (
    <SessionsCard
      queryKey={['sessions']}
      url="/auth/sessions"
      end={end}
      onEnded={(session) => session.is_current && signedOut()}
      actions={
        <>
          <Confirm title={t('account.endOthersQ')} description={t('account.endOthersHint')} action={t('account.end')} onConfirm={() => endOthers.mutate()}>
            <Button variant="outline" size="sm" disabled={endOthers.isPending}>
              <XIcon /> {t('account.endOthers')}
            </Button>
          </Confirm>
          <Confirm title={t('account.logoutAllQ')} action={t('nav.logout')} onConfirm={() => logoutAll.mutate()}>
            <Button variant="outline" size="sm">
              <LogOutIcon /> {t('account.everywhere')}
            </Button>
          </Confirm>
        </>
      }
    />
  )
}
