import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArchiveIcon, DownloadIcon, EyeIcon, FolderIcon, LockIcon, UploadIcon } from 'lucide-react'
import { type DragEvent, type FormEvent, type MouseEvent, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Link, useParams, useSearchParams } from 'react-router'
import { LoadMore } from '@/components/folder-view'
import { Logo, PageTitle } from '@/components/fx'
import { Thumb } from '@/components/thumb'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { ApiError, errorMessage, errorText, retryAfter } from '@/lib/api'
import { selectionPayload } from '@/lib/archive'
import { DEFAULT_SORT, listingParams, selectRange } from '@/lib/files'
import { filesCount, formatBytes, formatDate, formatDuration } from '@/lib/format'
import { useCountdown } from '@/hooks/use-countdown'
import { getLang, t } from '@/lib/i18n'
import { probeDownload, publicArchive, publicArchiveError, publicArchiveUrl, publicDownload, publicDownloadUrl, publicInfo, publicItems, publicThumbUrl, publicUpload, startPublicArchive, unlockShare, uploadProblem } from '@/lib/shares'
import { stageLabel, statusLabel } from '@/lib/tasks'
import type { PublicFile, PublicShare } from '@/lib/types'
import { AuthError, AuthShell, PasswordInput } from '@/pages/login'

const PAGE = 50
const PUBLIC_THUMB_RETRIES = 3

function download(token: string, file: PublicFile) {
  return (event: MouseEvent) => {
    event.preventDefault()
    publicDownload(token, file).catch((error) => toast.error(errorMessage(error)))
  }
}

export function SharePage() {
  const { token = '' } = useParams()
  const info = useQuery({ queryKey: ['public-share', token], queryFn: () => publicInfo(token), retry: false })
  const code = info.error instanceof ApiError ? info.error.code : null

  if (info.isPending) return <p className="p-8 text-sm text-muted-foreground">{t('common.loading')}</p>
  if (code === 'share_password_required') return <Unlock token={token} />
  if (info.error)
    return (
      <AuthShell title={t('public.notFound')} subtitle={info.error instanceof ApiError && info.error.status === 404 ? t('public.notFoundHint') : errorMessage(info.error)}>
        <span />
      </AuthShell>
    )
  return <Shared token={token} info={info.data} />
}

