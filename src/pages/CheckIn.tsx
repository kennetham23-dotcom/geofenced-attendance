import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { supabase, errMsg, SESSION_COLS, type Session } from '../lib/supabase'
import { bestFix, compressImage, distanceM, type Fix } from '../lib/geo'
import { getDeviceId } from '../lib/device'
import { useAuth } from '../auth'
import MapPicker from '../components/MapPicker'

export default function CheckIn() {
  const { sessionId = '' } = useParams()
  const [params] = useSearchParams()
  const { session: auth } = useAuth()
  const [s, setS] = useState<Session | null>(null)
  const [loadErr, setLoadErr] = useState('')
  const [code, setCode] = useState(params.get('c') ?? '')
  const [fix, setFix] = useState<Fix | null>(null)
  const [locating, setLocating] = useState(false)
  const [locErr, setLocErr] = useState('')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    supabase.from('sessions').select(SESSION_COLS).eq('id', sessionId).maybeSingle().then(({ data, error }) => {
      if (error) setLoadErr(errMsg(error))
      else if (!data) setLoadErr("Session not found, or you haven't joined this course yet. Join it with the course code from your lecturer.")
      else setS(data as Session)
    })
  }, [sessionId])

  async function locate() {
    setLocating(true); setLocErr('')
    try { setFix(await bestFix()) } catch (e) { setLocErr(errMsg(e)) } finally { setLocating(false) }
  }
  useEffect(() => { if (s) locate() }, [s])

  async function onPhoto(f: File | undefined) {
    if (!f) return
    const b = await compressImage(f)
    setPhoto(b)
    setPreview(URL.createObjectURL(b))
  }

  async function submit() {
    if (!s || !fix || !auth) return
    setBusy(true); setResult(null)
    try {
      let path: string | null = null
      if (s.require_selfie) {
        if (!photo) throw new Error('Take a selfie first')
        path = `${auth.user.id}/${s.id}.jpg`
        const up = await supabase.storage.from('selfies').upload(path, photo, { contentType: 'image/jpeg', upsert: true })
        if (up.error) throw up.error
      }
      const { data, error } = await supabase.rpc('check_in', {
        p_session_id: s.id, p_lat: fix.lat, p_lng: fix.lng, p_accuracy: fix.accuracy,
        p_device_id: getDeviceId(), p_code: s.require_code ? code.trim() : null, p_selfie_path: path,
      })
      if (error) throw error
      const r = data as { distance_m: number; checked_in_at: string }
      setResult({ ok: true, text: `You're marked present at ${new Date(r.checked_in_at).toLocaleTimeString()} (${r.distance_m} m from class).` })
    } catch (e) {
      setResult({ ok: false, text: errMsg(e) })
    } finally {
      setBusy(false)
    }
  }

  if (loadErr) return <div className="card stack"><div className="error">{loadErr}</div><Link to="/">← Home</Link></div>
  if (!s) return <p className="muted">Loading…</p>

  if (result?.ok) return (
    <div className="card stack success-card">
      <div className="big-check">✓</div>
      <h2>Checked in</h2>
      <p>{result.text}</p>
      <Link className="btn" to="/">Done</Link>
    </div>
  )

  const now = Date.now()
  const notOpen = now < new Date(s.starts_at).getTime()
  const closed = now > new Date(s.ends_at).getTime()
  const d = fix ? distanceM(fix, s) : null
  const inside = d !== null && d <= s.radius_m
  const ready = !!fix && (!s.require_code || code.trim().length === 6) && (!s.require_selfie || !!photo)

  return (
    <div className="stack">
      <Link to="/" className="small">← Home</Link>
      <h1>{s.title || 'Class check-in'}</h1>
      <p className="muted">{s.venue_name || 'Class location'} · within {s.radius_m} m</p>
      {(notOpen || closed) && <div className="error">{notOpen ? 'Check-in has not opened yet.' : 'Check-in for this session has closed.'}</div>}

      <section className="card step">
        <h3><span className="n">1</span> Your location</h3>
        {locating && <p className="muted">Getting a precise GPS fix… (stay still, near a window helps)</p>}
        {locErr && <div className="error">{locErr}</div>}
        {fix && (
          <p className={inside ? 'ok' : 'error'}>
            {inside ? '✓ You are inside the class area' : '✗ You appear to be outside the class area'} — {Math.round(d!)} m away, GPS ±{Math.round(fix.accuracy)} m
          </p>
        )}
        <MapPicker value={{ lat: s.lat, lng: s.lng }} radius={s.radius_m} me={fix} height={240} />
        <p className="small muted">Green circle: class area. Blue dot: you.</p>
        <button onClick={locate} disabled={locating}>{fix ? 'Refresh location' : 'Get location'}</button>
      </section>

      {s.require_code && (
        <section className="card step">
          <h3><span className="n">2</span> Class code</h3>
          <p className="muted small">Scan the QR on the screen with your camera, or type the 6-digit code shown. It changes every 30 seconds.</p>
          <input className="code-input" inputMode="numeric" maxLength={6} placeholder="••••••" value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        </section>
      )}

      {s.require_selfie && (
        <section className="card step">
          <h3><span className="n">{s.require_code ? 3 : 2}</span> Selfie</h3>
          {preview && <img src={preview} className="selfie" alt="Your selfie" />}
          <label className="btn">
            {photo ? 'Retake selfie' : 'Take selfie'}
            <input hidden type="file" accept="image/*" capture="user" onChange={(e) => onPhoto(e.target.files?.[0])} />
          </label>
        </section>
      )}

      <button className="primary big" disabled={!ready || busy || notOpen || closed} onClick={submit}>
        {busy ? 'Checking in…' : 'Check in'}
      </button>
      {result && !result.ok && <div className="error">{result.text}</div>}
    </div>
  )
}
