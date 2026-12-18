import { useState, type FormEvent } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth } from '../auth'
import Logo from '../components/Logo'

/**
 * Landing page for the invite email and the forgot-password email (/set-password).
 * The link in the email signs the person in; here they choose a password.
 */
export default function SetPassword() {
  const { session, profile } = useAuth()
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // Supabase puts link errors in the URL hash, e.g. #error=access_denied&error_description=...
  const hashErr = new URLSearchParams(window.location.hash.slice(1)).get('error_description')

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('')
    if (password !== again) return setErr("The two passwords don't match")
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    if (error) { setErr(errMsg(error)); setBusy(false); return }
    window.location.replace('/')
  }

  return (
    <div className="center">
      <div className="card narrow stack" style={{ padding: 24 }}>
        <div className="stack" style={{ alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <Logo size="lg" />
          <h1>Choose your password</h1>
        </div>
        {!session ? (
          <>
            <div className="error">{hashErr ? 'This email link has expired or was already used.' : 'Open this page from the link in your email.'} Ask for a new one, or use Forgot password? on the sign-in page.</div>
            <a className="linklike small" style={{ textAlign: 'center' }} href="/">Go to sign in</a>
          </>
        ) : (
          <form onSubmit={submit} className="stack">
            <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>
              {profile?.full_name ? `${profile.full_name} · ` : ''}{session.user.email}
            </p>
            <label>New password
              <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label>Type it again
              <input type="password" required minLength={8} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
            </label>
            <button className="primary big" disabled={busy}>{busy ? 'Saving…' : 'Save and continue'}</button>
            {err && <div className="error">{err}</div>}
            <p className="small muted" style={{ margin: 0 }}>Use at least 8 characters. You'll sign in with your email and this password from now on.</p>
          </form>
        )}
      </div>
    </div>
  )
}
