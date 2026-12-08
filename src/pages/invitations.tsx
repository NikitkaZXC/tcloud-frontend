import { useQuery } from '@tanstack/react-query'
import { CheckIcon, XIcon } from 'lucide-react'
import { PageTitle } from '@/components/fx'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAction } from '@/hooks/use-action'
import { errorMessage } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { t } from '@/lib/i18n'
import { acceptInvitation, declineInvitation, INVITATIONS_KEY, myInvitations } from '@/lib/invitations'
import { PRESET_LABELS, presetOf } from '@/lib/shares'
import type { Invitation } from '@/lib/types'

export function InvitationsPage() {
  const invitations = useQuery({ queryKey: INVITATIONS_KEY, queryFn: myInvitations })
  const accept = useAction(acceptInvitation, { invalidate: [INVITATIONS_KEY, ['storages'], ['me']], success: t('invitations.accepted') })
  const decline = useAction(declineInvitation, { invalidate: [INVITATIONS_KEY], success: t('invitations.declined') })

  return (
    <div className="grid gap-4">
      <PageTitle text={t('nav.invitations')} />
      {invitations.isPending && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {invitations.error && <p className="text-destructive">{errorMessage(invitations.error)}</p>}
      {invitations.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('invitations.none')}</p>}
      {!!invitations.data?.length && (
        <ul className="fx-panel grid divide-y">
          {invitations.data.map((invitation) => (
            <li key={invitation.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
              <div className="grid min-w-0 flex-1 gap-1">
                <span className="truncate">{invitation.folder || t('invitations.wholeStorage')}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t('invitations.from', { login: invitation.inviter_login ?? '—' })} · {t('shares.until', { date: formatDate(invitation.expires_at) })}
                </span>
              </div>
              <Rights invitation={invitation} />
              <Button size="sm" onClick={() => accept.mutate(invitation)} disabled={accept.isPending}>
                <CheckIcon /> {t('invitations.accept')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => decline.mutate(invitation)} disabled={decline.isPending}>
                <XIcon /> {t('invitations.decline')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Rights({ invitation }: { invitation: Invitation }) {
  const preset = invitation.recursive ? presetOf(invitation) : null
  if (preset) return <Badge variant="secondary">{t(PRESET_LABELS[preset])}</Badge>
  const flags = (['can_read', 'can_upload', 'can_delete'] as const).filter((flag) => invitation[flag])
  return (
    <div className="flex gap-1">
      {flags.map((flag) => (
        <Badge key={flag} variant="secondary">
          {t(`grants.${flag.slice(4) as 'read' | 'upload' | 'delete'}`)}
        </Badge>
      ))}
    </div>
  )
}
