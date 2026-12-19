import { useState, type FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase, errMsg, fnError } from '../lib/supabase'
import Logo from '../components/Logo'
import { isInstalled } from '../lib/install'
import { clockSkew, clockSkewMessage } from '../lib/clock'

export default function Login() {
  // Invite links look like /join/<code>; they open the staff sign-up form with the code filled in.
  const invite = useLocation().pathname.match(/^\/join\/([A-Za-z0-9]{8,20})\/?$/)?.[1] ?? ''
  const [who, setWho] = useState<'student' | 'staff'>(invite ? 'staff' : 'student')
  const skew = clockSkew()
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
          <button className={who === 'staff' ? 'on' : ''} onClick={() => setWho('staff')}>Teaching Assistant</button>
        </div>
        {skew !== null && <div className="error small" style={{ marginBottom: 12 }}>{clockSkewMessage(skew)}</div>}
        {who === 'student' ? <StudentLogin /> : <StaffLogin invite={invite} />}
        {!isInstalled() && (
          <a href="/install" className="install-cta">
            <img src="/icon-192.png" width="36" height="36" alt="" />
            <span><b>Get the app</b><br /><span className="muted">Add Geo-Attend to your Home Screen or desktop</span></span>
          </a>
        )}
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
  const [checkEmail, setCheckEmail] = useState('')
  const [unconfirmed, setUnconfirmed] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null); setUnconfirmed(false)
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error && /not confirmed/i.test(error.message)) {
          setUnconfirmed(true)
          throw new Error("You haven't confirmed your email yet. Tap the link we emailed you, or send it again below.")
        }
        if (error) throw error
      } else if (!invite) {
        // Self sign-up: Supabase emails a confirmation link; the account then waits for admin approval.
        if (fullName.trim().length < 3) throw new Error('Enter your full name')
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(), password,
          options: { data: { full_name: fullName.trim() }, emailRedirectTo: `${window.location.origin}/` },
        })
        if (error) throw error
        // Supabase hides existing accounts: it "succeeds" without sending anything and returns no identities.
        if (data.user && (data.user.identities?.length ?? 0) === 0) {
          throw new Error('An account with this email already exists. Sign in instead, or use Forgot password? if you need a new password.')
        }
        if (!data.session) setCheckEmail(email.trim())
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

  async function resend(to: string) {
    setBusy(true); setMsg(null)
    const { error } = await supabase.auth.resend({ type: 'signup', email: to, options: { emailRedirectTo: `${window.location.origin}/` } })
    setBusy(false)
    setMsg(error
      ? { ok: false, text: /rate limit|seconds/i.test(error.message) ? 'Please wait a minute before sending another email.' : errMsg(error) }
      : { ok: true, text: `Sent again to ${to}. Check your inbox and spam folder.` })
  }

  if (checkEmail) return (
    <div className="stack" style={{ textAlign: 'center' }}>
      <h2 style={{ margin: 0 }}>Check your email</h2>
      <p className="small" style={{ margin: 0 }}>We sent a confirmation link to <b>{checkEmail}</b>. Tap it to confirm your email and continue. Then the admin approves your teaching assistant account.</p>
      <p className="small muted" style={{ margin: 0 }}>Can't find it? Check your spam or promotions folder.</p>
      <button className="primary" disabled={busy} onClick={() => resend(checkEmail)}>{busy ? 'Sending…' : 'Send the email again'}</button>
      {msg && <div className={msg.ok ? 'ok small' : 'error'}>{msg.text}</div>}
      <button className="linklike small" onClick={() => { setCheckEmail(''); setMode('in'); setMsg(null) }}>Back to sign in</button>
    </div>
  )

  return (
    <form onSubmit={submit} className="stack">
      {invite && mode === 'up' && <div className="pill live" style={{ alignSelf: 'flex-start' }}>You've been invited as a teaching assistant</div>}
      {mode === 'up' && <label>Full name<input required value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>}
      <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password<input type="password" required minLength={mode === 'up' ? 8 : 6} autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
        value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <button className="primary big" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
      {msg && <div className={msg.ok ? 'ok' : 'error'}>{msg.text}</div>}
      {unconfirmed && <button type="button" className="primary" disabled={busy} onClick={() => resend(email.trim())}>Send the confirmation email again</button>}
      {mode === 'in' && (forgot
        ? <ForgotPassword email={email} />
        : <button type="button" className="linklike small" onClick={() => setForgot(true)}>Forgot password?</button>)}
      {mode === 'up' && !invite && <p className="small muted" style={{ margin: 0 }}>We'll email you a link to confirm your address, then the admin approves your teaching assistant account. Got an invite link? Open it instead and you're in straight away.</p>}
      <button type="button" className="linklike small" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
        {mode === 'in' ? 'New teaching assistant? Create an account' : 'Have an account? Sign in'}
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
        <p className="small" style={{ margin: 0 }}>If <b>{email.trim()}</b> has a teaching assistant account, we've emailed it a link to choose a new password. Check your inbox and spam folder. No email? Contact the Geo-Attendance admin for a reset link.</p>
      ) : (
        <>
          <p className="small" style={{ margin: 0 }}>We'll email you a link to choose a new password.</p>
          <input type="email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="button" className="primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Email me a reset link'}</button>
          {err && <div className="error">{err}</div>}
        </>
      )}
    </div>
  )
}
