// Admin-only: email a lecturer an invite. The email (sent by Supabase Auth through the project's
// SMTP settings) has a link that signs them in on /set-password, where they choose a password.
// The account is a lecturer straight away.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const APP_URL = 'https://geofenced-attendance.vercel.app'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Caller must be a signed-in admin.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: caller } = await admin.auth.getUser(token)
  if (!caller?.user) return reply(401, { error: 'Please sign in again' })
  const { data: me } = await admin.from('profiles').select('role').eq('id', caller.user.id).maybeSingle()
  if (me?.role !== 'admin') return reply(403, { error: 'Only admins can invite lecturers' })

  let body: { email?: string; full_name?: string }
  try { body = await req.json() } catch { return reply(400, { error: 'Invalid request' }) }
  const email = String(body.email ?? '').trim().toLowerCase()
  const fullName = String(body.full_name ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120 || email.endsWith('@students.geofenced-attendance.vercel.app')) {
    return reply(400, { error: 'Enter a valid email address' })
  }

  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName },
    redirectTo: `${APP_URL}/set-password`,
  })
  if (error || !data.user) {
    const msg = error?.message ?? ''
    if (/already|registered|exists/i.test(msg)) return reply(409, { error: 'That email already has an account. If they forgot the password, use Reset password.' })
    if (/rate limit/i.test(msg)) return reply(429, { error: 'Too many emails sent in the last hour. Try again later.' })
    return reply(500, { error: `Could not send the invite email (${msg || 'unknown error'}). Check the email settings in Supabase.` })
  }

  await admin.from('profiles').update({ role: 'lecturer', full_name: fullName }).eq('id', data.user.id)
  return reply(200, { ok: true })
})
