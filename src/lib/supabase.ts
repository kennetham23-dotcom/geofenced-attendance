import { createClient } from '@supabase/supabase-js'

// The URL and publishable key are public by design (row-level security protects the data),
// so they are built in as defaults. Env vars still override them, e.g. for a second project.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://fuxlcxrouvaszqzcwpln.supabase.co'
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_uxD_AvIJGzgv0MPHJAXNOw_k-SZ0u84'

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)

export type Role = 'student' | 'lecturer' | 'admin'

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
}

export const SESSION_COLS =
  'id,course_id,title,venue_name,lat,lng,radius_m,starts_at,ends_at,require_selfie,require_code'

/** Supabase RPC errors carry the message raised in SQL — show it as-is. */
export function errMsg(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: string }).message)
  return String(e)
}
