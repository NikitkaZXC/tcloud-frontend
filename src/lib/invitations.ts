import { api, ApiError } from './api'
import { t } from './i18n'
import type { Grant, Invitation } from './types'

export const INVITATIONS_KEY = ['invitations'] as const
export const INVITATIONS_POLL_MS = 60_000
export const storageInvitationsKey = (storageId: string) => ['storage-invitations', storageId] as const

export const myInvitations = () => api.get<Invitation[]>('/invitations')
export const acceptInvitation = (invitation: Pick<Invitation, 'id'>) => api.post<Grant>(`/invitations/${invitation.id}/accept`)
export const declineInvitation = (invitation: Pick<Invitation, 'id'>) => api.del(`/invitations/${invitation.id}`)
export const storageInvitations = (storageId: string) => api.get<Invitation[]>(`/storages/${storageId}/invitations`)
export const revokeInvitation = (storageId: string, id: string) => api.del(`/storages/${storageId}/invitations/${id}`)

export function inviteError(error: unknown): string | null {
  return error instanceof ApiError && error.status === 429 && error.code === 'rate_limited' ? t('invitations.tooMany') : null
}
