import { useState, type FormEvent } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { getDeviceId } from '../lib/device'
import Logo from '../components/Logo'

export default function Login() {
  const [who, setWho] = useState<'student' | 'staff'>('student')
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
        {who === 'student' ? <StudentLogin /> : <StaffLogin />}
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
        body: { student_id: id.trim(), device_id: getDeviceId() },
      })
      if (error) {
        // the function returns a friendly message in the JSON body
        const ctx = (error as { context?: Response }).context
        const body = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null
        throw new Error(body?.error ?? errMsg(error))
      }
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
      <p className="small muted">Use your own phone, and always open the app in the same browser. Your index number gets linked to it the first time you sign in.</p>
    </form>
  )
}

function StaffLogin() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({
          email, password,
          options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin },
        })
        if (error) throw error
        if (!data.session) setMsg({ ok: true, text: 'Account created. Confirm your email, then ask the admin to give you lecturer access.' })
      }
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="stack">
      {mode === 'up' && <label>Full name<input required value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>}
      <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password<input type="password" required minLength={6} autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
        value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <button className="primary big" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create staff account'}</button>
      {msg && <div className={msg.ok ? 'ok' : 'error'}>{msg.text}</div>}
      <button type="button" className="linklike small" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
        {mode === 'in' ? 'New lecturer? Create a staff account' : 'Have an account? Sign in'}
      </button>
    </form>
  )
}
