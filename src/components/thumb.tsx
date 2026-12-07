import { FileIcon, FileTextIcon, FilmIcon, ImageIcon, MusicIcon } from 'lucide-react'
import { useState } from 'react'
import { thumbUrl } from '@/lib/thumbs'
import type { TFile } from '@/lib/types'
import { cn } from '@/lib/utils'

const KIND_ICONS = { photo: ImageIcon, video: FilmIcon, audio: MusicIcon, animation: FilmIcon, document: FileTextIcon }
const failed = new Set<string>()

export function Thumb({ file, src, className, iconClassName }: { file: Pick<TFile, 'kind'> & Partial<Pick<TFile, 'uuid' | 'updated_at'>>; src?: string | null; className?: string; iconClassName?: string }) {
  const url = src !== undefined ? src : thumbUrl(file as TFile)
  const [broken, setBroken] = useState(false)
  if (!url || broken || failed.has(url)) {
    const Icon = KIND_ICONS[file.kind] ?? FileIcon
    return <Icon className={iconClassName} aria-hidden />
  }
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      className={cn('fx-thumb-img', className)}
      onError={() => {
        failed.add(url)
        setBroken(true)
      }}
    />
  )
}
