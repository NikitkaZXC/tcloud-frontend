import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CopyIcon, EyeIcon, EyeOffIcon, NetworkIcon, RefreshCwIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { errorMessage, showError } from '@/lib/api'
import { copy } from '@/lib/clipboard'
import { type Key, t } from '@/lib/i18n'
import { storageName } from '@/lib/names'
import type { Drive, Storage } from '@/lib/types'
import { DRIVES_KEY, drivePassword, driveUrl, listDrives, newDrivePassword } from '@/lib/webdav'

function Field({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="grid gap-1">
      <span className="text-xs tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 basis-48 text-sm [overflow-wrap:anywhere]">{value}</code>
        <div className="flex flex-wrap gap-1">
          {children}
          <Button type="button" variant="outline" size="sm" onClick={() => copy(value, label)} disabled={!value}>
            <CopyIcon /> {t('common.copy')}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function DriveInfo({ drive }: { drive: Drive }) {
  const queryClient = useQueryClient()
  const [password, setPassword] = useState<string | null>(null)
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const url = driveUrl(drive)

  async function load(fetchPassword: (id: string) => Promise<{ password: string }>) {
    setBusy(true)
    try {
      const next = (await fetchPassword(drive.storage_id)).password
      setPassword(next)
      if (!drive.has_password) queryClient.invalidateQueries({ queryKey: DRIVES_KEY })
      return next
    } catch (error) {
      showError(error)
      return null
    } finally {
      setBusy(false)
    }
  }

  async function reveal() {
    if (shown) return setShown(false)
    if (password ?? (await load(drivePassword))) setShown(true)
  }

  async function copyPassword() {
    const value = password ?? (await load(drivePassword))
    if (value) copy(value, t('drives.password'))
  }

  async function regenerate() {
    if (await load(newDrivePassword)) toast.success(t('drives.changed'))
  }

  return (
    <div className="grid gap-3">
      <Field label={t('drives.url')} value={url} />
      <Field label={t('drives.login')} value={drive.login} />
      <div className="grid gap-1">
        <span className="text-xs tracking-[0.08em] text-muted-foreground uppercase">{t('drives.password')}</span>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 basis-48 text-sm [overflow-wrap:anywhere]" aria-live="polite">
            {shown && password ? password : '••••••••••••'}
          </code>
          <div className="flex flex-wrap gap-1">
            <Button type="button" variant="outline" size="sm" onClick={reveal} disabled={busy} aria-pressed={shown}>
              {shown ? <EyeOffIcon /> : <EyeIcon />} {t(shown ? 'drives.hide' : 'drives.show')}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={copyPassword} disabled={busy}>
              <CopyIcon /> {t('common.copy')}
            </Button>
            <Confirm title={t('drives.changeQ')} description={t('drives.changeHint')} action={t('drives.change')} onConfirm={regenerate}>
              <Button type="button" variant="outline" size="sm" disabled={busy}>
                <RefreshCwIcon /> {t('drives.change')}
              </Button>
            </Confirm>
          </div>
        </div>
        {!drive.has_password && !password && <span className="text-xs text-muted-foreground">{t('drives.noPassword')}</span>}
      </div>
    </div>
  )
}

const HOWTO: [Key, Key[]][] = [
  ['drives.mac', ['drives.mac1', 'drives.mac2', 'drives.mac3']],
  ['drives.windows', ['drives.win1', 'drives.win2', 'drives.win3']],
  ['drives.linux', ['drives.linux1', 'drives.linux2']],
  ['drives.tips', ['drives.tip1', 'drives.tip2', 'drives.tip3']],
]

export function DriveHowTo() {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {HOWTO.map(([title, steps]) => (
        <div key={title} className="fx-dotted grid content-start gap-2 border-l-4 pl-3">
          <h3 className="text-xs tracking-[0.08em] text-primary uppercase">{t(title)}</h3>
          <ol className="grid list-decimal gap-1 pl-5 text-sm text-muted-foreground">
            {steps.map((step) => (
              <li key={step}>{t(step)}</li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  )
}

export function StorageDrive({ storage }: { storage: Storage }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="ghost" size="icon-sm" aria-label={t('drives.open')} title={t('drives.open')} onClick={() => setOpen(true)}>
        <NetworkIcon />
      </Button>
      {open && <DriveDialog storage={storage} onClose={() => setOpen(false)} />}
    </>
  )
}

function DriveDialog({ storage, onClose }: { storage: Storage; onClose: () => void }) {
  const drives = useQuery({ queryKey: DRIVES_KEY, queryFn: listDrives })
  const drive = drives.data?.find((item) => item.storage_id === storage.id)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('drives.titleOf', { name: storageName(storage) })}</DialogTitle>
          <DialogDescription>{t('drives.lead')}</DialogDescription>
        </DialogHeader>
        {drives.isPending && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
        {drives.error && <p className="text-sm text-destructive">{errorMessage(drives.error)}</p>}
        {drives.data && (drive ? <DriveInfo drive={drive} /> : <p className="text-sm text-muted-foreground">{t('drives.none')}</p>)}
        <Link to="/drives" onClick={onClose} className="fx-more justify-self-start">
          {t('drives.howto')}
        </Link>
      </DialogContent>
    </Dialog>
  )
}
