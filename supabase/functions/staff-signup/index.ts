// Lecturer / staff sign-up.
//
// Creates a confirmed email+password account (no confirmation email is sent), then:
//  - with a valid invite code  -> role 'lecturer' straight away (the invite is used up)
//  - without one               -> role 'pending' until an admin approves it in the app
// The app then signs in with signInWithPassword as normal.
//
// Deployed with verify_jwt = false (the person isn't signed in yet); all checks happen here.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const BAD_INVITE = 'This invite link has expired or was already used. Ask the admin for a new one.'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })

  let body: { full_name?: string; email?: string; password?: string; invite?: string }
  try { body = await req.json() } catch { return reply(400, { error: 'Invalid request' }) }

  const fullName = String(body.full_name ?? '').trim().replace(/\s+/g, ' ')
  const email = String(body.email ?? '').trim().toLowerCase()
  const password = String(body.password ?? '')
  const invite = String(body.invite ?? '').trim()

  if (fullName.length < 3 || fullName.length > 80) return reply(400, { error: 'Enter your full name' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return reply(400, { error: 'Enter a valid email address' })
  if (email.endsWith('@students.geofenced-attendance.vercel.app')) return reply(400, { error: 'Enter a valid email address' })
  if (password.length < 8 || password.length > 72) return reply(400, { error: 'Use a password of at least 8 characters' })
  if (invite && !/^[A-Za-z0-9]{8,20}$/.test(invite)) return reply(400, { error: BAD_INVITE })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Claim the invite first so it can't be used twice at the same moment.
  let inviteId: string | null = null
  if (invite) {
    const { data, error } = await admin.from('staff_invites')
      .update({ claimed_at: new Date().toISOString() })
      .eq('code', invite).eq('revoked', false).is('used_by', null).is('claimed_at', null)
      .gt('expires_at', new Date().toISOString())
      .select('id').maybeSingle()
    if (error) return reply(500, { error: 'Server error, try again' })
    if (!data) return reply(400, { error: BAD_INVITE })
    inviteId = data.id
  }
  const releaseInvite = async () => {
    if (inviteId) await admin.from('staff_invites').update({ claimed_at: null }).eq('id', inviteId)
  }

  const { data: created, error: cErr } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: fullName },
  })
  if (cErr || !created.user) {
    await releaseInvite()
    const taken = /already|registered|exists/i.test(cErr?.message ?? '')
    return reply(taken ? 409 : 500, {
      error: taken ? 'An account with this email already exists. Sign in instead.' : 'Could not create your account, try again',
    })
  }

  if (inviteId) {
    const uid = created.user.id
    const { error: rErr } = await admin.from('profiles').update({ role: 'lecturer' }).eq('id', uid)
    if (rErr) {
      await admin.auth.admin.deleteUser(uid)
      await releaseInvite()
      return reply(500, { error: 'Could not create your account, try again' })
    }
    await admin.from('staff_invites').update({ used_by: uid, used_at: new Date().toISOString() }).eq('id', inviteId)
  }

  return reply(200, { role: inviteId ? 'lecturer' : 'pending' })
})
