import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  Card,
  EmptyState,
  Notice,
  PageHead,
  Spinner,
  TextInput,
  formatDate,
} from '../components/ui'
import type { AuditLog, Profile } from '../lib/types'

export function AdminAuditLogs() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [emails, setEmails] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState('')

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (err) {
      setError(err.message)
      setLoading(false)
      return
    }
    const list = (data ?? []) as AuditLog[]
    setLogs(list)
    const ids = [...new Set(list.map((l) => l.actor_id))]
    if (ids.length > 0) {
      const { data: profData } = await supabase.from('profiles').select('id, email').in('id', ids)
      const map: Record<string, string> = {}
      for (const p of (profData ?? []) as Profile[]) map[p.id] = p.email
      setEmails(map)
    }
    setLoading(false)
  }

  const filtered = logs.filter((l) => {
    const q = filter.trim().toLowerCase()
    if (!q) return true
    return l.action.toLowerCase().includes(q)
  })

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Audit Logs" sub={`${logs.length} latest entries (read-only)`} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Card>
        <TextInput
          placeholder="Filter by action…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </Card>
      <Card>
        {filtered.length === 0 ? (
          <EmptyState title="No audit logs match" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Action</th>
                  <th>Entity type</th>
                  <th>Entity ID</th>
                  <th>Details</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l.id}>
                    <td className="mono small">{emails[l.actor_id] ?? `${l.actor_id.slice(0, 8)}…`}</td>
                    <td>{l.actor_role}</td>
                    <td><span className="audit-action">{l.action}</span></td>
                    <td className="small">{l.entity_type}</td>
                    <td className="mono small audit-id" title={l.entity_id ?? undefined}>{l.entity_id ? `${l.entity_id.slice(0, 8)}…` : '—'}</td>
                    <td className="small">{l.details}</td>
                    <td className="small audit-date">{formatDate(l.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
