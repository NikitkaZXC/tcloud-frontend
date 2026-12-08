import { FileIcon, FileTextIcon, FilmIcon, ImageIcon, MusicIcon } from 'lucide-react'
import { useState } from 'react'
import { thumbUrl } from '@/lib/thumbs'
import type { TFile } from '@/lib/types'
import { cn } from '@/lib/utils'

const KIND_ICONS = { photo: ImageIcon, video: FilmIcon, audio: MusicIcon, animation: FilmIcon, document: FileTextIcon }
const failed = new Set<string>()

export const THUMB_RETRY_MS = 5000

export function Thumb({ file, src, className, iconClassName, retries = 0 }: { file: Pick<TFile, 'kind'> & Partial<Pick<TFile, 'uuid' | 'updated_at'>>; src?: string | null; className?: string; iconClassName?: string; retries?: number }) {
  const url = src !== undefined ? src : thumbUrl(file as TFile)
  const [broken, setBroken] = useState(false)
  const [attempt, setAttempt] = useState(0)
  if (!url || broken || failed.has(url)) {
    const Icon = KIND_ICONS[file.kind] ?? FileIcon
    return <Icon className={iconClassName} aria-hidden />
  }
  return (
    <img
      src={attempt ? `${url}${url.includes('?') ? '&' : '?'}r=${attempt}` : url}
      alt=""
      loading="lazy"
      decoding="async"
      className={cn('fx-thumb-img', className)}
      onError={() => {
        if (attempt < retries) {
          setTimeout(() => setAttempt((n) => n + 1), THUMB_RETRY_MS)
          return
        }
        failed.add(url)
        setBroken(true)
      }}
    />
  )
}
