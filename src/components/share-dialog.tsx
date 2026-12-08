import { useQuery } from '@tanstack/react-query'
import { CopyIcon, LockIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { type ChangeEvent, type ComponentProps, type FormEvent, useId, useState } from 'react'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { GrantList } from '@/components/grants'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAction } from '@/hooks/use-action'
import { useMe } from '@/hooks/use-me'
import { useStorages } from '@/hooks/use-storages'
import { ACCESS_CHANGED } from '@/lib/access'
import { api, errorMessage } from '@/lib/api'
import { inviteError, revokeInvitation, storageInvitations, storageInvitationsKey } from '@/lib/invitations'
import { copy } from '@/lib/clipboard'
import { formatBytes, formatDate } from '@/lib/format'
import { type Key, t } from '@/lib/i18n'
import { humanPath } from '@/lib/names'
import {
  canShare,
  closeShares,
  createShare,
  deleteShare,
  EMPTY_FORM,
  formOf,
  type LinkForm,
  MODE_LABELS,
  type ShareMode,
  type ShareTarget,
  modeOf,
  myShares,
  PASSWORD_MIN,
  type Preset,
  PRESET_LABELS,
  PRESETS,
  sharesKey,
  shareUrl,
  storageShares,
  updateShare,
} from '@/lib/shares'
import type { Invitation, ShareClosed, ShareLink, StorageGrant } from '@/lib/types'

const CHANGED = [['shares'], ['my-shares'], ...ACCESS_CHANGED]

function Field({ label, ...props }: { label: string } & ComponentProps<typeof Input>) {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
    </div>
  )
}

function Choice<K extends string>({ value, options, onChange, label }: { value: K; options: Record<K, Key>; onChange: (value: K) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap">
      {(Object.keys(options) as K[]).map((key) => (
        <Button key={key} type="button" size="sm" variant={value === key ? 'default' : 'outline'} aria-pressed={value === key} onClick={() => onChange(key)}>
          {t(options[key])}
        </Button>
      ))}
    </div>
  )
}

function LinkFields({ form, onChange, mode, hasPassword }: { form: LinkForm; onChange: (form: LinkForm) => void; mode: ShareMode; hasPassword?: boolean }) {
  const set = (key: keyof LinkForm) => (event: ChangeEvent<HTMLInputElement>) => onChange({ ...form, [key]: event.target.value })
  const dropId = useId()
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={t('shares.label')} value={form.label} onChange={set('label')} maxLength={200} />
      <Field label={t(hasPassword ? 'shares.newPassword' : 'shares.password')} type="password" autoComplete="new-password" value={form.password} onChange={set('password')} minLength={PASSWORD_MIN} maxLength={256} disabled={form.dropPassword} />
      <Field label={t('shares.expires')} type="datetime-local" value={form.expires} onChange={set('expires')} />
      {mode !== 'view' && (
        <>
          <Field label={t('shares.maxFileSize')} type="number" min={0.01} step="any" value={form.fileMb} onChange={set('fileMb')} />
          <Field label={t('shares.maxUpload')} type="number" min={0.01} step="any" value={form.totalMb} onChange={set('totalMb')} />
        </>
      )}
      {hasPassword && (
        <span className="flex items-center gap-2 sm:col-span-2">
          <Checkbox id={dropId} checked={form.dropPassword} onCheckedChange={(v) => onChange({ ...form, dropPassword: v === true, password: '' })} />
          <Label htmlFor={dropId} className="text-sm tracking-normal normal-case">
            {t('shares.dropPassword')}
          </Label>
        </span>
      )}
    </div>
  )
}

const limit = (used: number, max: number | null) => ({ used: formatBytes(used), max: max == null ? t('shares.unlimited') : formatBytes(max) })

