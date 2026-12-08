import { Trash2Icon } from 'lucide-react'
import { Link } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useStorages } from '@/hooks/use-storages'
import { storageName } from '@/lib/names'
import type { Grant } from '@/lib/types'
import { t } from '@/lib/i18n'
import { type Preset, PRESET_LABELS, presetOf } from '@/lib/shares'

export type GrantFlagValues = Pick<Grant, 'recursive' | 'can_read' | 'can_upload' | 'can_delete'>

const FLAGS = [
  ['recursive', 'grants.recursive'],
  ['can_read', 'grants.read'],
  ['can_upload', 'grants.upload'],
  ['can_delete', 'grants.delete'],
] as const

export function GrantFlags({ flags, onChange }: { flags: GrantFlagValues; onChange: (flags: GrantFlagValues) => void }) {
  return (
    <div className="flex flex-wrap gap-4">
      {FLAGS.map(([flag, label]) => (
        <label key={flag} className="flex items-center gap-2 text-sm">
          <Checkbox checked={flags[flag]} onCheckedChange={(v) => onChange({ ...flags, [flag]: v === true })} />
          {t(label)}
        </label>
      ))}
    </div>
  )
}

export function GrantList<G extends Grant & { login?: string }>({ grants, onRevoke, onPreset }: { grants: G[]; onRevoke?: (grant: G) => void; onPreset?: (grant: G, preset: Preset) => void }) {
  const storages = useStorages()
  const nameOf = (id: string) => storageName(storages.data?.find((s) => s.id === id))

  if (grants.length === 0) return <p className="text-sm text-muted-foreground">{t('grants.none')}</p>
  return (
    <ul className="grid divide-y">
      {grants.map((grant) => (
        <li key={grant.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
          {grant.login && <span className="truncate">{grant.login}</span>}
          <Link to={`/files?path=${encodeURIComponent(grant.path)}`} className="min-w-0 flex-1 truncate hover:underline">
            {[nameOf(grant.storage_id), ...grant.folder.split('/').filter(Boolean)].join(' › ')}
          </Link>
          {onPreset ? (
            <div role="group" aria-label={t('shares.preset')} className="flex">
              {(Object.keys(PRESET_LABELS) as Preset[]).map((preset) => {
                const current = grant.recursive && presetOf(grant) === preset
                return (
                  <Button key={preset} type="button" size="sm" variant={current ? 'default' : 'outline'} aria-pressed={current} onClick={() => !current && onPreset(grant, preset)}>
                    {t(PRESET_LABELS[preset])}
                  </Button>
                )
              })}
            </div>
          ) : (
            <GrantBadges grant={grant} />
          )}
          {onRevoke && (
            <Button variant="ghost" size="icon-sm" aria-label={t('grants.revoke')} onClick={() => onRevoke(grant)}>
              <Trash2Icon />
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}

function GrantBadges({ grant }: { grant: Grant }) {
  const preset = grant.recursive ? presetOf(grant) : null
  if (preset) return <Badge variant="secondary">{t(PRESET_LABELS[preset])}</Badge>
  return (
    <div className="flex gap-1">
      {grant.recursive && <Badge variant="outline">{t('grants.recursive')}</Badge>}
      {grant.can_read && <Badge variant="secondary">{t('grants.read')}</Badge>}
      {grant.can_upload && <Badge variant="secondary">{t('grants.upload')}</Badge>}
      {grant.can_delete && <Badge variant="secondary">{t('grants.delete')}</Badge>}
    </div>
  )
}
