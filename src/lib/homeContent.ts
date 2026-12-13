// ---------------------------------------------------------------------------
// homeContent — Home banner slider + live message data (William 2026-12-13).
// Admin manages banners in home_banners and the live message in
// platform_settings (live_message / live_message_enabled). Everything is
// graceful: if migration 0016 has not run yet, Home simply hides both.
// ---------------------------------------------------------------------------
import { supabase } from './supabase'
import { fetchSettings, settingBool } from './data'

export interface HomeBanner {
  id: string
  title: string
  image_url: string
  link_url: string | null
  sort_order: number
  is_active: boolean
  created_at: string
}

export async function fetchHomeBanners(): Promise<HomeBanner[]> {
  const { data, error } = await supabase
    .from('home_banners')
    .select('id, title, image_url, link_url, sort_order, is_active, created_at')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error || !data) return []
  return (data as HomeBanner[]).filter((b) => !!b.image_url)
}

export async function fetchLiveMessage(): Promise<string> {
  const settings = await fetchSettings()
  if (!settingBool(settings, 'live_message_enabled', false)) return ''
  const v = settings['live_message']
  return typeof v === 'string' ? v.trim() : ''
}
