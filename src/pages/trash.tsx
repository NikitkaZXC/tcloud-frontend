import { useInfiniteQuery } from '@tanstack/react-query'
import { FileIcon, FolderIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { LoadMore } from '@/components/folder-view'
import { PageTitle, StatusChip } from '@/components/fx'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAction } from '@/hooks/use-action'
import { useMe } from '@/hooks/use-me'
import { useStorages } from '@/hooks/use-storages'
import { errorMessage } from '@/lib/api'
import { filesCount, formatBytes, formatDate } from '@/lib/format'
import { t } from '@/lib/i18n'
import { storageName } from '@/lib/names'
import {
  canEmptyAll,
  daysLeft,
  emptyTrash,
  fetchTrash,
  nextOffset,
  ownsStorage,
  purgeEntry,
  RESTORED,
  restoredText,
  restoreOrClash,
  type Clash,
  TRASH_KEY,
  TRASH_PURGING_POLL_MS,
  trashListKey,
  trashName,
  trashWhere,
} from '@/lib/trash'
import type { TrashItem, TrashPurge } from '@/lib/types'

const ALL = 'all'


export function TrashPage() {
  const { data: me } = useMe()
  const storages = useStorages()
  const [filter, setFilter] = useState(ALL)
  const [clash, setClash] = useState<Clash | null>(null)
  const storageId = filter === ALL ? '' : filter
  const list = useInfiniteQuery({
    queryKey: trashListKey(storageId),
    queryFn: ({ pageParam }) => fetchTrash(storageId, pageParam),
    initialPageParam: 0,
    getNextPageParam: nextOffset,
    refetchInterval: (query) => (query.state.data?.pages[0]?.purging ? TRASH_PURGING_POLL_MS : false),
  })
  const first = list.data?.pages[0]
  const items = list.data?.pages.flatMap((page) => page.items) ?? []
  const all = storages.data ?? []
  const selected = all.find((storage) => storage.id === storageId)
  const canEmpty = storageId ? ownsStorage(me, selected) : canEmptyAll(me, all)
  const purged = (result: TrashPurge) => toast.success(t('trash.purgeQueued', { n: result.files }))

  const restore = useAction(({ item, onConflict }: { item: TrashItem; onConflict?: 'replace' | 'keep_both' }) => restoreOrClash(item, onConflict), {
    invalidate: RESTORED,
    onSuccess: (result) => {
      if ('item' in result) return setClash(result)
      setClash(null)
      toast.success(restoredText(result))
    },
  })
  const purge = useAction((item: TrashItem) => purgeEntry(item.id), { invalidate: [TRASH_KEY], onSuccess: purged })
  const empty = useAction(() => emptyTrash(storageId), { invalidate: [TRASH_KEY], onSuccess: purged })

  return (
    <div className="grid gap-4">
      <PageTitle text={t('nav.trash')} eyebrow={t('trash.hint')} />
      <div className="flex flex-wrap items-center gap-2">
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="w-full sm:w-64" aria-label={t('trash.filter')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('trash.allStorages')}</SelectItem>
            {all.map((storage) => (
              <SelectItem key={storage.id} value={storage.id}>
                {storageName(storage)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {first && <span className="fx-label text-muted-foreground tabular-nums">{t('trash.total', { n: first.total })}</span>}
        {!!first?.purging && <StatusChip status="wait" label={t('trash.purging', { n: first.purging })} />}
        {canEmpty && !!first?.total && (
          <Confirm
            title={t(storageId ? 'trash.emptyQ' : 'trash.emptyAllQ', { name: storageName(selected) })}
            description={t('trash.foreverHint')}
            action={t(storageId ? 'trash.empty' : 'trash.emptyAll')}
            onConfirm={() => empty.mutate()}
          >
            <Button variant="destructive" size="sm" className="ml-auto" disabled={empty.isPending}>
              <Trash2Icon /> {t(storageId ? 'trash.empty' : 'trash.emptyAll')}
            </Button>
          </Confirm>
        )}
      </div>
      {list.isPending && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {list.error && <p className="text-destructive">{errorMessage(list.error)}</p>}
      {first && !items.length && <p className="text-sm text-muted-foreground">{t('trash.none')}</p>}
      {!!items.length && (
        <div className="fx-panel">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('trash.name')}</TableHead>
                <TableHead>{t('trash.where')}</TableHead>
                <TableHead>{t('trash.deletedBy')}</TableHead>
                <TableHead>{t('trash.deletedAt')}</TableHead>
                <TableHead>{t('trash.purgeIn')}</TableHead>
                <TableHead>{t('trash.size')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const KindIcon = item.kind === 'folder' ? FolderIcon : FileIcon
                const lost = item.kind === 'file' && item.lost
                const manages = ownsStorage(me, all.find((storage) => storage.id === item.storage_id))
                return (
                  <TableRow key={item.id}>
                    <TableCell className="max-w-64">
                      <span className="flex min-w-0 items-center gap-2">
                        <KindIcon className="size-4 shrink-0 text-muted-foreground" aria-label={t(item.kind === 'folder' ? 'trash.folder' : 'trash.file')} />
                        <span className="truncate" title={trashName(item)}>
                          {trashName(item)}
                        </span>
                      </span>
                      {lost && <StatusChip status="fail" label={t('trash.lost')} />}
                      {item.kind === 'folder' && item.lost_files > 0 && <StatusChip status="wait" label={t('trash.partial', { n: item.lost_files })} />}
                    </TableCell>
                    <TableCell className="max-w-64 truncate text-xs text-muted-foreground" title={trashWhere(item)}>
                      {trashWhere(item)}
                    </TableCell>
                    <TableCell className="text-xs">{item.deleted_by ?? '—'}</TableCell>
                    <TableCell className="text-xs tabular-nums">{formatDate(item.deleted_at)}</TableCell>
                    <TableCell className="text-xs tabular-nums" title={formatDate(item.purge_at)}>
                      {t('trash.purgeDays', { n: daysLeft(item.purge_at) })}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      {formatBytes(item.size)}
                      {item.kind === 'folder' && <span className="block text-muted-foreground">{filesCount(item.files)}</span>}
                    </TableCell>
                    <TableCell>
                      <span className="flex justify-end gap-1">
                        <Button size="sm" variant="outline" disabled={lost || restore.isPending} onClick={() => restore.mutate({ item })}>
                          <RotateCcwIcon /> {t('trash.restore')}
                        </Button>
                        {manages && (
                          <Confirm title={t('trash.purgeQ', { name: trashName(item) })} description={t('trash.foreverHint')} action={t('trash.purge')} onConfirm={() => purge.mutate(item)}>
                            <Button size="icon-sm" variant="ghost" aria-label={t('trash.purgeName', { name: trashName(item) })} title={t('trash.purge')}>
                              <Trash2Icon />
                            </Button>
                          </Confirm>
                        )}
                      </span>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {list.hasNextPage && <LoadMore loading={list.isFetchingNextPage} failed={list.isFetchNextPageError} onMore={() => list.fetchNextPage()} left={(first?.total ?? 0) - items.length} />}
      {clash && (
        <Dialog open onOpenChange={(open) => !open && setClash(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{t('uploads.conflictTitle')}</DialogTitle>
              <DialogDescription>
                {clash.item.kind === 'folder' ? t('trash.conflictFolder', { name: trashName(clash.item), n: clash.conflicts }) : t('trash.conflictFile', { name: clash.item.name })}
              </DialogDescription>
            </DialogHeader>
            {clash.suggested && <p className="text-xs text-muted-foreground">{t('trash.conflictKeepBothHint', { name: clash.suggested })}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setClash(null)}>
                {t('common.cancel')}
              </Button>
              <Button variant="outline" disabled={restore.isPending} onClick={() => restore.mutate({ item: clash.item, onConflict: 'keep_both' })}>
                {t('uploads.conflictKeepBoth')}
              </Button>
              <Button variant="destructive" disabled={restore.isPending} onClick={() => restore.mutate({ item: clash.item, onConflict: 'replace' })}>
                {t('uploads.conflictReplace')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