export function LinkRow({ link, showTarget }: { link: ShareLink; showTarget?: boolean }) {
  const storages = useStorages().data ?? []
  const editable = canShare(useMe().data)
  const [editing, setEditing] = useState<LinkForm | null>(null)
  const mode = modeOf(link)
  const name = link.label ?? t('shares.untitled')
  const save = useAction(() => updateShare(link, editing!), { invalidate: CHANGED, success: t('common.saved'), onSuccess: () => setEditing(null) })
  const revoke = useAction(() => deleteShare(link), { invalidate: CHANGED, success: t('shares.revoked') })

  function submit(event: FormEvent) {
    event.preventDefault()
    save.mutate()
  }

  return (
    <li className="grid gap-2 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <Badge variant="secondary">{t(MODE_LABELS[mode])}</Badge>
        {editable && (
          <Button variant="ghost" size="icon-sm" aria-label={t('shares.edit')} aria-expanded={!!editing} onClick={() => setEditing(editing ? null : formOf(link))}>
            <PencilIcon />
          </Button>
        )}
        <Confirm title={t('shares.revokeQ', { name })} description={t('shares.revokeHint')} action={t('shares.revokeAction')} onConfirm={() => revoke.mutate()}>
          <Button variant="ghost" size="icon-sm" aria-label={t('shares.revoke')}>
            <Trash2Icon />
          </Button>
        </Confirm>
      </div>
      {showTarget && <p className="truncate text-xs text-muted-foreground">{humanPath(link.path, storages)}</p>}
      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
        <span>{link.expires_at ? t('shares.until', { date: formatDate(link.expires_at) }) : t('shares.noExpiry')}</span>
        <span>
          {link.has_password && <LockIcon className="mr-1 inline size-3 align-[-1px]" aria-hidden />}
          {t(link.has_password ? 'shares.withPassword' : 'shares.noPassword')}
        </span>
        {link.can_upload && <span>{t('shares.uploaded', limit(link.uploaded_bytes, link.max_upload_bytes))}</span>}
        {link.can_upload && link.max_file_size != null && <span>{t('shares.perFile', { size: formatBytes(link.max_file_size) })}</span>}
        <span>{t('shares.by', { login: link.creator_login })}</span>
      </p>
      {editing && (
        <form onSubmit={submit} className="grid gap-3 border-l-2 pl-3">
          <LinkFields form={editing} onChange={setEditing} mode={mode} hasPassword={link.has_password} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={save.isPending}>
              {t('common.save')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
    </li>
  )
}

export function OneTimeUrl({ token }: { token: string }) {
  const url = shareUrl(token)
  return (
    <div role="status" className="fx-dotted grid gap-2 border-l-4 pl-3">
      <p className="text-xs tracking-[0.08em] text-primary uppercase">{t('shares.created')}</p>
      <div className="flex gap-2">
        <Input readOnly value={url} aria-label={t('shares.copied')} onFocus={(e) => e.currentTarget.select()} />
        <Button type="button" onClick={() => copy(url, t('shares.copied'))}>
          <CopyIcon /> {t('common.copy')}
        </Button>
      </div>
      <p className="text-sm text-destructive">{t('shares.onceNote')}</p>
    </div>
  )
}

function CreateLink({ target, fileOnly, onCreated }: { target: ShareTarget; fileOnly: boolean; onCreated: (token: string) => void }) {
  const [mode, setMode] = useState<ShareMode>('view')
  const [form, setForm] = useState<LinkForm>(EMPTY_FORM)
  const create = useAction(() => createShare(target, mode, form), {
    invalidate: CHANGED,
    onSuccess: (created) => {
      setForm(EMPTY_FORM)
      onCreated(created.token)
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    create.mutate()
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <p className="fx-label">{t('shares.new')}</p>
      {fileOnly ? <p className="text-xs text-muted-foreground">{t('shares.fileViewOnly')}</p> : <Choice label={t('shares.mode')} value={mode} options={MODE_LABELS} onChange={setMode} />}
      <LinkFields form={form} onChange={setForm} mode={mode} />
      <Button type="submit" className="justify-self-start" disabled={create.isPending}>
        {t('shares.create')}
      </Button>
    </form>
  )
}

function People({ storageId, base, root }: { storageId: string; base: string; root: boolean }) {
  const key = ['storage-grants', storageId]
  const grants = useQuery({ queryKey: key, queryFn: () => api.get<StorageGrant[]>(`/storages/${storageId}/grants`) })
  const [login, setLogin] = useState('')
  const [folder, setFolder] = useState('')
  const [preset, setPreset] = useState<Preset>('view')
  const shown = grants.data?.filter((grant) => grant.path === base || grant.path.startsWith(`${base}/`))

  const invitations = useQuery({ queryKey: storageInvitationsKey(storageId), queryFn: () => storageInvitations(storageId) })
  const invited = invitations.data?.filter((invitation) => invitation.path === base || invitation.path.startsWith(`${base}/`))
  const put = useAction(
    () => api.put<Invitation>(`/storages/${storageId}/grants`, { login, path: [base, folder.replace(/^\/+|\/+$/g, '')].filter(Boolean).join('/'), recursive: true, ...PRESETS[preset] }),
    {
      invalidate: [key, ...ACCESS_CHANGED],
      success: t('invitations.sent'),
      onSuccess: () => {
        setLogin('')
        setFolder('')
      },
    },
  )
  const revoke = useAction((grant: StorageGrant) => api.del(`/storages/${storageId}/grants/${grant.id}`), { invalidate: [key, ...ACCESS_CHANGED], success: t('user.revoked') })
  const change = useAction(({ grant, preset }: { grant: StorageGrant; preset: Preset }) => api.patch<StorageGrant>(`/storages/${storageId}/grants/${grant.id}`, { recursive: true, ...PRESETS[preset] }), {
    invalidate: [key, ...ACCESS_CHANGED],
    success: t('common.saved'),
  })
  const withdraw = useAction((invitation: Invitation) => revokeInvitation(storageId, invitation.id), { invalidate: ACCESS_CHANGED, success: t('invitations.revoked') })
  const limited = inviteError(put.error)

  function submit(event: FormEvent) {
    event.preventDefault()
    put.mutate()
  }

  return (
    <div className="grid gap-3">
      <p className="fx-label">{t('shares.people')}</p>
      {grants.error && <p className="text-sm text-destructive">{errorMessage(grants.error)}</p>}
      {shown && <GrantList grants={shown} onRevoke={(grant) => revoke.mutate(grant)} onPreset={(grant, preset) => change.mutate({ grant, preset })} />}
      {!!invited?.length && (
        <ul aria-label={t('invitations.open')} className="grid divide-y">
          {invited.map((invitation) => (
            <li key={invitation.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{invitation.login}</span>
              <span className="text-xs text-muted-foreground">{invitation.folder || '/'}</span>
              <Badge variant="outline">{t('invitations.pending')}</Badge>
              <Button variant="ghost" size="icon-sm" aria-label={t('invitations.revoke', { login: invitation.login })} onClick={() => withdraw.mutate(invitation)}>
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="grid gap-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <Input value={login} onChange={(e) => setLogin(e.target.value)} placeholder={t('share.login')} aria-label={t('share.login')} autoComplete="off" required />
          <Input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder={t(root ? 'user.folderPlaceholder' : 'shares.subfolder')} aria-label={t(root ? 'user.folderPlaceholder' : 'shares.subfolder')} />
        </div>
        <Choice label={t('shares.preset')} value={preset} options={PRESET_LABELS} onChange={setPreset} />
        <Button type="submit" className="justify-self-start" disabled={put.isPending}>
          {t('invitations.invite')}
        </Button>
        {limited && (
          <p role="alert" className="text-sm text-destructive">
            {limited}
          </p>
        )}
      </form>
    </div>
  )
}

export function CloseAccess({ storageId, target, name }: { storageId: string; target: ShareTarget; name: string }) {
  const close = useAction(() => closeShares(target), {
    invalidate: [...CHANGED, ['storage-grants', storageId]],
    onSuccess: (result: ShareClosed) => toast.success(t('shares.closed', { links: result.links, grants: result.grants })),
  })
  return (
    <Confirm title={t('shares.closeQ', { name })} description={t('path' in target ? 'shares.closeHint' : 'shares.closeFileHint')} action={t('shares.close')} onConfirm={() => close.mutate()}>
      <Button variant="destructive" className="justify-self-start" disabled={close.isPending}>
        {t('shares.close')}
      </Button>
    </Confirm>
  )
}

export function ShareDialog({ storageId, target, name, root = false, open, onOpenChange }: { storageId: string; target: ShareTarget; name: string; root?: boolean; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [token, setToken] = useState<string | null>(null)
  const links = useQuery({ queryKey: sharesKey(storageId, target), queryFn: () => storageShares(storageId, target), enabled: open })
  const allowed = canShare(useMe().data)

  function change(next: boolean) {
    if (!next) setToken(null)
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="break-all pr-6">{t('shares.title', { name })}</DialogTitle>
        </DialogHeader>
        <section aria-label={t('shares.links')} className="grid gap-3">
          <p className="fx-label">{t('shares.links')}</p>
          {token && <OneTimeUrl token={token} />}
          {links.error && <p className="text-sm text-destructive">{errorMessage(links.error)}</p>}
          {links.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('shares.none')}</p>}
          {!!links.data?.length && (
            <ul className="grid divide-y">
              {links.data.map((link) => (
                <LinkRow key={link.id} link={link} />
              ))}
            </ul>
          )}
          {allowed ? <CreateLink target={target} fileOnly={!('path' in target)} onCreated={setToken} /> : <p className="text-xs text-muted-foreground">{t('shares.notAllowed')}</p>}
        </section>
        {'path' in target && (
          <section aria-label={t('shares.people')} className="border-t pt-4">
            <People storageId={storageId} base={target.path} root={root} />
          </section>
        )}
        <section className="grid border-t pt-4">
          <CloseAccess storageId={storageId} target={target} name={name} />
        </section>
      </DialogContent>
    </Dialog>
  )
}

export function MyLinks() {
  const links = useQuery({ queryKey: ['my-shares'], queryFn: myShares })
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('shares.mine')}</CardTitle>
      </CardHeader>
      <CardContent>
        {links.error && <p className="text-sm text-destructive">{errorMessage(links.error)}</p>}
        {links.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('shares.none')}</p>}
        {!!links.data?.length && (
          <ul className="grid divide-y">
            {links.data.map((link) => (
              <LinkRow key={link.id} link={link} showTarget />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
