import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { isFinished, useBatch, useTasks } from '@/hooks/use-tasks'
import { ApiError, errorText } from '@/lib/api'
import { markRead } from '@/lib/reads'
import { useStorages } from '@/hooks/use-storages'
import { TASK_EVENT } from '@/lib/features'
import { taskTitle } from '@/lib/names'
import { forgetTask, forgetTasks, isPending, refreshFolders, reportTask, taskFolders, useTrackedTasks } from '@/lib/tasks'
import { getPausedSessions, syncPausedSessions, useSending } from '@/lib/upload'
import { openUploads } from '@/lib/commands'
import { t } from '@/lib/i18n'
import { isTorrent } from '@/lib/torrents'
import type { Task } from '@/lib/types'

let pausedShown = false

function refresh(queryClient: QueryClient, tasks: Task[]) {
  refreshFolders(taskFolders(tasks), (folders) => {
    for (const folder of folders) {
      const filters = { queryKey: ['folder', folder] }
      const reload = () => queryClient.invalidateQueries(filters, { cancelRefetch: false })
      const running = queryClient.isFetching({ ...filters, type: 'active' }) > 0
      const settled = reload()
      if (running) settled.then(reload)
    }
    for (const key of ['storages', 'account', 'activity', 'search', 'mimes']) queryClient.invalidateQueries({ queryKey: [key] })
  })
}

function TorrentBatch({ task }: { task: Task }) {
  const queryClient = useQueryClient()
  const storages = useStorages().data
  const batch = useBatch(task.id).data
  const seen = useRef(new Set<string>())
  useEffect(() => {
    if (!batch) return
    const fresh = batch.items.filter((child) => isFinished(child) && !seen.current.has(child.id))
    fresh.forEach((child) => seen.current.add(child.id))
    if (fresh.length) {
      queryClient.invalidateQueries({ queryKey: ['task-counts'] })
      refresh(queryClient, fresh)
    }
    if (batch.items.every((child) => child.status === 'done')) {
      forgetTask(task.id)
      toast.success(t('watcher.torrentDone', { name: taskTitle(task, storages ?? []).name }), { id: `torrent-${task.id}` })
    }
  }, [batch, task, queryClient, storages])
  return null
}

export function TaskWatcher() {
  const ids = useTrackedTasks()
  const results = useTasks(ids)
  const queryClient = useQueryClient()
  const uploading = useSending().some((item) => !item.cancelled)
  const storages = useStorages()

  useEffect(() => {
    syncPausedSessions().then(() => {
      const paused = getPausedSessions()
      if (pausedShown || !paused.length) return
      pausedShown = true
      toast.info(t('uploads.pausedFound', { n: paused.length }), {
        id: 'paused-uploads',
        duration: 15000,
        action: { label: t('uploads.show'), onClick: openUploads },
      })
    })
  }, [])

  useEffect(() => {
    if (!uploading) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [uploading])

  useEffect(() => {
    const gone = ids.filter((_, i) => results[i].error instanceof ApiError && results[i].error.status === 404)
    if (gone.length) forgetTasks(gone)
    const finished: Task[] = []
    for (const { data: task } of results) {
      if (!task || !isFinished(task) || !isPending(task.id)) continue
      reportTask(task.id, task.status === 'done' && !task.archive && !isTorrent(task))
      finished.push(task)
      window.dispatchEvent(new CustomEvent(TASK_EVENT, { detail: task.status }))
      const name = taskTitle(task, storages.data ?? []).name
      if (task.status === 'done' && task.archive) {
        const { id } = task
        toast.success(t('watcher.archiveReady', { name }), {
          duration: 30000,
          action: {
            label: t('common.download'),
            onClick: () => {
              markRead()
              location.assign(`/api/tasks/${id}/archive`)
            },
          },
        })
      } else if (task.status === 'done' && isTorrent(task)) toast.success(t('watcher.torrentDownloaded', { name }))
      else if (task.status === 'done') toast.success(t('watcher.done', { name }))
      if (task.status === 'failed') toast.error(t('watcher.failed', { name, error: errorText(task.error) }))
    }
    if (!finished.length) return
    queryClient.invalidateQueries({ queryKey: ['task-counts'] })
    refresh(queryClient, finished.filter((task) => !isTorrent(task)))
  }, [ids, results, queryClient, storages.data])

  return results.map(({ data: task }) => task && isTorrent(task) && task.status === 'done' && <TorrentBatch key={task.id} task={task} />)
}
