// Student sign-in with index number only (no email/password).
//
// 1. The index number must be on public.student_roster.
// 2. The first phone that signs in with an index number is locked to it. Other phones are refused
//    until a lecturer resets the device. A phone already locked to one index number can't sign in
//    as another.
// 3. Returns a one-time token; the app exchanges it with supabase.auth.verifyOtp() for a normal
//    session. No email is ever sent.
//
// Deployed with verify_jwt = false (students aren't signed in yet); all checks happen here.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

// Synthetic login address; never used to send mail (generateLink doesn't send).
const loginEmail = (id: string) => `s${id.toLowerCase()}@students.geofenced-attendance.vercel.app`

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })

  let body: { student_id?: string; device_id?: string }
  try { body = await req.json() } catch { return reply(400, { error: 'Invalid request' }) }

  const id = String(body.student_id ?? '').trim()
  const device = String(body.device_id ?? '').trim()
  if (!/^[A-Za-z0-9-]{4,20}$/.test(id)) return reply(400, { error: 'Enter a valid index number' })
  if (device.length < 8 || device.length > 100) return reply(400, { error: 'Missing device ID. Reload the page and try again.' })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: student, error: rErr } = await admin
    .from('student_roster').select('student_id, full_name, active').eq('student_id', id).maybeSingle()
  if (rErr) return reply(500, { error: 'Server error, try again' })
  if (!student || !student.active) {
    return reply(404, { error: "That index number isn't on the class list. Check it, or ask your lecturer to add you." })
  }

  // is this phone already locked to a different student?
  const { data: other } = await admin
    .from('profiles').select('id').eq('device_id', device).neq('index_number', id).limit(1)
  if (other && other.length) {
    return reply(403, { error: 'This phone or browser is already linked to another index number. Each student must use their own phone.' })
  }

  const email = loginEmail(id)
  let { data: profile } = await admin.from('profiles').select('id, device_id').eq('index_number', id).maybeSingle()

  if (profile?.device_id && profile.device_id !== device) {
    return reply(403, { error: 'This index number is linked to a different phone or browser. Open the app in the same browser you first used (for example Safari, not a link inside WhatsApp). New phone? Ask your lecturer to reset your device.' })
  }

  if (!profile) {
    const { data: created, error: cErr } = await admin.auth.admin.createUser({
      email, email_confirm: true,
      user_metadata: { full_name: student.full_name, index_number: id },
    })
    if (cErr || !created.user) return reply(500, { error: 'Could not create your account, try again' })
    profile = { id: created.user.id, device_id: null }
  }

  // lock this index number to this phone on first sign-in
  if (!profile.device_id) {
    const { error: bErr } = await admin.from('profiles')
      .update({ device_id: device, device_bound_at: new Date().toISOString() })
      .eq('id', profile.id).is('device_id', null)
    if (bErr) return reply(500, { error: 'Server error, try again' })
  }

  const { data: link, error: lErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (lErr || !link.properties?.hashed_token) return reply(500, { error: 'Could not sign you in, try again' })

  return reply(200, { token_hash: link.properties.hashed_token, full_name: student.full_name })
})
