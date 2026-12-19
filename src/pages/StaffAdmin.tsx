import { useEffect, useState, type FormEvent } from 'react'
import { supabase, errMsg, fnError } from '../lib/supabase'
import { useAuth } from '../auth'
import Loader from '../components/Loader'

interface StaffRow { id: string; full_name: string; email: string; role: 'pending' | 'lecturer' | 'admin'; created_at: string; invite_pending: boolean; email_confirmed: boolean }
interface Invite {
  id: string; code: string; note: string; created_at: string; expires_at: string
  used_by: string | null; used_at: string | null; revoked: boolean
}

const inviteUrl = (code: string) => `${window.location.origin}/join/${code}`
const resetUrl = (code: string) => `${window.location.origin}/reset/${code}`
const when = (iso: string) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function StaffAdmin() {
  const { session } = useAuth()
  const [staff, setStaff] = useState<StaffRow[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [loaded, setLoaded] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [fresh, setFresh] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  const [busy, setBusy] = useState('')
  const [invName, setInvName] = useState('')
  const [invEmail, setInvEmail] = useState('')
  const [sent, setSent] = useState('')
  const [reset, setReset] = useState<{ name: string; url: string } | null>(null)

  async function load() {
    const [s, i] = await Promise.all([
      supabase.rpc('list_staff'),
      supabase.from('staff_invites').select('id,code,note,created_at,expires_at,used_by,used_at,revoked').order('created_at', { ascending: false }).limit(50),
    ])
    if (s.error) setErr(errMsg(s.error))
    setStaff((s.data ?? []) as StaffRow[])
    setInvites((i.data ?? []) as Invite[])
    setLoaded(true)
  }
  useEffect(() => { load() }, [])

  async function act(key: string, fn: () => PromiseLike<{ error: unknown }>, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return
    setBusy(key); setErr('')
    const { error } = await fn()
    if (error) setErr(errMsg(error))
    await load(); setBusy('')
  }

  async function makeInvite(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy('invite')
    const { data, error } = await supabase.rpc('create_staff_invite', { p_note: note.trim() })
    setBusy('')
    if (error) return setErr(errMsg(error))
    setFresh(data as string); setNote(''); load()
  }

  async function emailInvite(e: FormEvent) {
    e.preventDefault(); setErr(''); setSent(''); setBusy('email')
    const { error } = await supabase.functions.invoke('invite-lecturer', { body: { full_name: invName.trim(), email: invEmail.trim() } })
    setBusy('')
    if (error) return setErr(await fnError(error))
    setSent(invEmail.trim()); setInvName(''); setInvEmail(''); load()
  }

  async function copyText(key: string, url: string) {
    try { await navigator.clipboard.writeText(url); setCopied(key); setTimeout(() => setCopied(''), 2000) }
    catch { prompt('Copy this link:', url) }
  }
  const copy = (code: string) => copyText(code, inviteUrl(code))

  function shareText(title: string, text: string) {
    if (navigator.share) navigator.share({ title, text }).catch(() => {})
    else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  }
  const share = (code: string) => shareText('Geo-Attendance invite',
    `You've been invited to Geo-Attendance as a Teaching Assistant. Open this link to create your account: ${inviteUrl(code)}`)

  async function makeReset(p: StaffRow) {
    if (!confirm(`Create a password reset link for ${p.full_name || p.email}? Only send it to them directly.`)) return
    setErr(''); setBusy('reset-' + p.id)
    const { data, error } = await supabase.rpc('create_password_reset', { p_user: p.id })
    setBusy('')
    if (error) return setErr(errMsg(error))
    setReset({ name: p.full_name || p.email, url: resetUrl(data as string) })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (!loaded) return <Loader label="Loading Teaching Assistants" />

  const pending = staff.filter((s) => s.role === 'pending')
  const active = staff.filter((s) => s.role !== 'pending')
  const now = Date.now()
  const openInvites = invites.filter((i) => !i.used_by && !i.revoked && new Date(i.expires_at).getTime() > now)
  const usedBy = (id: string | null) => staff.find((s) => s.id === id)?.full_name || 'someone'

  return (
    <div className="stack">
      <div>
        <h1>Teaching Assistants</h1>
        <p className="muted small" style={{ margin: '4px 0 0' }}>Invite Teaching Assistants by email or link, approve people who signed up themselves, or send a password reset link.</p>
      </div>
      {err && <div className="error">{err}</div>}
      {reset && (
        <section className="card stack" style={{ background: 'var(--tint)' }}>
          <div className="row" style={{ borderBottom: 0, padding: 0 }}>
            <h2 style={{ margin: 0 }}>Password reset link for {reset.name}</h2>
            <button className="linklike small" onClick={() => setReset(null)}>Close</button>
          </div>
          <div style={{ fontWeight: 700, wordBreak: 'break-all' }}>{reset.url}</div>
          <p className="small muted" style={{ margin: 0 }}>Works once, for 24 hours. Opening it lets them choose a new password and signs them in. Any older reset link for them has stopped working.</p>
          <div className="row" style={{ borderBottom: 0, padding: 0, justifyContent: 'flex-start' }}>
            <button className="primary" onClick={() => copyText('reset', reset.url)}>{copied === 'reset' ? 'Copied ✓' : 'Copy link'}</button>
            <button onClick={() => shareText('Geo-Attendance password reset', `Here's your Geo-Attendance password reset link. Open it to choose a new password (works once, for 24 hours): ${reset.url}`)}>Share…</button>
          </div>
        </section>
      )}

      <section className="card stack">
        <h2 style={{ margin: 0 }}>Invite a Teaching Assistant by email</h2>
        <p className="muted small" style={{ margin: 0 }}>They get an email with a link to choose their password, then they're in straight away. Sent from the app's email address.</p>
        <form onSubmit={emailInvite} className="stack">
          <div className="row" style={{ borderBottom: 0, padding: 0, flexWrap: 'wrap' }}>
            <input style={{ flex: '1 1 180px' }} placeholder="Full name, e.g. Dr Kwame Mensah" required minLength={3} maxLength={80}
              value={invName} onChange={(e) => setInvName(e.target.value)} />
            <input style={{ flex: '1 1 220px' }} type="email" placeholder="Their email" required maxLength={120}
              value={invEmail} onChange={(e) => setInvEmail(e.target.value)} />
            <button className="primary" disabled={busy === 'email'}>{busy === 'email' ? 'Sending…' : 'Send invite'}</button>
          </div>
        </form>
        {sent && <div className="pill ok" style={{ alignSelf: 'flex-start' }}>Invite sent to {sent} ✓</div>}
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>Or share an invite link</h2>
        <p className="muted small" style={{ margin: 0 }}>For sending on WhatsApp instead of email. Each link works once and expires after 7 days. Whoever opens it can create a Teaching Assistant account straight away, so send it only to the person it's for.</p>
        <form onSubmit={makeInvite} className="row" style={{ borderBottom: 0, padding: 0, flexWrap: 'wrap' }}>
          <input style={{ flex: '1 1 200px' }} placeholder="Who is it for? (optional, e.g. Dr Mensah)" maxLength={80}
            value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="primary" disabled={busy === 'invite'}>{busy === 'invite' ? 'Creating…' : 'Create invite link'}</button>
        </form>
        {fresh && (
          <div className="card" style={{ background: 'var(--tint)', boxShadow: 'none' }}>
            <div className="small muted">New invite link</div>
            <div style={{ fontWeight: 700, wordBreak: 'break-all', margin: '4px 0 10px' }}>{inviteUrl(fresh)}</div>
            <div className="row" style={{ borderBottom: 0, padding: 0, justifyContent: 'flex-start' }}>
              <button className="primary" onClick={() => copy(fresh)}>{copied === fresh ? 'Copied ✓' : 'Copy link'}</button>
              <button onClick={() => share(fresh)}>Share…</button>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <h2 style={{ margin: '0 0 4px' }}>Waiting for approval {pending.length > 0 && <span className="pill live">{pending.length}</span>}</h2>
        {pending.length === 0 && <p className="muted small">Nobody is waiting. People who sign up on the Teaching Assistant tab without an invite appear here.</p>}
        {pending.map((p) => (
          <div className="row" key={p.id} style={{ flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>{p.full_name || '(no name)'}</div>
              <div className="small muted" style={{ wordBreak: 'break-all' }}>{p.email} · signed up {when(p.created_at)}</div>
              {!p.email_confirmed && <div className="small" style={{ color: 'var(--danger)' }}>Email not confirmed yet</div>}
            </div>
            <div className="row" style={{ borderBottom: 0, padding: 0 }}>
              <button className="primary" disabled={!!busy} onClick={() => act(p.id, () => supabase.rpc('approve_staff', { p_user: p.id }))}>Approve</button>
              <button className="danger" disabled={!!busy}
                onClick={() => act(p.id, () => supabase.rpc('reject_staff', { p_user: p.id }), `Reject and delete the account for ${p.email}?`)}>Reject</button>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <h2 style={{ margin: '0 0 4px' }}>Teaching Assistants and admins</h2>
        {active.map((p) => (
          <div className="row" key={p.id} style={{ flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>{p.full_name || '(no name)'} {p.id === session?.user.id && <span className="small muted">(you)</span>}</div>
              <div className="small muted" style={{ wordBreak: 'break-all' }}>{p.email}{p.invite_pending && ' · invite emailed, not joined yet'}</div>
            </div>
            <div className="row" style={{ borderBottom: 0, padding: 0 }}>
              <span className={`pill ${p.role === 'admin' ? 'live' : p.invite_pending ? 'closed' : ''}`}>{p.role === 'admin' ? 'Admin' : p.invite_pending ? 'Invited' : 'TA'}</span>
              {p.invite_pending && (
                <button className="danger" disabled={!!busy}
                  onClick={() => act(p.id, () => supabase.rpc('cancel_email_invite', { p_user: p.id }), `Cancel the invite for ${p.email}? The link in their email will stop working.`)}>Cancel invite</button>
              )}
              {p.id !== session?.user.id && !p.invite_pending && (
                <button disabled={!!busy} onClick={() => makeReset(p)}>{busy === 'reset-' + p.id ? 'Creating…' : 'Reset password'}</button>
              )}
              {p.role === 'lecturer' && !p.invite_pending && (
                <button className="danger" disabled={!!busy}
                  onClick={() => act(p.id, () => supabase.rpc('remove_lecturer', { p_user: p.id }),
                    `Remove access for ${p.full_name || p.email}? Their courses stay, but they can't open them until you approve them again.`)}>Remove access</button>
              )}
            </div>
          </div>
        ))}
      </section>

      {invites.length > 0 && (
        <section className="card">
          <h2 style={{ margin: '0 0 4px' }}>Invite links</h2>
          {invites.map((i) => {
            const open = openInvites.includes(i)
            return (
              <div className="row" key={i.id} style={{ flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{i.note || 'Invite'}</div>
                  <div className="small muted">
                    {i.used_by ? `Used by ${usedBy(i.used_by)} · ${when(i.used_at!)}`
                      : i.revoked ? 'Cancelled'
                      : open ? `Expires ${when(i.expires_at)}` : 'Expired'}
                  </div>
                </div>
                {open && (
                  <div className="row" style={{ borderBottom: 0, padding: 0 }}>
                    <button onClick={() => copy(i.code)}>{copied === i.code ? 'Copied ✓' : 'Copy'}</button>
                    <button className="danger" disabled={!!busy}
                      onClick={() => act(i.id, () => supabase.rpc('revoke_staff_invite', { p_id: i.id }), 'Cancel this invite link?')}>Cancel</button>
                  </div>
                )}
              </div>
            )
          })}
        </section>
      )}
    </div>
  )
}
