import { createClient } from '@supabase/supabase-js'

// Pinned to the dedicated "geo-attendance" Supabase project. These values are public by design
// (row-level security protects the data). They are deliberately NOT read from env vars, so a
// hosting setting can't silently point the app at a different project's database.
const SUPABASE_URL = 'https://fuxlcxrouvaszqzcwpln.supabase.co'
const SUPABASE_KEY = 'sb_publishable_uxD_AvIJGzgv0MPHJAXNOw_k-SZ0u84'

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)

export type Role = 'student' | 'lecturer' | 'admin' | 'pending'

export interface Profile {
  id: string
  full_name: string
  index_number: string | null
  role: Role
  device_id: string | null
}

export interface Course {
  id: string
  code: string
  title: string
  lecturer_id: string
  join_code: string
}

export interface Session {
  id: string
  course_id: string
  title: string | null
  venue_name: string | null
  lat: number
  lng: number
  radius_m: number
  starts_at: string
  ends_at: string
  require_selfie: boolean
  require_code: boolean
  class_ends_at: string | null
  stay_check: boolean
}

export const SESSION_COLS =
  'id,course_id,title,venue_name,lat,lng,radius_m,starts_at,ends_at,require_selfie,require_code,class_ends_at,stay_check'

/** Supabase RPC errors carry the message raised in SQL — show it as-is. */
/** Read the friendly { error } message an edge function returns with a non-2xx status. */
export async function fnError(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response }).context
  const body = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null
  return body?.error ?? errMsg(error)
}

export function errMsg(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: string }).message)
  return String(e)
}

/** End-of-class check window: the last 10 minutes of the class (null if the session has none). */
export function stayWindow(s: Pick<Session, 'class_ends_at' | 'stay_check'>) {
  if (!s.stay_check || !s.class_ends_at) return null
  const closes = new Date(s.class_ends_at).getTime()
  return { opens: closes - 10 * 60000, closes }
}
