// Staff password reset with a one-time link made by an admin (no email is sent).
//
// POST { code }            -> { email, full_name }   (checks the link, for the form)
// POST { code, password }  -> { email }              (sets the new password, uses up the link)
// The app then signs in with signInWithPassword.
//
// Deployed with verify_jwt = false (the person can't sign in yet); all checks happen here.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const BAD_LINK = 'This reset link has expired or was already used. Ask the admin for a new one.'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })

  let body: { code?: string; password?: string }
  try { body = await req.json() } catch { return reply(400, { error: 'Invalid request' }) }
  const code = String(body.code ?? '').trim()
  const password = body.password === undefined ? null : String(body.password)
  if (!/^[A-Za-z0-9]{12,24}$/.test(code)) return reply(400, { error: BAD_LINK })
  if (password !== null && (password.length < 8 || password.length > 72)) {
    return reply(400, { error: 'Use a password of at least 8 characters' })
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const now = new Date().toISOString()

  const { data: link, error } = await admin.from('password_resets')
    .select('id,user_id').eq('code', code).is('used_at', null).gt('expires_at', now).maybeSingle()
  if (error) return reply(500, { error: 'Server error, try again' })
  if (!link) return reply(400, { error: BAD_LINK })

  const { data: u, error: uErr } = await admin.auth.admin.getUserById(link.user_id)
  if (uErr || !u.user?.email) return reply(400, { error: BAD_LINK })
  const email = u.user.email

  if (password === null) {
    return reply(200, { email, full_name: String(u.user.user_metadata?.full_name ?? '') })
  }

  // Use up the link first so it can't be used twice at the same moment.
  const { data: used } = await admin.from('password_resets')
    .update({ used_at: now }).eq('id', link.id).is('used_at', null).select('id').maybeSingle()
  if (!used) return reply(400, { error: BAD_LINK })

  const { error: pErr } = await admin.auth.admin.updateUserById(link.user_id, { password })
  if (pErr) {
    await admin.from('password_resets').update({ used_at: null }).eq('id', link.id)
    return reply(500, { error: 'Could not change your password, try again' })
  }
  return reply(200, { email })
})
