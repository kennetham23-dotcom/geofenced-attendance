import { useState, type FormEvent } from 'react'
import { supabase, errMsg } from '../lib/supabase'

export default function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [indexNo, setIndexNo] = useState('')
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
          options: { data: { full_name: fullName, index_number: indexNo }, emailRedirectTo: window.location.origin },
        })
        if (error) throw error
        if (!data.session) setMsg({ ok: true, text: 'Account created. Check your email to confirm, then sign in.' })
      }
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="center">
      <div className="card narrow">
        <div className="brand"><span className="pin">◉</span> Geo-Attendance</div>
        <p className="muted">Check in to class from where you're standing.</p>
        <div className="tabs">
          <button className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>Sign in</button>
          <button className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>Create account</button>
        </div>
        <form onSubmit={submit} className="stack">
          {mode === 'up' && (
            <>
              <label>Full name<input required value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
              <label>Student / staff ID <span className="muted">(optional)</span>
                <input value={indexNo} onChange={(e) => setIndexNo(e.target.value)} /></label>
            </>
          )}
          <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>Password<input type="password" required minLength={6} autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
          {msg && <div className={msg.ok ? 'ok' : 'error'}>{msg.text}</div>}
        </form>
      </div>
    </div>
  )
}
