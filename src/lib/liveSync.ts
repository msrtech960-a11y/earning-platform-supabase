// ---------------------------------------------------------------------------
// Live sync (William, 2026-12-13): same account on two devices stays in
// sync — mode switch, task/video completion and balance changes on one
// device appear on the other without reload, and nothing can be claimed
// twice (DB unique constraints + refreshed UI state).
//
// AuthProvider owns ONE Supabase Realtime channel per signed-in user
// (profiles / wallets / task_submissions / video_campaign_submissions,
// filtered to the user). Every change dispatches a window event; pages
// use useLiveTick() as an effect dependency to reload their data.
// Fallback: if Realtime is unavailable (publication not enabled yet),
// a 15s poll still refreshes profile + pages. Enable instant sync by
// running supabase/migrations/0014_realtime_publication.sql.
// Payment/deposit logic is untouched.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export const LIVE_SYNC_EVENT = 'tazup:live-sync'

export function emitLiveSync() {
  window.dispatchEvent(new Event(LIVE_SYNC_EVENT))
}

/** Tick that increments on any live-sync event + every 15s (poll fallback).
 *  Add it to a data-loading effect's deps to keep the page live. */
/** Realtime-event-only tick (no poll) — for admin/form pages. */
export function useRealtimeTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const bump = () => setTick((t) => t + 1)
    window.addEventListener(LIVE_SYNC_EVENT, bump)
    return () => window.removeEventListener(LIVE_SYNC_EVENT, bump)
  }, [])
  return tick
}

export function useLiveTick(pollMs = 15000): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const bump = () => setTick((t) => t + 1)
    window.addEventListener(LIVE_SYNC_EVENT, bump)
    const timer = window.setInterval(bump, pollMs)
    return () => {
      window.removeEventListener(LIVE_SYNC_EVENT, bump)
      window.clearInterval(timer)
    }
  }, [pollMs])
  return tick
}

/** Subscribe to this user's rows. onProfile fires with the fresh profile
 *  row when profiles changes (mode switch on another device etc.). */
export function subscribeLiveSync(
  userId: string,
  onProfile: (row: Record<string, unknown>) => void,
): () => void {
  const channel = supabase
    .channel(`live-sync-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
      (payload) => {
        if (payload.new && typeof payload.new === 'object') {
          onProfile(payload.new as Record<string, unknown>)
        }
        emitLiveSync()
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'wallets', filter: `user_id=eq.${userId}` },
      () => emitLiveSync(),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'task_submissions', filter: `user_id=eq.${userId}` },
      () => emitLiveSync(),
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'video_campaign_submissions',
        filter: `worker_id=eq.${userId}`,
      },
      () => emitLiveSync(),
    )
    // Full live sync (William 2026-12-15): admin changes + publisher posts
    // appear to everyone without refresh. RLS limits what each user sees.
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'video_campaigns' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'home_banners' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_settings' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ad_packages' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ad_requests' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'levels' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_methods' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'withdrawal_methods' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'deposits' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'withdrawals' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'wallet_transactions' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'boosts' }, () => emitLiveSync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, () => emitLiveSync())
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}
