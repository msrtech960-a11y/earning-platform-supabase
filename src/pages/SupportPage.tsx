// ---------------------------------------------------------------------------
// SupportPage — my tickets + new ticket form; clicking a ticket shows its
// message thread with a reply form. Admin replies appear in the thread.
// ---------------------------------------------------------------------------
import { useLiveTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { SupportTicket, SupportTicketMessage } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  Field,
  formatDate,
  Notice,
  PageHead,
  SelectInput,
  Spinner,
  statusBadge,
  TextArea,
  TextInput,
} from '../components/ui'

type Priority = 'low' | 'normal' | 'high'

export function SupportPage() {
  const { user, profile, mode } = useAuth()
  const [tickets, setTickets] = useState<SupportTicket[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [messages, setMessages] = useState<SupportTicketMessage[]>([])
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [priority, setPriority] = useState<Priority>('normal')
  const [reply, setReply] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const liveTick = useLiveTick()
  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const { data } = await supabase
        .from('support_tickets')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
      if (cancelled) return
      setTickets((data ?? []) as SupportTicket[])
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id, liveTick])

  useEffect(() => {
    if (!selectedId) {
      setMessages([])
      return
    }
    let cancelled = false
    ;(async () => {
      const { data } = await supabase
        .from('support_ticket_messages')
        .select('*')
        .eq('ticket_id', selectedId)
        .order('created_at', { ascending: true })
      if (cancelled) return
      setMessages((data ?? []) as SupportTicketMessage[])
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId])

  if (loading) return <Spinner />

  const selected = tickets.find((t) => t.id === selectedId) ?? null

  const createTicket = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (!subject.trim() || !message.trim()) {
      setError('Enter a subject and a message.')
      return
    }
    setError('')
    setMsg('')
    setBusy(true)
    const { data, error: err } = await supabase
      .from('support_tickets')
      .insert({
        user_id: user.id,
        subject: subject.trim(),
        message: message.trim(),
        status: 'open',
        priority,
      })
      .select()
      .single()
    setBusy(false)
    if (err || !data) {
      setError(err?.message ?? 'Could not create the ticket.')
      return
    }
    setTickets((prev) => [data as SupportTicket, ...prev])
    setSubject('')
    setMessage('')
    setSelectedId(data.id)
    setMsg('Ticket created. The admin will reply in this thread.')
  }

  const sendReply = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !selected) return
    if (!reply.trim()) {
      setError('Write a reply first.')
      return
    }
    setError('')
    setBusy(true)
    const { data, error: err } = await supabase
      .from('support_ticket_messages')
      .insert({ ticket_id: selected.id, sender_id: user.id, body: reply.trim() })
      .select()
      .single()
    setBusy(false)
    if (err || !data) {
      setError(err?.message ?? 'Could not send the reply.')
      return
    }
    setMessages((prev) => [...prev, data as SupportTicketMessage])
    setReply('')
  }

  if (mode !== 'publisher') {
    return (
      <Card className="mt">
        <EmptyState
          title="Support tickets are for Publisher accounts"
          body="Switch to Publisher mode from Account to open a support ticket."
        />
      </Card>
    )
  }

  return (
    <div className="page">
      <PageHead title="Support" sub="Open a ticket — the admin replies in the same thread." />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <Card>
        <h3>New ticket</h3>
        <form onSubmit={createTicket}>
          <Field label="Subject">
            <TextInput
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. My deposit is not showing"
            />
          </Field>
          <Field label="Message">
            <TextArea
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe the problem in detail…"
            />
          </Field>
          <Field label="Priority">
            <SelectInput value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </SelectInput>
          </Field>
          <Button tone="gold" block type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create ticket'}
          </Button>
        </form>
      </Card>

      <Card className="mt">
        <h3>My tickets</h3>
        {tickets.length === 0 ? (
          <EmptyState title="No tickets yet" body="Your support tickets will appear here." />
        ) : (
          tickets.map((t) => (
            <div
              key={t.id}
              className="list-row"
              onClick={() => setSelectedId(t.id)}
              style={{ cursor: 'pointer' }}
            >
              <div className="list-row-main">
                <div className="list-row-title">{t.subject}</div>
                <div className="list-row-sub">
                  {t.priority} priority · {formatDate(t.created_at)}
                </div>
              </div>
              {statusBadge(t.status)}
            </div>
          ))
        )}
      </Card>

      {selected ? (
        <Card className="mt">
          <h3>{selected.subject}</h3>
          <p>
            Status: {statusBadge(selected.status)} · Priority: {selected.priority}
          </p>
          <div className="list-row">
            <div className="list-row-main">
              <div className="list-row-title">You — {formatDate(selected.created_at)}</div>
              <div className="list-row-sub">{selected.message}</div>
            </div>
          </div>
          {selected.admin_reply ? (
            <div className="list-row">
              <div className="list-row-main">
                <div className="list-row-title">Admin reply</div>
                <div className="list-row-sub">{selected.admin_reply}</div>
              </div>
            </div>
          ) : null}
          {messages.map((m) => (
            <div key={m.id} className="list-row">
              <div className="list-row-main">
                <div className="list-row-title">
                  {m.sender_id === user?.id ? 'You' : 'Admin'} — {formatDate(m.created_at)}
                </div>
                <div className="list-row-sub">{m.body}</div>
              </div>
            </div>
          ))}
          {selected.status === 'closed' ? (
            <Notice tone="info">This ticket is closed. Open a new ticket if you need more help.</Notice>
          ) : (
            <form onSubmit={sendReply} className="mt">
              <Field label="Reply">
                <TextArea
                  required
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder="Write your reply…"
                />
              </Field>
              <Button tone="navy" block type="submit" disabled={busy}>
                {busy ? 'Sending…' : 'Send reply'}
              </Button>
            </form>
          )}
          <p className="small muted mt">Signed in as {profile?.name ?? user?.email ?? 'you'}.</p>
        </Card>
      ) : null}
    </div>
  )
}
