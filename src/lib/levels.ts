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
  { name: 'Starter', emoji: 'icon:trophy', threshold: 125, reward: 2.5, sort_order: 0, is_active: true },
  { name: 'Bronze', emoji: 'icon:bronze-medal', threshold: 250, reward: 5, sort_order: 1, is_active: true },
  { name: 'Silver', emoji: 'icon:silver-medal', threshold: 500, reward: 10, sort_order: 2, is_active: true },
  { name: 'Gold', emoji: 'icon:gold-medal', threshold: 2000, reward: 40, sort_order: 3, is_active: true },
  { name: 'Diamond', emoji: 'icon:gem', threshold: 10000, reward: 200, sort_order: 4, is_active: true },
  { name: 'Legend', emoji: 'icon:crown', threshold: 50000, reward: 1000, sort_order: 5, is_active: true },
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
    emoji: String(r.emoji ?? 'icon:trophy'),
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

export interface LevelPreset { name: string; icon: string; threshold: number; reward: number }

/** Beautiful preset level names — click to pick in Admin, editable after. */
export const LEVEL_PRESETS: LevelPreset[] = [
  { name: 'Starter', icon: 'icon:trophy', threshold: 125, reward: 2.5 },
  { name: 'Rising Star', icon: 'icon:star', threshold: 50, reward: 2 },
  { name: 'Bronze', icon: 'icon:bronze-medal', threshold: 100, reward: 5 },
  { name: 'Silver', icon: 'icon:silver-medal', threshold: 500, reward: 10 },
  { name: 'Gold', icon: 'icon:gold-medal', threshold: 2000, reward: 25 },
  { name: 'Platinum', icon: 'icon:shield', threshold: 5000, reward: 50 },
  { name: 'Diamond', icon: 'icon:gem', threshold: 10000, reward: 100 },
  { name: 'Elite', icon: 'icon:flame', threshold: 15000, reward: 150 },
  { name: 'Master', icon: 'icon:laurel', threshold: 20000, reward: 200 },
  { name: 'Grandmaster', icon: 'icon:trophy', threshold: 30000, reward: 300 },
  { name: 'Champion', icon: 'icon:champion', threshold: 40000, reward: 400 },
  { name: 'Legend', icon: 'icon:crown', threshold: 50000, reward: 500 },
  { name: 'Royal', icon: 'icon:royal', threshold: 75000, reward: 750 },
  { name: 'Ultimate', icon: 'icon:rocket', threshold: 100000, reward: 1000 },
]

/** Level ids this user has already completed/claimed (sequential order). */
export async function fetchClaimedLevelIds(userId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('user_level_rewards')
    .select('level_id')
    .eq('user_id', userId)
  if (error || !data) return []
  return (data as { level_id: string }[]).map((r) => String(r.level_id))
}
