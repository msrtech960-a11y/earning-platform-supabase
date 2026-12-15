// ---------------------------------------------------------------------------
// PolicyPage — in-app policies (William 2026-12-14: policies live inside
// the app, opened from Account). Privacy / Terms / Refund & Withdrawal.
// ---------------------------------------------------------------------------
import { useLiveTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { fetchSettings } from '../lib/data'
import { DEFAULT_POLICIES, POLICY_KEYS, parsePolicy } from '../lib/policies'
import type { PolicyKind } from '../lib/policies'
import { FileText, RotateCcw, ShieldCheck } from 'lucide-react'
import { Card, Icon3D } from '../components/ui'

type Kind = PolicyKind

const META: Record<Kind, { title: string; icon: typeof ShieldCheck; tone: 'blue' | 'violet' | 'gold' }> = {
  privacy: { title: 'Privacy Policy', icon: ShieldCheck, tone: 'blue' },
  terms: { title: 'Terms of Service', icon: FileText, tone: 'violet' },
  refund: { title: 'Refund & Withdrawal Policy', icon: RotateCcw, tone: 'gold' },
}

export function PolicyPage() {
  const { kind } = useParams()
  const k: Kind = kind === 'terms' || kind === 'refund' ? kind : 'privacy'
  const meta = META[k]
  const [text, setText] = useState(DEFAULT_POLICIES[k])
  const liveTick = useLiveTick()
  useEffect(() => {
    setText(DEFAULT_POLICIES[k])
    let alive = true
    void fetchSettings().then((settings) => {
      const v = settings[POLICY_KEYS[k]]
      if (alive && typeof v === 'string' && v.trim()) setText(v)
    })
    return () => { alive = false }
  }, [k, liveTick])
  return (
    <div className="page">
      <div className="tabs">
        {(Object.keys(META) as Kind[]).map((key) => (
          <Link key={key} to={`/policy/${key}`} className={`tab${key === k ? ' active' : ''}`}>
            {META[key].title.replace(' Policy', '').replace(' of Service', '')}
          </Link>
        ))}
      </div>
      <Card className="mt">
        <h3 className="h-ico"><Icon3D icon={meta.icon} tone={meta.tone} size="sm" /> {meta.title}</h3>
        {parsePolicy(text).map((s) => (
          <div key={s.h} className="mt">
            <strong>{s.h}</strong>
            <p className="muted">{s.p}</p>
          </div>
        ))}
        <p className="small muted mt">TazUp · Last updated December 2026</p>
      </Card>
    </div>
  )
}
