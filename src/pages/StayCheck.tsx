import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase, errMsg, SESSION_COLS, stayWindow, type Session } from '../lib/supabase'
import { bestFix, distanceM, type Fix } from '../lib/geo'
import { preloadFace } from '../lib/face'
import FaceCam, { type CamStep } from '../components/FaceCam'
import Verified from '../components/Verified'
import Loader from '../components/Loader'
import { Back, Check, Pin } from '../components/Icons'

const STEPS: CamStep[] = [{ label: 'Photo', say: 'Look straight at the camera', kind: 'front', capture: true }]

/** End-of-class check: the student confirms they're still in class (location + face) in the last 10 minutes. */
export default function StayCheck() {
  const { sessionId = '' } = useParams()
  const [s, setS] = useState<Session | null>(null)
  const [fix, setFix] = useState<Fix | null>(null)
  const [locErr, setLocErr] = useState('')
  const [locating, setLocating] = useState(false)
  const [camErr, setCamErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [celebrate, setCelebrate] = useState(false)
  const [err, setErr] = useState('')
  const [camKey, setCamKey] = useState(0)

  useEffect(() => {
    preloadFace()
    supabase.from('sessions').select(SESSION_COLS).eq('id', sessionId).maybeSingle()
      .then(({ data, error }) => (error || !data ? setErr(error ? errMsg(error) : 'Class not found') : setS(data as Session)))
  }, [sessionId])

  async function locate() {
    setLocating(true); setLocErr('')
    try { setFix(await bestFix()) } catch (e) { setLocErr(errMsg(e)) } finally { setLocating(false) }
  }
  useEffect(() => { if (s) locate() }, [s])

  async function confirm(face: number[]) {
    if (!s) return
    setBusy(true); setErr('')
    try {
      const f = fix ?? await bestFix()
      setFix(f)
      const { error } = await supabase.rpc('confirm_stay', { p_session_id: s.id, p_lat: f.lat, p_lng: f.lng, p_accuracy: f.accuracy, p_face: face })
      if (error) throw error
      setDone(true); setCelebrate(true)
    } catch (e) {
      setErr(errMsg(e)); setCamKey((k) => k + 1)
    } finally {
      setBusy(false)
    }
  }

  if (err && !s) return <div className="stack"><Link to="/" className="inline small"><Back size={16} /> Home</Link><div className="error">{err}</div></div>
  if (!s) return <Loader label="Loading the class" />
  if (done) return (
    <div className="card stack success-card">
      {celebrate && <Verified onDone={() => setCelebrate(false)} />}
      <div className="big-check"><Check size={40} /></div>
      <h1>Thanks, you're marked as stayed</h1>
      <p className="muted" style={{ margin: 0 }}>Your attendance for {s.title || 'this class'} is complete.</p>
      <Link className="btn primary big" to="/" style={{ alignSelf: 'stretch' }}>Done</Link>
    </div>
  )

  const win = stayWindow(s)
  const now = Date.now()
  const d = fix ? distanceM(fix, s) : null
  return (
    <div className="stack">
      <Link to="/" className="inline small"><Back size={16} /> Home</Link>
      <section className="hero">
        <span className="pill live" style={{ alignSelf: 'flex-start' }}>End-of-class check</span>
        <h1>Still in {s.title || 'class'}?</h1>
        <div className="sub">Confirm with a quick selfie while you're in {s.venue_name || 'the class area'}.{win && ` Closes at ${new Date(win.closes).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`}</div>
      </section>
      {win && now < win.opens && <div className="error">This check opens at {new Date(win.opens).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</div>}
      <div className="inline small" style={{ color: fix && d !== null && d <= s.radius_m ? 'var(--ok)' : 'var(--muted)' }}>
        <Pin size={16} />
        {locating ? 'Finding your location…' : fix ? `${Math.round(d!)} m from class · GPS ±${Math.round(fix.accuracy)} m` : 'Location needed'}
        {!locating && <button className="small-btn" onClick={locate}>Refresh</button>}
      </div>
      {locErr && <div className="error">{locErr}</div>}
      {!camErr && (
        <section className="card">
          <FaceCam key={camKey} steps={STEPS} step={busy ? 1 : 0} compact
            onShot={(_, shot) => confirm(shot.descriptor)}
            onUnavailable={(why) => setCamErr(why)} />
          {busy && <p className="small muted" style={{ textAlign: 'center', margin: '8px 0 0' }}>Confirming…</p>}
        </section>
      )}
      {camErr && <div className="error">{camErr}</div>}
      {err && <div className="error">{err}</div>}
    </div>
  )
}
