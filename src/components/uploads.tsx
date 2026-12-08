import { useQueryClient } from '@tanstack/react-query'
import { UploadIcon, XIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Confirm } from '@/components/confirm'
import { StatusLight } from '@/components/fx'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { useTasks } from '@/hooks/use-tasks'
import { useStorages } from '@/hooks/use-storages'
import { OPEN_UPLOADS, openUploads } from '@/lib/commands'
import { formatBytes, formatDuration, parentPath } from '@/lib/format'
import { fileName, humanPath } from '@/lib/names'
import { ApiError, api, errorText, showError } from '@/lib/api'
import { forgetTask, stageLabel, statusLabel, useTrackedTasks } from '@/lib/tasks'
import type { Task } from '@/lib/types'
import { cancelSending, discardSession, resumeUpload, sameFile, sendTracked, startSending, type StoredSession, usePausedSessions, useSending } from '@/lib/upload'
import { canCancel, isMeasured, phaseLabel, stepFraction, stepLabel, stepText, taskPhases, taskTrail, trail } from '@/lib/steps'
import { t } from '@/lib/i18n'

type Trail = ReturnType<typeof trail>

function StepTrail({ steps }: { steps: Trail }) {
  return (
    <ol className="fx-trail" aria-label={t('uploads.trail')}>
      {steps.map(({ phase, mark }) => (
        <li key={phase} data-mark={mark} aria-current={mark === 'active' ? 'step' : undefined}>
          {phaseLabel(phase)}
        </li>
      ))}
    </ol>
  )
}

function Row({
  name,
  where,
  label,
  fraction,
  meta,
  steps,
  error,
  muted,
  onCancel,
  cancelDisabled,
  onForget,
  actions,
}: {
  name: string
  where: string
  label: string
  fraction?: number | null
  meta?: string
  steps: Trail
  error?: string
  muted?: boolean
  onCancel?: () => void
  cancelDisabled?: boolean
  onForget?: () => void
  actions?: ReactNode
}) {
  return (
    <li className="grid gap-1" data-muted={muted || undefined}>
      <div className="flex items-center gap-x-2 text-sm max-sm:flex-wrap">
        <span className="grid min-w-0 flex-1">
          <span className="truncate" title={name}>{name}</span>
          <span className="truncate text-xs text-muted-foreground" title={where}>{where}</span>
        </span>
        <span className={cn('min-w-0 truncate max-sm:order-last max-sm:basis-full sm:shrink-0', error ? 'text-destructive' : 'text-muted-foreground')}>
          {label}
          {fraction != null && ` · ${(fraction * 100).toFixed(0)}%`}
        </span>
        {actions}
        {onCancel && (
          <Button size="icon-sm" variant="ghost" onClick={onCancel} disabled={cancelDisabled} aria-label={`${t('uploads.cancel')}: ${name}`} title={t('uploads.cancel')}>
            <XIcon />
          </Button>
        )}
        {onForget && (
          <Button size="icon-sm" variant="ghost" onClick={onForget} aria-label={t('tasks.forget')}>
            <XIcon />
          </Button>
        )}
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : fraction !== undefined && <Progress value={fraction == null ? null : fraction * 100} />}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <StepTrail steps={steps} />
        {meta && <span className="text-xs text-muted-foreground tabular-nums">{meta}</span>}
      </div>
    </li>
  )
}

function PickFile({ onPick }: { onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onPick(file)
        }}
      />
      <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
        <UploadIcon /> {t('uploads.pickFile')}
      </Button>
    </>
  )
}

function speedText(speed: number | null, eta: number | null): string | undefined {
  if (speed == null) return undefined
  return [t('tasks.speed', { speed: formatBytes(speed) }), eta != null && t('tasks.eta', { time: formatDuration(Math.ceil(eta)) })].filter(Boolean).join(' · ')
}

function taskLabel(task: Task): string {
  if (task.status === 'cancelled') return t('uploads.cancelled')
  if (task.cancel_requested) return t('uploads.cancelling')
  if (task.step) return task.status === 'queued' && task.queue_position != null ? `${stepLabel(task.step)} · ${task.queue_position}` : stepText(task)
  if (task.status === 'queued') return task.queue_position != null ? t('uploads.queuedAt', { n: task.queue_position }) : statusLabel('queued')
  if (task.status === 'running') return stageLabel(task.stage)
  return statusLabel(task.status)
}

const ACTIVE = ['queued', 'running', 'failed', 'cancelled']

function useUploads() {
  const sending = useSending()
  const paused = usePausedSessions()
  const tasks = useTasks(useTrackedTasks())
    .map((result) => result.data)
    .filter((task): task is Task => !!task && !task.archive && ACTIVE.includes(task.status))
  return { sending, paused, tasks }
}

export function UploadsButton({ collapsed, onOpen }: { collapsed?: boolean; onOpen?: () => void }) {
  const { sending, paused, tasks } = useUploads()
  const total = sending.length + paused.length + tasks.length
  if (!total) return null
  const attention = paused.length + tasks.filter((task) => task.status === 'failed').length
  const label = [t('uploads.title'), attention && t('uploads.attention', { n: attention })].filter(Boolean).join(' · ')
  return (
    <Button
      variant="outline"
      size={collapsed ? 'icon' : 'default'}
      className={cn(collapsed ? 'self-center' : 'h-10 justify-between px-3', attention ? 'text-destructive' : 'text-muted-foreground')}
      aria-label={`${label}: ${total}`}
      title={label}
      data-attention={attention || undefined}
      onClick={() => {
        onOpen?.()
        openUploads()
      }}
    >
      <span className="flex items-center gap-2">
        <StatusLight ok={attention ? false : 'wait'} />
        {!collapsed && <span className="fx-label">{t('uploads.title')}</span>}
      </span>
      {!collapsed && <span className="tabular-nums">{total}</span>}
    </Button>
  )
}

