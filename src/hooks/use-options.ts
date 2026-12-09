import { useState } from 'react'
import { isAdmin, useMe } from '@/hooks/use-me'
import { uploadOptions, useSettings } from '@/lib/settings'
import type { UploadOptions } from '@/lib/types'

type Options = Omit<UploadOptions, 'path'>

export function useOptions(): [Options, (options: Options | null) => void] {
  const defaults = uploadOptions(useSettings().uploads, isAdmin(useMe().data))
  const [edited, setEdited] = useState<Options | null>(null)
  return [edited ?? defaults, setEdited]
}
