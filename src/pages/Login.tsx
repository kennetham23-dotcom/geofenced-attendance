import { useState, type FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase, errMsg, fnError } from '../lib/supabase'
import Logo from '../components/Logo'

export default function Login() {
  // Invite links look like /join/<code>; they open the staff sign-up form with the code filled in.
  const invite = useLocation().pathname.match(/^\/join\/([A-Za-z0-9]{8,20})\/?$/)?.[1] ?? ''
  const [who, setWho] = useState<'student' | 'staff'>(invite ? 'staff' : 'student')
  return (
    <div className="center">
      <div className="card narrow" style={{ padding: 24 }}>
        <div className="stack" style={{ alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <Logo size="lg" />
          <h1>Geo-Attendance</h1>
          <span className="pill live">University of Ghana, Legon</span>
          <p className="muted small" style={{ margin: 0 }}>Check in to class from where you're standing.</p>
        </div>
        <div className="tabs">
          <button className={who === 'student' ? 'on' : ''} onClick={() => setWho('student')}>Student</button>
          <button className={who === 'staff' ? 'on' : ''} onClick={() => setWho('staff')}>Lecturer / staff</button>
        </div>
        {who === 'student' ? <StudentLogin /> : <StaffLogin invite={invite} />}
      </div>
    </div>
  )
}

function StudentLogin() {
  const [id, setId] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      const { data, error } = await supabase.functions.invoke('student-login', {
        body: { student_id: id.trim() },
      })
      if (error) throw new Error(await fnError(error)) // friendly message from the function
      const { error: vErr } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'email' })
      if (vErr) throw vErr
    } catch (e) {
      setErr(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="stack">
      <label>Index number
        <input className="code-input id-input" inputMode="numeric" autoComplete="username" placeholder="8-digit index number" required
          value={id} onChange={(e) => setId(e.target.value.replace(/\s/g, ''))} />
      </label>
      <button className="primary big" disabled={busy || id.length < 4}>{busy ? 'Signing in…' : 'Continue'}</button>
      {err && <div className="error">{err}</div>}
      <p className="small muted">Works on any phone or browser. You'll confirm it's you with a selfie each time you check in.</p>
    </form>
  )
}

function StaffLogin({ invite }: { invite: string }) {
  const [mode, setMode] = useState<'in' | 'up'>(invite ? 'up' : 'in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [forgot, setForgot] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else {
        const { error } = await supabase.functions.invoke('staff-signup', {
          body: { full_name: fullName, email, password, invite: invite || undefined },
        })
        if (error) throw new Error(await fnError(error))
        const { error: sErr } = await supabase.auth.signInWithPassword({ email, password })
        if (sErr) throw sErr
        if (invite) window.history.replaceState(null, '', '/')
      }
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="stack">
      {invite && mode === 'up' && <div className="pill live" style={{ alignSelf: 'flex-start' }}>You've been invited as a lecturer</div>}
      {mode === 'up' && <label>Full name<input required value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>}
      <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password<input type="password" required minLength={mode === 'up' ? 8 : 6} autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
        value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <button className="primary big" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create staff account'}</button>
      {msg && <div className={msg.ok ? 'ok' : 'error'}>{msg.text}</div>}
      {mode === 'in' && (forgot
        ? <ForgotPassword email={email} />
        : <button type="button" className="linklike small" onClick={() => setForgot(true)}>Forgot password?</button>)}
      {mode === 'up' && !invite && <p className="small muted" style={{ margin: 0 }}>The admin approves new lecturer accounts before they can be used. Got an invite link? Open it instead and you're in straight away.</p>}
      <button type="button" className="linklike small" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
        {mode === 'in' ? 'New lecturer? Create a staff account' : 'Have an account? Sign in'}
      </button>
    </form>
  )
}

function ForgotPassword({ email: initial }: { email: string }) {
  const [email, setEmail] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState('')

  async function send() {
    setErr('')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr('Enter your email address first')
    setBusy(true)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/set-password` })
    setBusy(false)
    if (error) setErr(/rate limit/i.test(error.message) ? 'Too many emails were sent. Wait a few minutes and try again.' : errMsg(error))
    else setSent(true)
  }

  return (
    <div className="card stack" style={{ background: 'var(--tint)', boxShadow: 'none' }}>
      {sent ? (
        <p className="small" style={{ margin: 0 }}>If <b>{email.trim()}</b> has a staff account, we've emailed it a link to choose a new password. Check your inbox and spam folder. No email? Contact the Geo-Attendance admin for a reset link.</p>
      ) : (
        <>
          <p className="small" style={{ margin: 0 }}>We'll email you a link to choose a new password.</p>
          <input type="email" placeholder="Your staff email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="button" className="primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Email me a reset link'}</button>
          {err && <div className="error">{err}</div>}
        </>
      )}
    </div>
  )
}
