// ---------------------------------------------------------------------------
// TaskDetailPage — /tasks/:id: details, Start + proof submission for
// non-creators; creators see a notice and no form.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { showInterstitialAd } from '../services/admob.service'
import { ProofThumbs } from '../components/ProofImageViewer'
import { ActionBadges, VpnBadge, compressProof } from '../components/VideoCampaigns'
import { taskCategory } from './CreateTaskPage'
import { Check, ImagePlus, ShieldCheck } from 'lucide-react'
import { PublisherProfileCard } from '../components/PublisherProfile'
import type { Task, TaskSubmission } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  formatTaka,
  Notice,
  PageHead,
  Spinner,
  Icon3D,
  statusBadge,
} from '../components/ui'

export function TaskDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const [task, setTask] = useState<Task | null>(null)
  const [submission, setSubmission] = useState<TaskSubmission | null>(null)
  const [started, setStarted] = useState(false)
  const [files, setFiles] = useState<(File | null)[]>([])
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
      else {
        const t = tRes.data as Task
        setTask(t)
        const n = Math.min(5, Math.max(1, t.proof_images ?? 1))
        setFiles(Array.from({ length: n }, () => null))
      }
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

  const proofCount = Math.min(5, Math.max(1, task.proof_images ?? 1))

  const onSubmitProof = async () => {
    if (!user) return
    if (files.length !== proofCount || files.some((f) => !f)) {
      setError(`Upload exactly ${proofCount} proof ${proofCount === 1 ? 'image' : 'images'} to submit.`)
      return
    }
    setError('')
    setMsg('')
    setBusy(true)
    const urls: string[] = []
    for (let i = 0; i < files.length; i++) {
      const file = await compressProof(files[i] as File)
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
      const path = `${user.id}/task-${task.id}-${i + 1}-${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage.from('proof-images').upload(path, file, {
        contentType: file.type || 'image/jpeg', upsert: false,
      })
      if (upErr) { setBusy(false); setError(`Proof image ${i + 1} upload failed: ${upErr.message}`); return }
      urls.push(supabase.storage.from('proof-images').getPublicUrl(path).data.publicUrl)
    }
    let ins = await supabase
      .from('task_submissions')
      .insert({
        task_id: task.id,
        user_id: user.id,
        status: 'pending',
        proof_url: urls[0],
        proof_urls: urls,
      })
      .select()
      .single()
    // Before migration 0042 proof_urls does not exist yet.
    if (ins.error && /proof_urls|schema cache|column/i.test(ins.error.message)) {
      ins = await supabase
        .from('task_submissions')
        .insert({ task_id: task.id, user_id: user.id, status: 'pending', proof_url: urls[0] })
        .select()
        .single()
    }
    setBusy(false)
    if (ins.error) {
      if (ins.error.code === '23505') setError('You have already submitted proof for this task.')
      else setError(ins.error.message)
      return
    }
    setSubmission(ins.data as TaskSubmission)
    setMsg('Proof submitted! The publisher will review it — you get paid on approval.')
    showInterstitialAd()
  }

  return (
    <div className="page">
      <PageHead title={task.title} sub={formatTaka(reward) + ' reward'} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <Card>
        <div className="vc-job-top">
          <span className="vc-job-logo">{(() => { const C = taskCategory(task.platform ?? task.type); return <Icon3D icon={C.icon} tone={C.tone} size="lg" /> })()}</span>
          <div className="vc-job-main">
            <div className="vc-detail-title">{task.title}</div>
            <div className="vc-job-reward">{formatTaka(reward)}</div>
            <div className="vc-job-meta">{taskCategory(task.platform ?? task.type).name}{task.quantity ? ` · ${Math.max(0, task.quantity - (task.completed_count ?? 0))} slots left` : ''} · {proofCount} proof image{proofCount === 1 ? '' : 's'}</div>
          </div>
          {statusBadge(task.status)}
        </div>
        <div className="vc-job-chips">
          <VpnBadge required={task.vpn_required ?? task.proxy} note={task.vpn_note} />
          <ActionBadges actions={task.required_actions} />
        </div>
        {task.image_url ? (
          <img className="vc-detail-image" src={task.image_url} alt={task.title} loading="lazy" />
        ) : null}
        {task.description ? <div className="vc-desc-box"><p className="vc-description-text">{task.description}</p></div> : null}
        <div className={task.vpn_required ? 'vc-vpn-note vc-vpn-note-on' : 'vc-vpn-note'}>
          <ShieldCheck size={16} strokeWidth={2.4} />
          <span>{task.vpn_required
            ? <>VPN <strong>required</strong>{task.vpn_note ? <> — {task.vpn_note}</> : null}</>
            : <>VPN <strong>not required</strong></>}</span>
        </div>
        {task.url ? (
          <Button tone="navy" block onClick={() => window.open(task.url as string, '_blank', 'noopener,noreferrer')}>
            Open link
          </Button>
        ) : (
          <p className="small muted">No link for this task — search <strong>“{task.title}”</strong> yourself and follow the publisher description above.</p>
        )}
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
          {submission.proof_urls?.length ? (
            <ProofThumbs urls={submission.proof_urls} />
          ) : submission.proof_url ? (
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
          ) : submission.status === 'approved' ? (
            <p className="small muted">Proof deleted after approval</p>
          ) : null}
          {submission.status === 'approved' ? (
            <Notice tone="ok">Approved — {formatTaka(reward)} paid to your Earning balance.</Notice>
          ) : submission.status === 'rejected' ? (
            <Notice tone="error">Rejected by the publisher.</Notice>
          ) : (
            <Notice tone="info">Pending review by the publisher.</Notice>
          )}
        </Card>
      ) : (
        <Card className="mt">
          <h3 className="h-ico"><Icon3D icon={ImagePlus} tone="violet" size="sm" /> Complete this task</h3>
          {task.status !== 'active' ? (
            <Notice tone="warn">This task is not active right now, so submissions are closed.</Notice>
          ) : !started ? (
            <>
              <p className="muted small">
                Press Start first, then do what the task asks and upload your proof screenshots.
              </p>
              <Button onClick={onStart} disabled={busy}>
                {busy ? 'Starting…' : 'Start task'}
              </Button>
            </>
          ) : (
            <div className="proof-upload-box">
              <p className="small muted">
                Upload exactly {proofCount} proof {proofCount === 1 ? 'image' : 'images'}.
                Submit unlocks when {proofCount === 1 ? 'the image is' : 'all images are'} added.
              </p>
              <div className="proof-slots">
                {files.map((file, i) => (
                  <label key={i} className="proof-slot vc-proof-slot">
                    {file ? <img src={URL.createObjectURL(file)} alt={`Proof ${i + 1} preview`} />
                      : <span className="proof-slot-empty"><ImagePlus size={22} strokeWidth={2.2} />Image {i + 1}</span>}
                    <input type="file" accept="image/*" hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null
                        setFiles((prev) => prev.map((x, j) => (j === i ? f : x)))
                      }} />
                  </label>
                ))}
              </div>
              <Button tone="green" block disabled={busy || files.some((f) => !f)} onClick={() => void onSubmitProof()}>
                {busy ? 'Submitting…'
                  : files.some((f) => !f)
                    ? `Add ${files.filter((f) => !f).length} more image${files.filter((f) => !f).length === 1 ? '' : 's'}`
                    : <><Check size={16} className="inline-ico" /> Submit proof &amp; earn {formatTaka(reward)}</>}
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
