import { useRealtimeTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Notice,
  PageHead,
  SelectInput,
  Spinner,
  TextArea,
  formatDate,
  statusBadge,
} from '../components/ui'
import type { Profile, SupportTicket, SupportTicketMessage, TicketStatus } from '../lib/types'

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

const TABS: Array<'all' | TicketStatus> = ['all', 'open', 'in_progress', 'resolved', 'closed']

export function AdminTickets() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [tickets, setTickets] = useState<SupportTicket[]>([])
  const [emails, setEmails] = useState<Record<string, string>>({})
  const [tab, setTab] = useState<'all' | TicketStatus>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [messages, setMessages] = useState<SupportTicketMessage[]>([])
  const [msgLoading, setMsgLoading] = useState(false)
  const [reply, setReply] = useState('')
  const [replyStatus, setReplyStatus] = useState<TicketStatus>('in_progress')
  const [busy, setBusy] = useState(false)

  const liveTick = useRealtimeTick()
  useEffect(() => {
    void load()
  }, [liveTick])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('support_tickets')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50)
    if (err) {
      setError(err.message)
      setLoading(false)
      return
    }
    const list = (data ?? []) as SupportTicket[]
    setTickets(list)
    const ids = [...new Set(list.map((t) => t.user_id))]
    if (ids.length > 0) {
      const { data: profData } = await supabase.from('profiles').select('id, email').in('id', ids)
      const map: Record<string, string> = {}
      for (const p of (profData ?? []) as Profile[]) map[p.id] = p.email
      setEmails(map)
    }
    setLoading(false)
  }

  const filtered = tab === 'all' ? tickets : tickets.filter((t) => t.status === tab)
  const selected = tickets.find((t) => t.id === selectedId) ?? null

  async function openTicket(t: SupportTicket) {
    setSelectedId(t.id)
    setReplyStatus(t.status === 'open' ? 'in_progress' : t.status)
    setMsgLoading(true)
    const { data, error: err } = await supabase
      .from('support_ticket_messages')
      .select('*')
      .eq('ticket_id', t.id)
      .order('created_at', { ascending: true })
    if (err) setError(err.message)
    setMessages((data ?? []) as SupportTicketMessage[])
    setMsgLoading(false)
  }

  async function sendReply() {
    if (!selected || !user) return
    if (!reply.trim()) {
      setError('Write a reply first.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    const { error: err } = await supabase.from('support_ticket_messages').insert({
      ticket_id: selected.id,
      sender_id: user.id,
      body: reply.trim(),
    })
    if (err) {
      setError(err.message)
      setBusy(false)
      return
    }
    const { error: err2 } = await supabase
      .from('support_tickets')
      .update({ status: replyStatus, admin_reply: reply.trim() })
      .eq('id', selected.id)
    if (err2) {
      setError(err2.message)
      setBusy(false)
      return
    }
    setNotice('Reply sent.')
    await audit(user.id, profile?.role ?? 'admin', 'ticket_reply', 'support_ticket', selected.id, `${selected.subject} -> ${replyStatus}`)
    setReply('')
    await load()
    await openTicket({ ...selected, status: replyStatus })
    setBusy(false)
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Support Tickets" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            className={`tab${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t === 'all' ? 'All' : t.replace('_', ' ')}
          </button>
        ))}
      </div>

      <Card>
        {filtered.length === 0 ? (
          <EmptyState title="No tickets in this filter" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>User</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => void openTicket(t)}
                    style={{ cursor: 'pointer', background: selectedId === t.id ? 'var(--hatch-widget-surface-muted)' : undefined }}
                  >
                    <td>{t.subject}</td>
                    <td className="mono small">{emails[t.user_id] ?? t.user_id}</td>
                    <td>{statusBadge(t.status)}</td>
                    <td>
                      <Badge tone={t.priority === 'high' ? 'red' : t.priority === 'normal' ? 'blue' : 'grey'}>
                        {t.priority}
                      </Badge>
                    </td>
                    <td className="small">{formatDate(t.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected ? (
        <Card>
          <h2>{selected.subject}</h2>
          <p className="muted small">
            {emails[selected.user_id] ?? selected.user_id} · {formatDate(selected.created_at)}
          </p>
          <p>{selected.message}</p>
          {selected.admin_reply ? (
            <Notice tone="info">
              <strong>Last admin reply:</strong> {selected.admin_reply}
            </Notice>
          ) : null}
          <h3 className="mt">Messages</h3>
          {msgLoading ? (
            <Spinner />
          ) : messages.length === 0 ? (
            <EmptyState title="No messages yet" />
          ) : (
            messages.map((m) => (
              <div className="list-row" key={m.id}>
                <div className="list-row-main">
                  <div className="list-row-title">
                    {m.sender_id === user?.id ? 'You (admin)' : emails[m.sender_id] ?? m.sender_id}
                  </div>
                  <div className="list-row-sub">{m.body}</div>
                </div>
                <div className="muted small">{formatDate(m.created_at)}</div>
              </div>
            ))
          )}
          <div className="mt">
            <Field label="Reply">
              <TextArea value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write your reply…" />
            </Field>
            <Field label="Set status">
              <SelectInput value={replyStatus} onChange={(e) => setReplyStatus(e.target.value as TicketStatus)}>
                <option value="open">open</option>
                <option value="in_progress">in progress</option>
                <option value="resolved">resolved</option>
                <option value="closed">closed</option>
              </SelectInput>
            </Field>
            <div className="mt">
              <Button disabled={busy} onClick={() => void sendReply()}>
                Send reply
              </Button>
            </div>
          </div>
        </Card>
      ) : null}
    </div>
  )
}