export function UploadsDialog() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener(OPEN_UPLOADS, show)
    return () => window.removeEventListener(OPEN_UPLOADS, show)
  }, [])
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('uploads.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('uploads.title')}</DialogDescription>
        </DialogHeader>
        <UploadsList />
      </DialogContent>
    </Dialog>
  )
}

function UploadsList() {
  const queryClient = useQueryClient()
  const storages = useStorages().data ?? []
  const [inFlight, setInFlight] = useState<string[]>([])
  const { sending, paused, tasks } = useUploads()
  const where = (path: string) => humanPath(parentPath(path), storages)

  if (sending.length + tasks.length + paused.length === 0) return <p className="text-muted-foreground">{t('uploads.empty')}</p>

  async function cancelTask(id: string) {
    setInFlight((list) => [...list, id])
    try {
      queryClient.setQueryData(['task', id], await api.post<Task>(`/tasks/${id}/cancel`))
      queryClient.invalidateQueries({ queryKey: ['task', id] })
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'task_finished')) showError(e)
    } finally {
      setInFlight((list) => list.filter((x) => x !== id))
    }
  }

  function resume(entry: StoredSession, file: File) {
    if (!sameFile(entry, file)) {
      toast.error(t('uploads.wrongFile', { name: entry.name, size: formatBytes(entry.size) }))
      return
    }
    const id = startSending(entry.path, entry.size, entry.encrypt)
    sendTracked(queryClient, id, entry.name, entry.encrypt, (onProgress, signal) => resumeUpload(entry, file, onProgress, signal))
  }

  const openSending = sending.filter((item) => !item.cancelled)
  const openTasks = tasks.filter((task) => canCancel(task, inFlight.includes(task.id)))
  const open = openSending.length + openTasks.length

  function cancelAll() {
    openSending.forEach((item) => cancelSending(item.id))
    openTasks.forEach((task) => cancelTask(task.id))
  }

  return (
    <div className="grid gap-3" data-uploads>
    {open > 1 && (
      <div className="flex justify-end">
        <Confirm
          title={t('uploads.cancelAllQ', { n: open })}
          description={t('uploads.cancelAllHint')}
          action={t('uploads.cancelAll')}
          onConfirm={cancelAll}
        >
          <Button size="sm" variant="outline">
            <XIcon /> {t('uploads.cancelAll')}
          </Button>
        </Confirm>
      </div>
    )}
    <div className="flex flex-wrap items-center gap-6">
    <ul className="grid min-w-0 flex-1 basis-72 gap-4">
      {sending.map((item) => (
        <Row
          key={item.id}
          name={fileName(item.path)}
          where={where(item.path)}
          label={item.cancelled ? t('uploads.cancelled') : item.conflict ? t('uploads.conflict') : item.loaded ? t('step.uploading') : t('uploads.waiting')}
          fraction={item.cancelled || item.conflict ? undefined : item.loaded ? item.loaded / Math.max(item.total, 1) : null}
          meta={item.cancelled || !item.loaded ? undefined : [`${formatBytes(item.loaded)} / ${formatBytes(item.total)}`, speedText(item.rate, item.rate ? (item.total - item.loaded) / item.rate : null)].filter(Boolean).join(' · ')}
          steps={trail(taskPhases({ step: null, archive: null, source: 'device' }, { encrypt: !!item.encrypt }), 'upload', item.cancelled ? 'cancelled' : 'running')}
          muted={item.cancelled}
          onCancel={item.cancelled ? undefined : () => cancelSending(item.id)}
        />
      ))}
      {paused.map((entry) => (
        <Row
          key={entry.session_id}
          name={fileName(entry.path)}
          where={where(entry.path)}
          label={t('uploads.paused')}
          meta={formatBytes(entry.size)}
          steps={trail(taskPhases({ step: null, archive: null, source: 'device' }, { encrypt: entry.encrypt }), 'upload', 'cancelled')}
          muted
          actions={<PickFile onPick={(file) => resume(entry, file)} />}
          onCancel={() => discardSession(entry.session_id)}
        />
      ))}
      {tasks.map((task) => {
        const finished = task.status === 'failed' || task.status === 'cancelled'
        const onServer = !finished && !task.cancel_requested && t('uploads.onServer')
        return (
          <Row
            key={task.id}
            name={fileName(task.path)}
          where={where(task.path)}
            label={taskLabel(task)}
            fraction={finished ? undefined : stepFraction(task)}
            meta={[onServer, isMeasured(task) && speedText(task.speed, task.eta)].filter(Boolean).join(' · ') || undefined}
            steps={taskTrail(task)}
            error={task.status === 'failed' ? (task.error ? errorText(task.error) : statusLabel('failed')) : undefined}
            muted={task.status === 'cancelled'}
            onCancel={finished ? undefined : () => cancelTask(task.id)}
            cancelDisabled={!canCancel(task, inFlight.includes(task.id))}
            onForget={finished ? () => forgetTask(task.id) : undefined}
          />
        )
      })}
    </ul>
    </div>
    </div>
  )
}
