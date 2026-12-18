import { useEffect, useState, type FormEvent } from 'react'
import { supabase, errMsg, fnError } from '../lib/supabase'
import Logo from '../components/Logo'
import Loader from '../components/Loader'

/** Opened from a one-time link the admin sends: /reset/<code>. */
export default function ResetPassword({ code }: { code: string }) {
  const [who, setWho] = useState<{ email: string; full_name: string } | null>(null)
  const [linkErr, setLinkErr] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    supabase.functions.invoke('staff-reset', { body: { code } }).then(async ({ data, error }) => {
      if (error) setLinkErr(await fnError(error))
      else setWho(data)
    })
  }, [code])

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('')
    if (password !== again) return setErr("The two passwords don't match")
    setBusy(true)
    try {
      const { data, error } = await supabase.functions.invoke('staff-reset', { body: { code, password } })
      if (error) throw new Error(await fnError(error))
      await supabase.auth.signOut().catch(() => {})
      const { error: sErr } = await supabase.auth.signInWithPassword({ email: data.email, password })
      if (sErr) throw sErr
      window.location.replace('/')
    } catch (e) {
      setErr(errMsg(e)); setBusy(false)
    }
  }

  if (!who && !linkErr) return <Loader full label="Checking your link" />

  return (
    <div className="center">
      <div className="card narrow stack" style={{ padding: 24 }}>
        <div className="stack" style={{ alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <Logo size="lg" />
          <h1>Set a new password</h1>
        </div>
        {linkErr ? (
          <>
            <div className="error">{linkErr}</div>
            <a className="linklike small" style={{ textAlign: 'center' }} href="/">Go to sign in</a>
          </>
        ) : (
          <form onSubmit={submit} className="stack">
            <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>
              {who!.full_name ? `${who!.full_name} · ` : ''}{who!.email}
            </p>
            <label>New password
              <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label>Type it again
              <input type="password" required minLength={8} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
            </label>
            <button className="primary big" disabled={busy}>{busy ? 'Saving…' : 'Save and sign in'}</button>
            {err && <div className="error">{err}</div>}
            <p className="small muted" style={{ margin: 0 }}>This link works once. Use at least 8 characters.</p>
          </form>
        )}
      </div>
    </div>
  )
}
