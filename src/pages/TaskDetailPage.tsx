// ---------------------------------------------------------------------------
// TaskDetailPage — /tasks/:id: details, Start + proof submission for
// non-creators; creators see a notice and no form.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { showInterstitialAd } from '../services/admob.service'
import { ProofThumbs } from '../components/ProofImageViewer'
import { PublisherProfileCard } from '../components/PublisherProfile'
import type { Task, TaskSubmission } from '../lib/types'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  formatTaka,
  Notice,
  PageHead,
  Spinner,
  statusBadge,
  TextInput,
} from '../components/ui'

export function TaskDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const [task, setTask] = useState<Task | null>(null)
  const [submission, setSubmission] = useState<TaskSubmission | null>(null)
  const [started, setStarted] = useState(false)
  const [proofUrl, setProofUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!id || !user) return
    let cancelled = false
    ;(async () => {
      const [tRes, sRes, stRes] = await Promise.all([
        supabase.from('tasks').select('*').eq('id', id).maybeSingle(),
        supabase
          .from('task_submissions')
          .select('*')
          .eq('task_id', id)
          .eq('user_id', user.id)
          .maybeSingle(),
        supabase
          .from('task_starts')
          .select('task_id')
          .eq('task_id', id)
          .eq('user_id', user.id)
          .maybeSingle(),
      ])
      if (cancelled) return
      if (tRes.error || !tRes.data) setError('Task not found.')
      else setTask(tRes.data as Task)
      setSubmission((sRes.data ?? null) as TaskSubmission | null)
      setStarted(!!stRes.data)
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [id, user])

  if (loading) return <Spinner />
  if (error || !task) {
    return (
      <div className="page">
        <Card>
          <EmptyState
            title="Task not found"
            body={error || 'This task may have been removed.'}
            action={
              <Link to="/tasks">
                <Button>Back to tasks</Button>
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  const isCreator = user?.id === task.created_by
  const reward = Number(task.reward)

  const onStart = async () => {
    if (!user) return
    setError('')
    setBusy(true)
    const { error: e } = await supabase
      .from('task_starts')
      .insert({ user_id: user.id, task_id: task.id })
    setBusy(false)
    // Duplicate start (already started) is not an error for the user.
    if (e && e.code !== '23505') setError(e.message)
    else setStarted(true)
  }

  const onSubmitProof = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (!proofUrl.trim().startsWith('http')) {
      setError('Enter a valid proof link starting with http:// or https://')
      return
    }
    setError('')
    setMsg('')
    setBusy(true)
    const { data, error: err } = await supabase
      .from('task_submissions')
      .insert({
        task_id: task.id,
        user_id: user.id,
        status: 'pending',
        proof_url: proofUrl.trim(),
      })
      .select()
      .single()
    setBusy(false)
    if (err) {
      if (err.code === '23505') setError('You have already submitted proof for this task.')
      else setError(err.message)
      return
    }
    setSubmission(data as TaskSubmission)
    setMsg('Proof submitted. The admin will review it — approved work is paid to your wallet.')
    showInterstitialAd()
  }

  return (
    <div className="page">
      <PageHead title={task.title} sub={formatTaka(reward) + ' reward'} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <Card>
        <p>
          {statusBadge(task.status)}{' '}
          {task.type ? <Badge tone="blue">{task.type.replace(/_/g, ' ')}</Badge> : null}{' '}
          {task.country ? <Badge tone="navy">{task.country}</Badge> : null}{' '}
          {task.proxy ? <Badge tone="gold">Proxy allowed</Badge> : null}
        </p>
        {task.image_url ? (
          <img className="vc-detail-image" src={task.image_url} alt={task.title} loading="lazy" />
        ) : null}
        <p>{task.description || 'No description.'}</p>
        <div className="kv">
          <div>
            <span className="muted small">Reward</span>
            <div>{formatTaka(reward)}</div>
          </div>
          {task.url ? (
            <div>
              <span className="muted small">Link</span>
              <div>
                <a href={task.url} target="_blank" rel="noreferrer">
                  Open task link
                </a>
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      <PublisherProfileCard publisherId={task.created_by} />

      {isCreator ? (
        <Card className="mt">
          <Notice tone="info">You cannot complete your own task.</Notice>
          <p className="small mt">
            <Link to="/tasks">Back to tasks</Link>
          </p>
        </Card>
      ) : submission ? (
        <Card className="mt">
          <h3>Your submission</h3>
          <p>
            Status: {statusBadge(submission.status)}
          </p>
          {submission.proof_url ? (
            /\.(png|jpe?g|webp|gif)(\?|$)/i.test(submission.proof_url) ? (
              <ProofThumbs urls={[submission.proof_url]} />
            ) : (
              <p className="small">
                Proof:{' '}
                <a href={submission.proof_url} target="_blank" rel="noreferrer">
                  {submission.proof_url}
                </a>
              </p>
            )
          ) : null}
          {submission.status === 'approved' ? (
            <Notice tone="ok">Approved — your reward was credited by the money service after approval.</Notice>
          ) : submission.status === 'rejected' ? (
            <Notice tone="error">Rejected by the admin. Check your proof and contact support if you disagree.</Notice>
          ) : (
            <Notice tone="info">Pending review by the admin.</Notice>
          )}
        </Card>
      ) : (
        <Card className="mt">
          <h3>Complete this task</h3>
          {task.status !== 'active' ? (
            <Notice tone="warn">This task is not active right now, so submissions are closed.</Notice>
          ) : !started ? (
            <>
              <p className="muted small">
                Press Start first, then do what the task asks and submit your proof link.
              </p>
              <Button onClick={onStart} disabled={busy}>
                {busy ? 'Starting…' : 'Start task'}
              </Button>
            </>
          ) : (
            <form onSubmit={onSubmitProof}>
              <Field label="Proof link" hint="A link that proves you did the task (profile, post, screenshot link…).">
                <TextInput
                  type="url"
                  required
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder="https://…"
                />
              </Field>
              <Button tone="gold" block type="submit" disabled={busy}>
                {busy ? 'Submitting…' : 'Submit proof'}
              </Button>
            </form>
          )}
        </Card>
      )}
    </div>
  )
}
