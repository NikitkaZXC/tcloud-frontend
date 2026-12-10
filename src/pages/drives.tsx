import { useQuery } from '@tanstack/react-query'
import { DriveHowTo, DriveInfo } from '@/components/drives'
import { PageTitle, Section } from '@/components/fx'
import { useAccount } from '@/hooks/use-storages'
import { errorMessage } from '@/lib/api'
import { t } from '@/lib/i18n'
import { DRIVES_KEY, listDrives } from '@/lib/webdav'

export function DrivesPage() {
  const account = useAccount()
  const enabled = account.data?.webdav_enabled !== false
  const drives = useQuery({ queryKey: DRIVES_KEY, queryFn: listDrives, enabled: enabled && !account.isPending })
  if (!enabled) {
    return (
      <div className="grid gap-3">
        <PageTitle text={t('nav.drives')} eyebrow={t('drives.eyebrow')} />
        <p className="text-muted-foreground">{t('drives.disabled')}</p>
      </div>
    )
  }
  return (
    <div className="grid">
      <div className="grid gap-3 pb-6">
        <PageTitle text={t('nav.drives')} eyebrow={t('drives.eyebrow')} />
        <p className="max-w-2xl text-sm text-muted-foreground">{t('drives.lead')}</p>
      </div>
      <Section label={t('drives.list')}>
        <div className="grid min-w-0 flex-1 gap-3">
          {drives.isPending && <p className="text-muted-foreground">{t('common.loading')}</p>}
          {drives.error && <p className="text-destructive">{errorMessage(drives.error)}</p>}
          {drives.data?.length === 0 && <p className="text-muted-foreground">{t('drives.empty')}</p>}
          {drives.data?.map((drive) => (
            <section key={drive.storage_id} aria-label={drive.title} className="fx-panel grid gap-3 p-4">
              <h2 className="truncate text-sm tracking-[0.04em] uppercase">{drive.title}</h2>
              <DriveInfo drive={drive} />
            </section>
          ))}
        </div>
      </Section>
      <Section label={t('drives.howto')}>
        <div className="min-w-0 flex-1">
          <DriveHowTo />
        </div>
      </Section>
    </div>
  )
}
