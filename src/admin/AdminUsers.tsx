import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  isVerifiedProfile,
  Notice,
  PageHead,
  Spinner,
  TextInput,
  VerifiedBadge,
  formatDate,
  formatTaka,
  statusBadge,
} from '../components/ui'
import { fetchWallet } from '../lib/data'
import type { Profile, Wallet } from '../lib/types'

async function audit(
  userId: string | undefined,
  role: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string,
) {
  if (!userId) return
  await supabase
    .from('audit_logs')
    .insert({ actor_id: userId, actor_role: role, action, entity_type: entityType, entity_id: entityId, details })
}

export function AdminUsers() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [search, setSearch] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [wallets, setWallets] = useState<Record<string, Wallet | null>>({})
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50)
    if (err) setError(err.message)
    else setProfiles((data ?? []) as Profile[])
    setLoading(false)
  }

  const filtered = profiles.filter((p) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return p.email.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)
  })

  async function setStatus(p: Profile, status: 'active' | 'suspended') {
    setBusyId(p.id)
    setNotice('')
    const { error: err } = await supabase.from('profiles').update({ status }).eq('id', p.id)
    if (err) {
      setError(err.message)
    } else {
      setNotice(`${p.email} ${status === 'suspended' ? 'suspended' : 'activated'}.`)
      await audit(user?.id, profile?.role ?? 'admin', status === 'suspended' ? 'user_suspend' : 'user_activate', 'profile', p.id, `${p.email} -> ${status}`)
      await load()
    }
    setBusyId(null)
  }

  async function setAdmin(p: Profile, makeAdmin: boolean) {
    setBusyId(p.id)
    setNotice('')
    if (makeAdmin) {
      const { error: err } = await supabase
        .from('user_roles')
        .insert({ user_id: p.id, role: 'admin' })
      if (err) {
        setError(err.message)
        setBusyId(null)
        return
      }
    } else {
      const { error: err } = await supabase
        .from('user_roles')
        .delete()
        .eq('user_id', p.id)
        .eq('role', 'admin')
      if (err) {
        setError(err.message)
        setBusyId(null)
        return
      }
    }
    const { error: err2 } = await supabase
      .from('profiles')
      .update({ role: makeAdmin ? 'admin' : 'user' })
      .eq('id', p.id)
    if (err2) {
      setError(err2.message)
    } else {
      setNotice(`${p.email} is ${makeAdmin ? 'now an admin' : 'no longer an admin'}.`)
      await audit(user?.id, profile?.role ?? 'admin', makeAdmin ? 'user_make_admin' : 'user_remove_admin', 'profile', p.id, p.email)
      await load()
    }
    setBusyId(null)
  }

  async function toggleVerified(p: Profile) {
    const next = !(p.is_verified === true)
    setBusyId(p.id)
    setNotice('')
    setError('')
    const { error: err } = await supabase
      .from('profiles')
      .update({ is_verified: next })
      .eq('id', p.id)
    if (err) {
      // Most likely migration 0007 (is_verified column) has not run yet.
      setError(`Could not ${next ? 'verify' : 'unverify'} ${p.email}. Run migration 0007 first. (${err.message})`)
    } else {
      setNotice(`${p.email} ${next ? 'is now verified ✅' : 'is no longer verified'}.`)
      await audit(user?.id, profile?.role ?? 'admin', next ? 'user_verify' : 'user_unverify', 'profile', p.id, p.email)
      await load()
    }
    setBusyId(null)
  }

  async function viewBalance(p: Profile) {
    if (expandedId === p.id) {
      setExpandedId(null)
      return
    }
    setExpandedId(p.id)
    if (!(p.id in wallets)) {
      const w = await fetchWallet(p.id)
      setWallets((prev) => ({ ...prev, [p.id]: w }))
    }
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Users" sub={`${profiles.length} latest users`} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Card>
        <TextInput
          placeholder="Search by name or email…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Card>
      <Card>
        {filtered.length === 0 ? (
          <EmptyState title="No users found" body="Try a different search." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Referral code</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const isSelf = p.id === user?.id
                  const isAdminRole = p.role === 'admin' || p.role === 'super_admin'
                  const wallet = wallets[p.id]
                  return (
                    <tr key={p.id}>
                      <td>
                        <span className="admin-user-cell">
                          <Avatar
                            name={p.name}
                            imageUrl={p.avatar_url ?? null}
                            size="sm"
                            verified={isVerifiedProfile(p)}
                          />
                          <span className="admin-user-name">
                            {p.name}
                            {isVerifiedProfile(p) ? <VerifiedBadge size={15} /> : null}
                          </span>
                        </span>
                      </td>
                      <td className="mono small">{p.email}</td>
                      <td>{p.role}</td>
                      <td>{statusBadge(p.status)}</td>
                      <td className="mono small">{p.referral_code}</td>
                      <td className="small">{formatDate(p.created_at)}</td>
                      <td>
                        <div className="row-actions">
                          {!isSelf ? (
                            <Button
                              tone="ghost"
                              className="btn-sm"
                              disabled={busyId === p.id}
                              onClick={() => void setStatus(p, p.status === 'suspended' ? 'active' : 'suspended')}
                            >
                              {p.status === 'suspended' ? 'Activate' : 'Suspend'}
                            </Button>
                          ) : null}
                          {!isSelf ? (
                            <Button
                              tone="navy"
                              className="btn-sm"
                              disabled={busyId === p.id}
                              onClick={() => void setAdmin(p, !isAdminRole)}
                            >
                              {isAdminRole ? 'Remove admin' : 'Make admin'}
                            </Button>
                          ) : null}
                          <Button
                            tone="ghost"
                            className="btn-sm"
                            disabled={busyId === p.id}
                            onClick={() => void toggleVerified(p)}
                          >
                            {p.is_verified ? 'Unverify' : '✅ Verify'}
                          </Button>
                          <Button
                            tone="ghost"
                            className="btn-sm"
                            onClick={() => void viewBalance(p)}
                          >
                            {expandedId === p.id ? 'Hide balance' : 'View balance'}
                          </Button>
                        </div>
                        {expandedId === p.id ? (
                          <div className="kv mt">
                            {wallet ? (
                              <>
                                <div>Worker balance: <strong>{formatTaka(Number(wallet.balance))}</strong></div>
                                <div>Publisher balance: <strong>{formatTaka(Number(wallet.publisher_balance ?? 0))}</strong></div>
                                <div>Total earned: {formatTaka(Number(wallet.total_earned))}</div>
                                <div>Total withdrawn: {formatTaka(Number(wallet.total_withdrawn))}</div>
                              </>
                            ) : (
                              <div className="muted small">No wallet row for this user yet.</div>
                            )}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
