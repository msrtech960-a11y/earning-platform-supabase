// Levels — admin-managed member levels with one-time rewards (0020).
import { supabase } from './supabase'

export interface LevelRow {
  id: string
  name: string
  emoji: string
  threshold: number
  reward: number
  sort_order: number
  is_active: boolean
}

export const DEFAULT_LEVELS: Omit<LevelRow, 'id'>[] = [
  { name: 'Starter', emoji: '🌱', threshold: 0, reward: 0, sort_order: 0, is_active: true },
  { name: 'Bronze', emoji: '🥉', threshold: 100, reward: 0, sort_order: 1, is_active: true },
  { name: 'Silver', emoji: '🥈', threshold: 500, reward: 0, sort_order: 2, is_active: true },
  { name: 'Gold', emoji: '🥇', threshold: 2000, reward: 0, sort_order: 3, is_active: true },
  { name: 'Diamond', emoji: '💎', threshold: 10000, reward: 0, sort_order: 4, is_active: true },
  { name: 'Legend', emoji: '👑', threshold: 50000, reward: 0, sort_order: 5, is_active: true },
]

export async function fetchLevels(): Promise<LevelRow[]> {
  const { data, error } = await supabase
    .from('levels')
    .select('id, name, emoji, threshold, reward, sort_order, is_active')
    .eq('is_active', true)
    .order('threshold', { ascending: true })
    .order('sort_order', { ascending: true })
  if (error || !data || data.length === 0) {
    return DEFAULT_LEVELS.map((l, i) => ({ ...l, id: `default-${i}` }))
  }
  return (data as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    emoji: String(r.emoji ?? '⭐'),
    threshold: Number(r.threshold ?? 0),
    reward: Number(r.reward ?? 0),
    sort_order: Number(r.sort_order ?? 0),
    is_active: Boolean(r.is_active),
  }))
}

export interface ClaimedLevel {
  level: string
  emoji: string
  reward: number
}

/** Auto-claim any reached level rewards. Safe to call on every load. */
export async function claimLevelRewards(): Promise<ClaimedLevel[]> {
  const { data, error } = await supabase.rpc('claim_level_rewards')
  if (error || !data) return []
  const res = data as { ok?: boolean; claimed?: ClaimedLevel[] }
  return res.ok && Array.isArray(res.claimed) ? res.claimed : []
}
