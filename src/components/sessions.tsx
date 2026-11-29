import { type QueryKey, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useAction } from '@/hooks/use-action'
import { api, errorMessage } from '@/lib/api'
import { deviceName } from '@/lib/devices'
import { formatShortDate } from '@/lib/format'
import type { UserSession } from '@/lib/types'
import { t } from '@/lib/i18n'

export function SessionsCard({
  queryKey,
  url,
  end,
  onEnded,
  actions,
}: {
  queryKey: QueryKey
  url: string
  end: (session: UserSession) => Promise<unknown>
  onEnded?: (session: UserSession) => void
  actions?: ReactNode
}) {
  const queryClient = useQueryClient()
  const sessions = useQuery({ queryKey, queryFn: () => api.get<UserSession[]>(url) })
  const revoke = useAction((session: UserSession) => end(session).finally(() => queryClient.invalidateQueries({ queryKey })))

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>{t('account.sessions')}</CardTitle>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </CardHeader>
      <CardContent>
        {sessions.error && <p className="text-sm text-destructive">{errorMessage(sessions.error)}</p>}
        {sessions.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('account.sessionsNone')}</p>}
        <ul className="grid divide-y">
          {sessions.data?.map((session) => (
            <li key={session.id} className="flex items-center gap-2 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2">
                  <span className="truncate" title={session.user_agent ?? undefined}>{deviceName(session.user_agent) ?? t('account.unknown')}</span>
                  {session.is_current && <Badge>{t('account.currentSession')}</Badge>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {session.ip_address ?? '—'} · {t('account.signedIn', { date: formatShortDate(session.signed_in_at) })} · {t('account.active', { date: formatShortDate(session.last_active_at) })}
                </p>
              </div>
              <Button variant="ghost" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(session, { onSuccess: () => onEnded?.(session) })}>
                {t('account.end')}
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
