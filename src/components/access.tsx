import { useQuery } from '@tanstack/react-query'
import { LinkIcon, MailIcon, ShieldIcon, Trash2Icon, UsersIcon } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Confirm } from '@/components/confirm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAction } from '@/hooks/use-action'
import { ACCESS_CHANGED, accessKey, entryFolder, relationText, revokeAccess, rightsText, storageAccess, whoText } from '@/lib/access'
import { errorMessage } from '@/lib/api'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import type { Access, AccessEntry, AccessMark } from '@/lib/types'

const REVOKED = { user: 'user.revoked', link: 'shares.revoked', invitation: 'invitations.revoked' } as const
const REVOKE_HINT = { user: 'access.revokeUserHint', link: 'shares.revokeHint', invitation: 'invitations.revokeHint' } as const

const markClass = (mark: AccessMark) => cn('size-3.5', mark === 'self' ? 'text-primary' : 'text-muted-foreground opacity-60')
const markText = (kind: 'people' | 'links', mark: AccessMark) => t(`access.${kind}.${mark}`)

export function AccessMarks({ access, onOpen }: { access?: Access | null; onOpen: () => void }) {
  if (!access?.people && !access?.links) return null
  const label = [access.people && markText('people', access.people), access.links && markText('links', access.links)].filter(Boolean).join(', ')
  return (
    <button type="button" onClick={onOpen} aria-label={label} title={label} className="inline-flex shrink-0 items-center gap-1 rounded-sm p-0.5 hover:bg-accent">
      {access.people && <UsersIcon data-mark={access.people} className={markClass(access.people)} aria-hidden />}
      {access.links && <LinkIcon data-mark={access.links} className={markClass(access.links)} aria-hidden />}
    </button>
  )
}

export function AccessButton({ onOpen, label = true }: { onOpen: () => void; label?: boolean }) {
  return label ? (
    <Button variant="outline" onClick={onOpen}>
      <ShieldIcon /> <span className="max-sm:sr-only">{t('access.open')}</span>
    </Button>
  ) : (
    <Button variant="ghost" size="icon-sm" aria-label={t('access.open')} onClick={onOpen}>
      <ShieldIcon />
    </Button>
  )
}

function Row({ storageId, entry, storage, onGo }: { storageId: string; entry: AccessEntry; storage: string; onGo: (path: string) => void }) {
  const revoke = useAction(() => revokeAccess(storageId, entry), { invalidate: [...ACCESS_CHANGED, ['shares'], ['my-shares'], ['storage-grants', storageId]], success: t(REVOKED[entry.kind]) })
  const who = whoText(entry)
  return (
    <li className="grid gap-1 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {entry.kind === 'link' ? <LinkIcon className="size-4 text-primary" aria-hidden /> : entry.kind === 'invitation' ? <MailIcon className="size-4 text-muted-foreground" aria-hidden /> : <UsersIcon className="size-4 text-primary" aria-hidden />}
        <span className="min-w-0 flex-1 truncate">{who}</span>
        <Badge variant="secondary">{rightsText(entry)}</Badge>
        <Confirm title={t('access.revokeQ', { name: who })} description={t(REVOKE_HINT[entry.kind])} action={t('shares.revokeAction')} onConfirm={() => revoke.mutate()}>
          <Button variant="ghost" size="icon-sm" aria-label={t('access.revoke', { name: who })} disabled={revoke.isPending}>
            <Trash2Icon />
          </Button>
        </Confirm>
      </div>
      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        <span className="uppercase">{t(`access.type.${entry.type}`)}</span>
        <button type="button" className="truncate text-left hover:underline" onClick={() => onGo(entryFolder(entry))}>
          {relationText(entry, storage)}
        </button>
      </p>
    </li>
  )
}

export function AccessDialog({ storageId, path, name, storage, open, onOpenChange }: { storageId: string; path: string; name: string; storage: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const entries = useQuery({ queryKey: accessKey(storageId, path), queryFn: () => storageAccess(storageId, path), enabled: open })

  function go(target: string) {
    onOpenChange(false)
    navigate(`/files?path=${encodeURIComponent(target)}`)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="break-all pr-6">{t('access.title', { name })}</DialogTitle>
        </DialogHeader>
        {entries.isPending && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
        {entries.error && <p className="text-sm text-destructive">{errorMessage(entries.error)}</p>}
        {entries.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('access.none')}</p>}
        {!!entries.data?.length && (
          <ul className="grid divide-y">
            {entries.data.map((entry) => (
              <Row key={`${entry.kind}-${entry.id}`} storageId={storageId} entry={entry} storage={storage} onGo={go} />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