function Unlock({ token }: { token: string }) {
  const client = useQueryClient()
  const [password, setPassword] = useState('')
  const [until, setUntil] = useState<number | null>(null)
  const wait = useCountdown(until)
  const unlock = useMutation({
    mutationFn: () => unlockShare(token, password),
    onMutate: () => setUntil(null),
    onSuccess: () => client.invalidateQueries({ queryKey: ['public-share', token] }),
    onError: (error) => {
      const retry = retryAfter(error)
      if (retry) setUntil(Date.now() + retry * 1000)
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    unlock.mutate()
  }

  return (
    <AuthShell title={t('public.passwordTitle')} subtitle={t('error.share_password_required')}>
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="share-password">{t('public.password')}</Label>
          <PasswordInput id="share-password" autoComplete="off" maxLength={256} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus required />
        </div>
        <AuthError error={unlock.error ? errorMessage(unlock.error) : ''} wait={wait} />
        <Button type="submit" size="lg" className="h-11" disabled={unlock.isPending || wait > 0}>
          <LockIcon /> {wait > 0 ? t('login.wait', { time: formatDuration(wait) }) : t('public.unlock')}
        </Button>
      </form>
    </AuthShell>
  )
}

function Shared({ token, info }: { token: string; info: PublicShare }) {
  const meta = [
    info.expires_at && t('public.until', { date: formatDate(info.expires_at) }),
  ].filter(Boolean)
  return (
    <main className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-6 md:px-8">
      <header className="flex items-center gap-3">
        <Logo />
        <span className="text-xs tracking-[0.12em] text-muted-foreground uppercase">tcloud</span>
      </header>
      <PageTitle text={info.name} eyebrow={meta.join(' · ') || undefined} className="normal-case" />
      {info.file ? (
        <FileCard token={token} file={info.file} />
      ) : (
        <>
          {info.can_read && <Browser token={token} name={info.name} upload={info.can_upload ? info : null} />}
          {!info.can_read && info.can_upload && <Drop token={token} info={info} path="" />}
        </>
      )}
    </main>
  )
}

const PREVIEW = new Set(['photo', 'animation', 'video', 'audio'])

function Preview({ token, file, onClose }: { token: string; file: PublicFile | null; onClose: () => void }) {
  const src = file ? publicDownloadUrl(token, file.id) : ''
  return (
    <Dialog open={!!file} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        {file && (
          <>
            <DialogHeader>
              <DialogTitle className="break-all pr-6">{t('public.preview', { name: file.name })}</DialogTitle>
            </DialogHeader>
            {file.mime.startsWith('video/') ? (
              <video src={src} controls autoPlay className="max-h-[70dvh] w-full" />
            ) : file.kind === 'audio' ? (
              <audio src={src} controls autoPlay className="w-full" />
            ) : (
              <img src={src} alt={file.name} className="max-h-[70dvh] w-full object-contain" />
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function FileActions({ token, file, onPreview }: { token: string; file: PublicFile; onPreview: () => void }) {
  return (
    <>
      {PREVIEW.has(file.kind) && (
        <Button variant="ghost" size="icon-sm" aria-label={t('public.preview', { name: file.name })} onClick={onPreview}>
          <EyeIcon />
        </Button>
      )}
      <Button variant="ghost" size="icon-sm" asChild>
        <a href={publicDownloadUrl(token, file.id)} download={file.name} onClick={download(token, file)} aria-label={t('folder.downloadName', { name: file.name })}>
          <DownloadIcon />
        </a>
      </Button>
    </>
  )
}

function FileCard({ token, file }: { token: string; file: PublicFile }) {
  const [preview, setPreview] = useState<PublicFile | null>(null)
  return (
    <div className="fx-panel flex flex-wrap items-center gap-4 p-4">
      <span className="fx-thumb flex size-24 items-center justify-center overflow-hidden">
        <Thumb file={file} src={publicThumbUrl(token, file)} retries={PUBLIC_THUMB_RETRIES} iconClassName="size-8" />
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="truncate">{file.name}</p>
        <p className="text-xs text-muted-foreground tabular-nums">
          {formatBytes(file.size)} · {file.mime}
        </p>
      </div>
      <div className="flex gap-2">
        {PREVIEW.has(file.kind) && (
          <Button variant="outline" onClick={() => setPreview(file)}>
            <EyeIcon /> {t('public.view')}
          </Button>
        )}
        <Button asChild>
          <a href={publicDownloadUrl(token, file.id)} download={file.name} onClick={download(token, file)}>
            <DownloadIcon /> {t('common.download')}
          </a>
        </Button>
      </div>
      <Preview token={token} file={preview} onClose={() => setPreview(null)} />
    </div>
  )
}

const at = (path: string) => ({ search: path ? `?path=${encodeURIComponent(path)}` : '' })

function Browser({ token, name, upload }: { token: string; name: string; upload: PublicShare | null }) {
  const [params] = useSearchParams()
  const path = params.get('path') ?? ''
  const [preview, setPreview] = useState<PublicFile | null>(null)
  const query = listingParams(DEFAULT_SORT, getLang(), PAGE)
  const items = useInfiniteQuery({
    queryKey: ['public-items', token, path, query],
    queryFn: ({ pageParam }) => publicItems(token, { path: path || undefined, ...query, cursor: pageParam || undefined }),
    initialPageParam: '',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  })
  const pages = items.data?.pages ?? []
  const seen = new Set<string>()
  const entries = pages.flatMap((page) => page.items).filter((item) => !seen.has(item.type + item.id) && !!seen.add(item.type + item.id))
  const head = pages[0]
  const total = (head?.total_folders ?? 0) + (head?.direct_files ?? 0)
  const segments = path ? path.split('/') : []
  const [selection, setSelection] = useState({ path, keys: new Set<string>() })
  const selected = selection.path === path ? selection.keys : new Set<string>()
  const select = (keys: Set<string>) => setSelection({ path, keys })
  const anchor = useRef<string | null>(null)
  const keyOf = (item: (typeof entries)[number]) => (item.type === 'folder' ? `d:${item.path}` : `f:${item.id}`)
  const order = entries.map(keyOf)
  const picked = order.filter((key) => selected.has(key))
  const single = picked.length === 1 ? entries.find((item) => item.type === 'file' && keyOf(item) === picked[0]) : undefined
  const check = (item: (typeof entries)[number]) => (
    <Checkbox
      checked={selected.has(keyOf(item))}
      aria-label={t('folder.selectName', { name: item.name })}
      onClick={(event) => {
        event.preventDefault()
        select(selectRange(order, selected, anchor.current, keyOf(item), event.shiftKey))
        anchor.current = keyOf(item)
      }}
    />
  )

  return (
    <div className="grid gap-4">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            {segments.length ? (
              <BreadcrumbLink asChild>
                <Link to={at('')}>{name}</Link>
              </BreadcrumbLink>
            ) : (
              <BreadcrumbPage>{name}</BreadcrumbPage>
            )}
          </BreadcrumbItem>
          {segments.map((segment, i) => (
            <span key={i} className="contents">
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                {i === segments.length - 1 ? (
                  <BreadcrumbPage>{segment}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink asChild>
                    <Link to={at(segments.slice(0, i + 1).join('/'))}>{segment}</Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </span>
          ))}
        </BreadcrumbList>
      </Breadcrumb>
      {head && head.total_files != null && (
        <p className="text-sm text-muted-foreground tabular-nums">
          {formatBytes(head.size)} · {filesCount(head.total_files)}
        </p>
      )}
      <FolderArchive token={token} path={path} picked={picked} single={single?.type === 'file' ? single : null} onStarted={() => select(new Set())} />
      {upload && <Drop token={token} info={upload} path={path} />}
      {items.isPending && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {items.error && <p className="text-destructive">{errorMessage(items.error)}</p>}
      {head && entries.length === 0 && <p className="text-sm text-muted-foreground">{t('public.empty')}</p>}
      {entries.length > 0 && (
        <label className="flex items-center gap-3 px-3 text-xs tracking-[0.04em] text-muted-foreground uppercase tabular-nums">
          <Checkbox
            checked={picked.length === order.length ? true : picked.length ? 'indeterminate' : false}
            onCheckedChange={(value) => select(value === true ? new Set(order) : new Set())}
            aria-label={t('folder.selectAll')}
          />
          {picked.length ? t('folder.selectedOf', { n: picked.length, total }) : t('folder.selectAll')}
        </label>
      )}
      {entries.length > 0 && (
        <ul aria-label={name} className="fx-panel grid divide-y">
          {entries.map((item) =>
            item.type === 'folder' ? (
              <li key={`d${item.id}`} className="flex items-center gap-3 px-3 py-2">
                {check(item)}
                <FolderIcon className="size-4 shrink-0 text-primary" aria-hidden />
                <Link to={at(item.path)} className="min-w-0 flex-1 truncate hover:underline">
                  {item.name}
                </Link>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatBytes(item.size)} · {filesCount(item.files)}
                </span>
              </li>
            ) : (
              <li key={`f${item.id}`} className="flex items-center gap-3 px-3 py-2">
                {check(item)}
                <span className="fx-mini flex size-8 shrink-0 items-center justify-center overflow-hidden">
                  <Thumb file={item} src={publicThumbUrl(token, item)} retries={PUBLIC_THUMB_RETRIES} iconClassName="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate" title={item.name}>
                  {item.name}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">{formatBytes(item.size)}</span>
                <FileActions token={token} file={item} onPreview={() => setPreview(item)} />
              </li>
            ),
          )}
        </ul>
      )}
      {items.hasNextPage && <LoadMore loading={items.isFetchingNextPage} failed={items.isFetchNextPageError} onMore={() => items.fetchNextPage()} left={total - entries.length} />}
      <Preview token={token} file={preview} onClose={() => setPreview(null)} />
    </div>
  )
}

const ARCHIVE_POLL_MS = 1500
const FINISHED = new Set(['done', 'failed', 'cancelled'])

function FolderArchive({ token, path, picked, single, onStarted }: { token: string; path: string; picked: string[]; single: PublicFile | null; onStarted: () => void }) {
  const [id, setId] = useState<string | null>(null)
  const [until, setUntil] = useState<number | null>(null)
  const wait = useCountdown(until)
  const fetched = useRef<string | null>(null)
  const start = useMutation({
    mutationFn: ({ folders, files }: { folders: string[]; files?: string[] }) => startPublicArchive(token, { folders, files, format: 'zip' }),
    onMutate: () => {
      setUntil(null)
      setId(null)
    },
    onSuccess: (task, body) => {
      setId(task.id)
      if (body.files) onStarted()
    },
    onError: (error) => {
      const retry = retryAfter(error)
      if (retry) setUntil(Date.now() + retry * 1000)
    },
  })
  const state = useQuery({
    queryKey: ['public-archive', token, id],
    queryFn: () => publicArchive(token, id!),
    enabled: !!id,
    retry: false,
    refetchInterval: (query) => {
      if (query.state.data && FINISHED.has(query.state.data.status)) return false
      if (!query.state.error) return ARCHIVE_POLL_MS
      const retry = retryAfter(query.state.error)
      return retry ? retry * 1000 : false
    },
  })
  const task = id ? state.data : undefined
  const url = task?.status === 'done' && task.archive ? publicArchiveUrl(token, task.id) : null

  useEffect(() => {
    if (!url || !task?.archive || fetched.current === task.id) return
    fetched.current = task.id
    probeDownload(url, task.archive.name).catch((error) => toast.error(errorMessage(error)))
  }, [url, task, token])

  const fatal = state.error && !retryAfter(state.error) ? state.error : null
  const busy = start.isPending || (!!id && !fatal && !(task && FINISHED.has(task.status)))
  const problem =
    start.error && !retryAfter(start.error) ? publicArchiveError(start.error) : fatal ? publicArchiveError(fatal) : task?.status === 'failed' ? errorText(task.error) || statusLabel('failed') : task?.status === 'cancelled' ? t('public.archiveCancelled') : ''
  const progress =
    !busy ? null : !task ? t('public.archiveStarting') : task.status === 'queued' ? (task.queue_position ? t('tasks.queuePosition', { n: task.queue_position }) : statusLabel('queued')) : stageLabel(task.stage)

  return (
    <section aria-label={t('folder.downloadFolder')} className="grid gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={busy || wait > 0} onClick={() => start.mutate({ folders: [path] })}>
          <ArchiveIcon /> {wait > 0 ? t('login.wait', { time: formatDuration(wait) }) : t('folder.downloadFolder')}
        </Button>
        {single ? (
          <Button variant="outline" onClick={() => publicDownload(token, single).catch((error) => toast.error(errorMessage(error)))}>
            <DownloadIcon /> {t('public.downloadSelected')}
          </Button>
        ) : (
          picked.length > 0 && (
            <Button variant="outline" disabled={busy || wait > 0} onClick={() => start.mutate(selectionPayload(picked, 'zip', 'normal'))}>
              <ArchiveIcon /> {t('public.downloadSelected')}
            </Button>
          )
        )}
        <span aria-live="polite" className="text-xs text-muted-foreground tabular-nums">
          {progress && `${progress}${task?.status === 'running' && task.progress != null ? ` · ${Math.round(task.progress)}%` : ''}`}
          {url && task?.archive && (
            <a href={url} download={task.archive.name} className="hover:underline">
              {t('public.archiveReady', { name: task.archive.name })}
            </a>
          )}
        </span>
      </div>
      {task?.status === 'running' && task.progress != null && <Progress value={task.progress} />}
      {problem && (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
    </section>
  )
}

interface Item {
  id: number
  name: string
  size: number
  loaded: number
  state: 'queued' | 'sending' | 'done' | 'error'
  error?: string
}

function Drop({ token, info, path }: { token: string; info: PublicShare; path: string }) {
  const client = useQueryClient()
  const [items, setItems] = useState<Item[]>([])
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const seq = useRef(0)
  const patch = (id: number, change: Partial<Item>) => setItems((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)))

  async function send(id: number, file: File) {
    patch(id, { state: 'sending' })
    try {
      await publicUpload(token, file, path, (loaded) => patch(id, { loaded }))
      patch(id, { state: 'done', loaded: file.size })
      if (info.can_read) void client.invalidateQueries({ queryKey: ['public-items', token] })
    } catch (error) {
      patch(id, { state: 'error', error: errorMessage(error) })
    }
  }

  const accepted = items.reduce((sum, item) => sum + (item.state === 'error' ? 0 : item.size), 0)

  function add(files: FileList | null) {
    const added: Item[] = []
    let used = accepted
    for (const file of Array.from(files ?? [])) {
      const id = ++seq.current
      const problem = uploadProblem(file.size, info, used)
      added.push({ id, name: file.name, size: file.size, loaded: 0, state: problem ? 'error' : 'queued', error: problem ?? undefined })
      if (problem) continue
      used += file.size
      chain.current = chain.current.then(() => send(id, file))
    }
    setItems((list) => [...list, ...added])
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    setOver(false)
    add(event.dataTransfer.files)
  }

  const left = info.upload_bytes_left == null ? null : Math.max(info.upload_bytes_left - accepted, 0)
  return (
    <section aria-label={t('public.uploadTitle')} className="grid gap-3">
      <div
        onDragOver={(event) => {
          event.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`fx-dotted grid justify-items-center gap-3 border-2 border-dashed p-8 text-center ${over ? 'border-primary bg-primary/5' : ''}`}
      >
        <UploadIcon className="size-8 text-primary" aria-hidden />
        <p className="text-sm">{t('public.drop')}</p>
        <input ref={input} type="file" multiple hidden aria-label={t('public.pick')} onChange={(e) => { add(e.target.files); e.target.value = '' }} />
        <Button type="button" onClick={() => input.current?.click()}>
          {t('public.pick')}
        </Button>
        <p className="text-xs text-muted-foreground tabular-nums">
          {[info.max_file_size > 0 && t('public.maxFile', { size: formatBytes(info.max_file_size) }), left != null && t('public.left', { size: formatBytes(left) })].filter(Boolean).join(' · ')}
        </p>
        <p className="text-xs text-muted-foreground">{t('public.antivirus')}</p>
      </div>
      {items.length > 0 && (
        <ul className="grid gap-2" aria-live="polite">
          {items.map((item) => (
            <li key={item.id} className="grid gap-1 text-sm">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {item.state === 'queued' ? t('public.queued') : item.state === 'done' ? t('public.sent') : item.state === 'sending' ? `${formatBytes(item.loaded)} / ${formatBytes(item.size)}` : formatBytes(item.size)}
                </span>
              </div>
              {item.state === 'sending' && <Progress value={item.size ? (item.loaded / item.size) * 100 : 0} />}
              {item.error && (
                <p role="alert" className="text-xs text-destructive">
                  {item.error}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
