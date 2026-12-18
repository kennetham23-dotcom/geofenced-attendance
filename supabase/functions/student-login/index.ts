// Student sign-in with index number only (no email/password), from any browser or device.
//
// 1. The index number must be on public.student_roster.
// 2. Returns a one-time token; the app exchanges it with supabase.auth.verifyOtp() for a normal
//    session. No email is ever sent.
// Identity is proven at check-in instead: every check-in needs a selfie that must match the
// student's enrolled reference faces (public.face_refs, checked in public.check_in).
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

  let body: { student_id?: string }
  try { body = await req.json() } catch { return reply(400, { error: 'Invalid request' }) }

  const id = String(body.student_id ?? '').trim()
  if (!/^[A-Za-z0-9-]{4,20}$/.test(id)) return reply(400, { error: 'Enter a valid index number' })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: student, error: rErr } = await admin
    .from('student_roster').select('student_id, full_name, active').eq('student_id', id).maybeSingle()
  if (rErr) return reply(500, { error: 'Server error, try again' })
  if (!student || !student.active) {
    return reply(404, { error: "That index number isn't on the class list. Check it, or ask your lecturer to add you." })
  }

  const email = loginEmail(id)
  const { data: profile } = await admin.from('profiles').select('id').eq('index_number', id).maybeSingle()
  if (!profile) {
    const { error: cErr } = await admin.auth.admin.createUser({
      email, email_confirm: true,
      user_metadata: { full_name: student.full_name, index_number: id },
    })
    if (cErr) return reply(500, { error: 'Could not create your account, try again' })
  }

  const { data: link, error: lErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (lErr || !link.properties?.hashed_token) return reply(500, { error: 'Could not sign you in, try again' })

  return reply(200, { token_hash: link.properties.hashed_token, full_name: student.full_name })
})
