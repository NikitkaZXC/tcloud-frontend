import { api } from './api'
import { absoluteUrl } from './clipboard'
import type { Drive, DrivePassword } from './types'

export const DRIVES_KEY = ['webdav-drives'] as const

export const listDrives = () => api.get<Drive[]>('/webdav/drives')
export const drivePassword = (storageId: string) => api.get<DrivePassword>(`/webdav/drives/${storageId}/password`)
export const newDrivePassword = (storageId: string) => api.post<DrivePassword>(`/webdav/drives/${storageId}/password`)
export const driveUrl = (drive: Pick<Drive, 'url'>) => absoluteUrl(drive.url)
