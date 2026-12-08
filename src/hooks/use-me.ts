import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api, ApiError } from '@/lib/api'
import { hydrateSettings } from '@/lib/settings'
import { abortUploads, claimLocalState, forgetLocalUser } from '@/lib/upload'
import type { Me } from '@/lib/types'

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const me = await api.get<Me>('/users/me')
      hydrateSettings(me.settings)
      claimLocalState(me.id)
      return me
    },
  })
}

export function isAdmin(me: Me | undefined): boolean {
  return me?.role === 'root' || me?.role === 'admin'
}

export function useSignedOut() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return () => {
    forgetLocalUser()
    queryClient.clear()
    navigate('/login')
  }
}

export async function logout(send: () => Promise<unknown> = () => api.post('/auth/logout')) {
  await abortUploads()
  await send().catch((error) => {
    if (!(error instanceof ApiError && error.status === 401)) throw error
  })
}
