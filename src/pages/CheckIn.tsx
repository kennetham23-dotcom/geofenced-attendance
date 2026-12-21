import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { supabase, errMsg, SESSION_COLS, type Session } from '../lib/supabase'
import { bestFix, compressImage, distanceM, type Fix } from '../lib/geo'
import { describeFace, preloadFace } from '../lib/face'
import FaceCam, { type CamStep } from '../components/FaceCam'
import { useAuth } from '../auth'
import MapPicker from '../components/MapPicker'
import Verified from '../components/Verified'
import Loader from '../components/Loader'
import { Back, Camera, Check, Hash, Pin, X } from '../components/Icons'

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
  const [face, setFace] = useState<number[] | null>(null)
  const [faceBusy, setFaceBusy] = useState(false)
  const [faceErr, setFaceErr] = useState('')
  // liveness: a random challenge on the live camera, then the photo
  const [challenge] = useState<CamStep[]>(() => [
    Math.random() < 0.5
      ? { label: 'Blink', say: 'Blink slowly', kind: 'blink', capture: false }
      : { label: 'Turn', say: 'Turn your head to one side', kind: 'turn', capture: false },
    { label: 'Photo', say: 'Now look straight at the camera', kind: 'front', capture: true },
  ])
  const [camOpen, setCamOpen] = useState(false)
  const [camStep, setCamStep] = useState(0)
  const [camFailed, setCamFailed] = useState(false)
  const [liveness, setLiveness] = useState<'passed' | 'skipped' | null>(null)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [editCode, setEditCode] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [celebrate, setCelebrate] = useState(false)

  // scanned the class QR without having joined the course: offer to join with the live code
  const [joinInfo, setJoinInfo] = useState<{ course_code: string; course_title: string } | null>(null)
  const [joining, setJoining] = useState(false)
  const [joinErr, setJoinErr] = useState('')

  async function loadSession() {
    const { data, error } = await supabase.from('sessions').select(SESSION_COLS).eq('id', sessionId).maybeSingle()
    if (error) return setLoadErr(errMsg(error))
    if (data) { setJoinInfo(null); setLoadErr(''); return setS(data as Session) }
    const { data: info } = await supabase.rpc('session_join_info', { p_session_id: sessionId })
    if (info && !(info as { enrolled: boolean }).enrolled) setJoinInfo(info as { course_code: string; course_title: string })
    else setLoadErr('This class is not open for check-in right now, or the link is wrong. Scan the QR code on the projector again.')
  }
  useEffect(() => { loadSession() }, [sessionId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function joinAndContinue() {
    setJoining(true); setJoinErr('')
    const { error } = await supabase.rpc('join_session_course', { p_session_id: sessionId, p_code: code.trim() })
    setJoining(false)
    if (error) return setJoinErr(errMsg(error))
    await loadSession()
  }

  async function locate() {
    setLocating(true); setLocErr('')
    try { setFix(await bestFix()) } catch (e) { setLocErr(errMsg(e)) } finally { setLocating(false) }
  }
  useEffect(() => { if (s) locate() }, [s])

  // every check-in needs a selfie; it is turned into a face descriptor here and matched on the server
  useEffect(() => { preloadFace() }, [])
  async function onPhoto(f: File | undefined) {
    if (!f) return
    setFaceBusy(true); setFaceErr(''); setFace(null); setPhoto(null); setPreview('')
    try {
      const b = await compressImage(f)
      setPreview(URL.createObjectURL(b))
      setFace(await describeFace(b))
      setPhoto(b)
      setLiveness('skipped')
    } catch (e) {
      setFaceErr(errMsg(e))
    } finally {
      setFaceBusy(false)
    }
  }

  async function submit() {
    if (!s || !fix || !auth) return
    setBusy(true); setResult(null)
    try {
      if (!photo || !face) throw new Error('Take a selfie first')
      const path = `${auth.user.id}/${s.id}.jpg`
      const up = await supabase.storage.from('selfies').upload(path, photo, { contentType: 'image/jpeg', upsert: true })
      if (up.error) throw up.error
      const { data, error } = await supabase.rpc('check_in', {
        p_session_id: s.id, p_lat: fix.lat, p_lng: fix.lng, p_accuracy: fix.accuracy,
        p_code: s.require_code ? code.trim() : null, p_selfie_path: path, p_face: face, p_liveness: liveness,
      })
      if (error) throw error
      const r = data as { distance_m: number; checked_in_at: string }
      setCelebrate(true)
      setResult({ ok: true, text: `Face matched. You're marked present at ${new Date(r.checked_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, ${r.distance_m} m from class.` })
    } catch (e) {
      setResult({ ok: false, text: errMsg(e) })
    } finally {
      setBusy(false)
    }
  }

  if (joinInfo) return (
    <div className="stack">
      <Link to="/" className="inline small"><Back size={16} /> Home</Link>
      <div className="card stack" style={{ textAlign: 'center' }}>
        <h2 style={{ margin: 0 }}>Join {joinInfo.course_code} to check in</h2>
        <p className="muted small" style={{ margin: 0 }}>You haven't joined <b>{joinInfo.course_code} {joinInfo.course_title}</b> yet. Join it now with the 6-digit code on the projector, then check in.</p>
        <input inputMode="numeric" maxLength={6} placeholder="6-digit code on the screen" value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} style={{ textAlign: 'center', fontSize: '1.3rem', letterSpacing: 4 }} />
        <button className="primary big" disabled={joining || code.trim().length !== 6} onClick={joinAndContinue}>
          {joining ? 'Joining…' : `Join ${joinInfo.course_code} and check in`}
        </button>
        {joinErr && <div className="error">{joinErr}</div>}
      </div>
    </div>
  )
  if (loadErr) return (
    <div className="stack">
      <Link to="/" className="inline small"><Back size={16} /> Home</Link>
      <div className="error">{loadErr}</div>
    </div>
  )
  if (!s) return <Loader label="Loading the class" />

  if (result?.ok) return (
    <div className="card stack success-card">
      {celebrate && <Verified onDone={() => setCelebrate(false)} />}
      <div className="big-check"><Check size={40} /></div>
      <h1>You're checked in</h1>
      <p className="muted" style={{ margin: 0 }}>{result.text}</p>
      <Link className="btn primary big" to="/" style={{ alignSelf: 'stretch' }}>Done</Link>
    </div>
  )

  const now = Date.now()
  const notOpen = now < new Date(s.starts_at).getTime()
  const closed = now > new Date(s.ends_at).getTime()
  const d = fix ? distanceM(fix, s) : null
  const inside = d !== null && d <= s.radius_m
  const codeOk = !s.require_code || code.trim().length === 6
  const ready = !!fix && codeOk && !!photo && !!face && !faceBusy
  const closes = new Date(s.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const missing = !fix ? (locating ? 'Getting your location…' : 'Tap Location to find you')
    : !codeOk ? 'Enter the 6-digit class code'
    : faceBusy ? 'Checking your face…'
    : !face ? 'Take your selfie to unlock check-in'
    : !inside ? 'You seem to be outside the class area. You can still try.'
    : 'All set. Tap to check in.'

  return (
    <div className="stack">
      <Link to="/" className="inline small"><Back size={16} /> Home</Link>

      <section className="hero">
        <div className="inline">
          {notOpen ? <span className="pill closed">Not open yet</span> : closed ? <span className="pill closed">Closed</span> : <span className="pill live">Open now</span>}
          <span className="sub">closes {closes}</span>
        </div>
        <div>
          <h1>{s.title || 'Class check-in'}</h1>
          <div className="sub" style={{ marginTop: 4 }}>{s.venue_name || 'Class location'} · within {s.radius_m} m</div>
        </div>
        <MapPicker value={{ lat: s.lat, lng: s.lng }} radius={s.radius_m} me={fix} height={190} />
      </section>

      {(notOpen || closed) && <div className="error">{notOpen ? 'Check-in has not opened yet.' : 'Check-in for this session has closed.'}</div>}
      {locErr && <div className="error">{locErr}</div>}
      {faceErr && <div className="error">{faceErr}</div>}

      <div className="tiles">
        <button type="button" className={`tile${!fix ? ' todo' : inside ? '' : ' bad'}`} onClick={locate} disabled={locating}
          aria-label={fix ? 'Refresh location' : 'Get location'}>
          <span className="ic">{!fix ? <Pin size={16} /> : inside ? <Check /> : <X />}</span>
          <span className="t">Location</span>
          <span className="v">{locating ? 'Locating…' : fix ? `${Math.round(d!)} m · ±${Math.round(fix.accuracy)} m` : 'Tap to find me'}</span>
        </button>
        {s.require_code && (
          <button type="button" className={`tile${codeOk ? '' : ' todo'}`} aria-label="Edit class code"
            onClick={() => { setEditCode(true); setTimeout(() => document.getElementById('class-code')?.focus(), 0) }}>
            <span className="ic">{codeOk ? <Check /> : <Hash />}</span>
            <span className="t">Code</span>
            <span className="v">{codeOk ? `${code.slice(0, 3)} ${code.slice(3)}` : 'Type or scan'}</span>
          </button>
        )}
        {camFailed ? (
          <label className={`tile${face ? '' : faceErr ? ' bad' : ' todo'}`} style={{ cursor: 'pointer' }}>
            <span className="ic">{face ? <Check /> : faceErr ? <X /> : <Camera />}</span>
            <span className="t">Selfie</span>
            <span className="v">{faceBusy ? 'Checking…' : face ? 'Face found' : faceErr ? 'Retake' : 'Tap to take'}</span>
            <input hidden type="file" accept="image/*" capture="user" disabled={faceBusy} onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = '' }} />
          </label>
        ) : (
          <button type="button" className={`tile${face ? '' : ' todo'}`} aria-label={face ? 'Retake selfie' : 'Take selfie'}
            onClick={() => { setCamStep(0); setFace(null); setPhoto(null); setPreview(''); setFaceErr(''); setCamOpen(true) }}>
            <span className="ic">{face ? <Check /> : <Camera />}</span>
            <span className="t">Selfie</span>
            <span className="v">{face ? 'Face found' : 'Tap to start'}</span>
          </button>
        )}
      </div>

      {s.require_code && (!codeOk || editCode) && (
        <section className="card">
          <label htmlFor="class-code">Class code
            <span className="small muted" style={{ fontWeight: 500 }}>Scan the QR on the screen with your camera, or type the 6 digits. It changes every 30 seconds.</span>
          </label>
          <input id="class-code" className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} style={{ marginTop: 10 }} />
        </section>
      )}

      {camOpen && !face && (
        <section className="card">
          <FaceCam steps={challenge} step={camStep} compact
            onStepDone={(k) => setCamStep(k + 1)}
            onShot={(_, shot) => { setPhoto(shot.blob); setFace(shot.descriptor); setPreview(shot.url); setLiveness('passed'); setCamOpen(false) }}
            onUnavailable={(why) => { setCamOpen(false); setCamFailed(true); setFaceErr(why + ' Tap Selfie to take a photo instead.') }} />
          <p className="small muted" style={{ textAlign: 'center', margin: '8px 0 0' }}>Quick check that it's really you, live.</p>
        </section>
      )}
      {preview && (
        <div className="inline small muted"><img src={preview} className="selfie" alt="Your selfie" /> Selfie ready. It's matched with your registered face; only your course's TA or lecturer sees the photo.</div>
      )}

      <div className="round-wrap">
        <button className="round" disabled={!ready || busy || notOpen || closed} onClick={submit}>
          <Pin size={30} />
          {busy ? 'Checking…' : 'Check in'}
        </button>
        <div className="small muted" style={{ textAlign: 'center' }}>{missing}</div>
      </div>
      {result && !result.ok && <div className="error">{result.text}</div>}
    </div>
  )
}
