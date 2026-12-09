import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DownloadIcon, MagnetIcon, UploadIcon, XIcon } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { OptionsFields } from '@/components/upload-dialog'
import { useOptions } from '@/hooks/use-options'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { isFinished } from '@/hooks/use-tasks'
import { useStorages } from '@/hooks/use-storages'
import { api, errorMessage, errorText, showError } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { DICTIONARIES, type Key, t } from '@/lib/i18n'
import { fileName, humanPath } from '@/lib/names'
import { hintTask, stepLabel } from '@/lib/steps'
import { statusLabel, trackTask } from '@/lib/tasks'
import { allIndices, deadline, filterFiles, isChoosing, MAX_ROWS, rememberTarget, SEARCH_FROM, selectedSize, setAll, storable, timeLeft, toggle } from '@/lib/torrents'
import type { Task, Torrent, TorrentFile, TorrentStartResponse } from '@/lib/types'

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

export function Countdown({ task, at }: { task: Task; at: number }) {
  const until = deadline(task, at)
  const now = useNow(until != null)
  return until == null ? null : <>{t('torrent.timeLeft', { time: timeLeft(until, now) })}</>
}

const skipText = (reason: string | null) => {
  const key = `torrent.skipped.${reason ?? 'invalid_path'}`
  return key in DICTIONARIES.ru ? t(key as Key) : (reason ?? '')
}

export function TorrentFiles({ files, selected, onChange }: { files: TorrentFile[]; selected: Set<number>; onChange: (next: Set<number>) => void }) {
  const [query, setQuery] = useState('')
  const shown = filterFiles(files, query)
  return (
    <div className="grid gap-2">
      {files.length > SEARCH_FROM && <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('torrent.search')} aria-label={t('torrent.search')} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground tabular-nums">
          {t('torrent.selected', { n: selected.size, total: storable(files).length, size: formatBytes(selectedSize(files, selected)) })}
        </p>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onChange(setAll(selected, shown, true))}>{t('torrent.selectAll')}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onChange(setAll(selected, shown, false))}>{t('torrent.selectNone')}</Button>
        </div>
      </div>
      <ul className="grid max-h-72 content-start overflow-y-auto border-y border-border py-1">
        {shown.slice(0, MAX_ROWS).map((file) => {
          const disabled = file.path == null || !!file.skipped
          return (
            <li key={file.index}>
              <label className="flex items-center gap-2 py-1 has-[:disabled]:opacity-50">
                <Checkbox checked={selected.has(file.index)} disabled={disabled} onCheckedChange={(v) => onChange(toggle(selected, file.index, v === true))} />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-sm" title={file.path ?? undefined}>{file.path ?? `#${file.index}`}</span>
                  {disabled && <span className="text-xs text-destructive">{skipText(file.skipped)}</span>}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatBytes(file.size)}</span>
              </label>
            </li>
          )
        })}
      </ul>
      {shown.length > MAX_ROWS && <p className="text-xs text-muted-foreground">{t('torrent.shown', { n: MAX_ROWS, total: shown.length })}</p>}
    </div>
  )
}

