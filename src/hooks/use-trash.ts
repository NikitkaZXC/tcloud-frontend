import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useMe } from '@/hooks/use-me'
import { t } from '@/lib/i18n'
import { useSettings } from '@/lib/settings'
import { RESTORED, restoreMany, trashPolicy, undoText } from '@/lib/trash'
import type { Storage } from '@/lib/types'

export function useDeleteNote(storage: Storage | undefined): string {
  const { data: me } = useMe()
  const policy = trashPolicy(me, storage, useSettings().trash)
  if (!policy) return t('trash.noteMaybe')
  return policy.enabled ? t('trash.noteOn', { n: policy.retention_days }) : t('trash.noteOff')
}

export function useAnnounceDeleted() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const undo = (ids: string[]) =>
    restoreMany(ids).then((summary) => {
      RESTORED.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }))
      if (!summary.unrestored) toast.success(undoText(summary))
      else toast.error(undoText(summary), { action: { label: t('trash.open'), onClick: () => navigate('/trash') } })
    })
  return (ids: (string | null)[], single: boolean, failed = '') => {
    if (!ids.length) {
      if (failed) toast.error(failed)
      return
    }
    const moved = ids.filter((id): id is string => !!id)
    const done = moved.length ? (single ? t('trash.moved') : t('trash.movedItems', { n: moved.length })) : single ? t('trash.forever') : t('trash.foreverItems', { n: ids.length })
    const options = moved.length ? [{ action: { label: t('trash.undo'), onClick: () => void undo(moved) } }] : []
    if (failed) toast.error(`${done}. ${failed}`, ...options)
    else toast.success(done, ...options)
  }
}
