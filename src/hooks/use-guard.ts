import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { GUARD_POLL_MS } from '@/lib/guard'
import type { GuardStatus } from '@/lib/types'

export const GUARD_KEY = ['telegram-guard']

export function useGuard(enabled: boolean) {
  return useQuery({ queryKey: GUARD_KEY, queryFn: () => api.get<GuardStatus>('/telegram/guard'), enabled, refetchInterval: GUARD_POLL_MS })
}