function TorrentAdd({ folder, onAdded }: { folder: string; onAdded: (id: string) => void }) {
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [magnet, setMagnet] = useState('')
  const [busy, setBusy] = useState(false)

  async function add(send: () => Promise<Torrent>) {
    setBusy(true)
    try {
      const torrent = await send()
      const id = torrent.task.id
      queryClient.setQueryData(['torrent', id], torrent)
      queryClient.setQueryData(['task', id], torrent.task)
      rememberTarget(id, folder)
      trackTask(id)
      onAdded(id)
    } catch (e) {
      showError(e)
    } finally {
      setBusy(false)
    }
  }

  const addFile = (file: File | undefined) => file && add(() => api.send<Torrent>('/uploads/torrents/file', file))

  function submit(event: FormEvent) {
    event.preventDefault()
    add(() => api.post<Torrent>('/uploads/torrents', { magnet: magnet.trim() }))
  }

  return (
    <form
      onSubmit={submit}
      className="grid gap-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        addFile(e.dataTransfer.files[0])
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="magnet">{t('torrent.magnet')}</Label>
        <Input id="magnet" value={magnet} onChange={(e) => setMagnet(e.target.value)} placeholder="magnet:?xt=urn:btih:…" aria-describedby="magnet-hint" required />
        <p id="magnet-hint" className="text-xs text-muted-foreground">{t('torrent.magnetHint')}</p>
      </div>
      <input
        ref={input}
        type="file"
        accept=".torrent,application/x-bittorrent"
        hidden
        onChange={(e) => {
          addFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
          <UploadIcon /> {t('torrent.pickFile')}
        </Button>
        <Button type="submit" disabled={busy}>
          <MagnetIcon /> {t('torrent.add')}
        </Button>
      </DialogFooter>
    </form>
  )
}

function TorrentChooser({ id, folder, onDone }: { id: string; folder: string | null; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [options, setOptions] = useOptions()
  const [picked, setPicked] = useState<Set<number> | null>(null)
  const [busy, setBusy] = useState(false)
  const query = useQuery({
    queryKey: ['torrent', id],
    queryFn: () => api.get<Torrent>(`/uploads/torrents/${id}`),
    refetchInterval: (q) => {
      const data = q.state.data
      if (data && isFinished(data.task)) return false
      return data?.files ? 5000 : 1500
    },
  })
  const torrent = query.data
  if (!torrent) return query.isError ? <p className="text-sm text-destructive">{errorMessage(query.error)}</p> : <Progress value={null} />
  const { task, files } = torrent
  if (task.status === 'failed' || task.status === 'cancelled') return <p className="text-sm text-destructive">{task.error ? errorText(task.error) : statusLabel(task.status)}</p>
  if (!files)
    return (
      <div className="grid gap-2">
        <p className="text-sm">{task.step ? stepLabel(task.step) : ''}</p>
        <Progress value={null} />
        <p className="text-xs text-muted-foreground">{t('torrent.fetching')}</p>
      </div>
    )
  if (!isChoosing(task)) return <p className="text-sm text-muted-foreground">{t('torrent.notWaiting')}</p>
  const selected = picked ?? allIndices(files)

  async function run(send: () => Promise<void>) {
    setBusy(true)
    try {
      await send()
      onDone()
    } catch (e) {
      showError(e)
    } finally {
      setBusy(false)
    }
  }

  const start = () =>
    run(async () => {
      const result = await api.post<TorrentStartResponse>(`/uploads/torrents/${id}/start`, { ...options, path: folder, files: [...selected].sort((a, b) => a - b) })
      queryClient.setQueryData(['task', id], result.task)
      queryClient.invalidateQueries({ queryKey: ['torrent', id] })
      queryClient.invalidateQueries({ queryKey: ['batch', id] })
      result.items.forEach((item) => {
        if (item.task) hintTask(item.task.id, { encrypt: options.encrypt })
        if (item.error) toast.error(`${fileName(item.path)}: ${errorText(item.error)}`)
      })
      const n = result.items.filter((item) => item.task).length
      if (n) toast.success(t('torrent.started', { n }))
    })

  const cancel = () =>
    run(async () => {
      queryClient.setQueryData(['task', id], await api.del<Task>(`/uploads/torrents/${id}`))
      queryClient.invalidateQueries({ queryKey: ['torrent', id] })
    })

  return (
    <div className="grid gap-4">
      <TorrentFiles files={files} selected={selected} onChange={setPicked} />
      <OptionsFields options={options} setOptions={setOptions} />
      <DialogFooter className="flex-row flex-wrap items-center justify-between sm:justify-between">
        <p className="text-xs text-muted-foreground tabular-nums">
          <Countdown task={task} at={query.dataUpdatedAt} />
        </p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={busy} onClick={cancel}>
            <XIcon /> {t('torrent.cancel')}
          </Button>
          <Button disabled={busy || !folder || selected.size === 0} onClick={start}>
            <DownloadIcon /> {t('torrent.start')}
          </Button>
        </div>
      </DialogFooter>
    </div>
  )
}

export function TorrentDialog({ folder, id, open, onOpenChange }: { folder: string | null; id?: string | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const storages = useStorages().data ?? []
  const [added, setAdded] = useState<string | null>(null)
  const current = id ?? added
  const change = (next: boolean) => {
    if (!next) setAdded(null)
    onOpenChange(next)
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('torrent.title')}</DialogTitle>
          <DialogDescription>{folder ? t('torrent.target', { folder: humanPath(folder, storages) }) : t('torrent.noTarget')}</DialogDescription>
        </DialogHeader>
        {current ? <TorrentChooser key={current} id={current} folder={folder} onDone={() => change(false)} /> : folder && <TorrentAdd folder={folder} onAdded={setAdded} />}
      </DialogContent>
    </Dialog>
  )
}
