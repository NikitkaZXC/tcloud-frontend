import { useQuery } from '@tanstack/react-query'
import { CheckIcon, PlusIcon, XIcon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { Confirm } from '@/components/confirm'
import { PageTitle, Section } from '@/components/fx'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAction } from '@/hooks/use-action'
import { useMe } from '@/hooks/use-me'
import { api, errorMessage } from '@/lib/api'
import { storageChangeKeys } from '@/lib/dashboard'
import { formatDate, formatShortDate } from '@/lib/format'
import type { Role, User } from '@/lib/types'
import { t } from '@/lib/i18n'

export function UsersPage() {
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') })

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between">
        <PageTitle text={t('nav.users')} />
        <CreateUser />
      </div>
      {users.error && <p className="text-destructive">{errorMessage(users.error)}</p>}
      <Requests users={users.data?.filter((user) => user.pending) ?? []} />
      {users.data && (
        <div className="overflow-hidden rounded-xl border">
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead>{t('login.login')}</TableHead>
                <TableHead className="w-24">{t('users.role')}</TableHead>
                <TableHead className="hidden w-48 sm:table-cell">{t('users.lastLogin')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.data.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Link to={`/users/${user.id}`} className="truncate text-foreground hover:underline" title={user.login}>
                        {user.login}
                      </Link>
                      {user.pending && <Badge variant="secondary">{t('users.pending')}</Badge>}
                      {user.blocked && <Badge variant="destructive">{t('users.blocked')}</Badge>}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{user.role}</Badge>
                  </TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground tabular-nums sm:table-cell" title={formatDate(user.last_login_at)}>{formatShortDate(user.last_login_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

function Requests({ users }: { users: User[] }) {
  const [sharing, setSharing] = useState<Set<string>>(new Set())
  const approve = useAction((user: User) => api.post<User>(`/users/${user.id}/approve`, { can_share: sharing.has(user.id) }), {
    invalidate: [['users'], ['user'], ...storageChangeKeys('created')],
    success: t('users.approved'),
  })
  const reject = useAction((user: User) => api.del(`/users/${user.id}`), {
    invalidate: [['users'], ['user']],
    success: t('users.rejected'),
  })
  if (users.length === 0) return null
  return (
    <Section label={t('users.requests')}>
      <ul className="grid divide-y rounded-xl border">
        {users.map((user) => (
          <li key={user.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
            <Link to={`/users/${user.id}`} className="min-w-0 flex-1 truncate hover:underline" title={user.login}>
              {user.login}
            </Link>
            <span className="text-xs text-muted-foreground tabular-nums" title={formatDate(user.created_at)}>
              {t('users.requested')} {formatShortDate(user.created_at)}
            </span>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={sharing.has(user.id)} onCheckedChange={(v) => setSharing((set) => (v === true ? new Set(set).add(user.id) : new Set([...set].filter((id) => id !== user.id))))} />
              {t('users.allowLinks')}
            </label>
            <Button size="sm" onClick={() => approve.mutate(user)} disabled={approve.isPending}>
              <CheckIcon /> {t(approve.isPending && approve.variables.id === user.id ? 'users.approving' : 'users.approve')}
            </Button>
            <Confirm title={t('users.rejectQ', { login: user.login })} description={t('users.rejectHint')} action={t('users.reject')} onConfirm={() => reject.mutate(user)}>
              <Button size="sm" variant="outline" disabled={approve.isPending || reject.isPending}>
                <XIcon /> {t('users.reject')}
              </Button>
            </Confirm>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function CreateUser() {
  const { data: me } = useMe()
  const [open, setOpen] = useState(false)
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('user')
  const create = useAction(() => api.post<User>('/users', { login, password, role }), {
    invalidate: [['users'], ...storageChangeKeys('created')],
    success: t('users.created'),
    onSuccess: () => {
      setOpen(false)
      setLogin('')
      setPassword('')
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    create.mutate()
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <PlusIcon /> {t('common.create')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('users.new')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="new-login">{t('login.login')}</Label>
            <Input id="new-login" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="off" required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-user-password">{t('login.password')}</Label>
            <Input id="new-user-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          {me?.role === 'root' && (
            <div className="grid gap-1.5">
              <Label>{t('users.role')}</Label>
              <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">user</SelectItem>
                  <SelectItem value="admin">admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {t(create.isPending ? 'users.creating' : 'common.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
