import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { supabase, errMsg, SESSION_COLS, stayWindow, type Session } from '../lib/supabase'
import { flagLabel } from '../lib/flags'
import MapPicker from '../components/MapPicker'
import Loader from '../components/Loader'
import { Back, X } from '../components/Icons'

interface Row {
  id: string; student_id: string; checked_in_at: string; distance_m: number; accuracy_m: number | null; selfie_path: string | null
  lat: number; lng: number; face_distance: number | null
  flags: string[]; liveness: string | null; stayed_at: string | null
  profiles: { full_name: string; index_number: string | null } | null
}

export default function LiveSession() {
  const { sessionId = '' } = useParams()
  const [s, setS] = useState<Session | null>(null)
  const [code, setCode] = useState('')
  const [left, setLeft] = useState(30)
  const [qr, setQr] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [enrolled, setEnrolled] = useState<number | null>(null)
  const [courseCode, setCourseCode] = useState('')
  const [, tick] = useState(0)
  const photosRef = useRef(photos)
  photosRef.current = photos

  const live = s ? Date.now() < new Date(s.ends_at).getTime() : false
  const dots = useMemo(() => rows.map((r) => ({ lat: r.lat, lng: r.lng, label: `${r.profiles?.full_name ?? 'Student'} · ${Math.round(r.distance_m)} m` })), [rows])
  const classSpot = useMemo(() => (s ? { lat: s.lat, lng: s.lng } : null), [s?.lat, s?.lng])

  useEffect(() => {
    supabase.from('sessions').select(SESSION_COLS).eq('id', sessionId).single()
      .then(({ data, error }) => (error ? setErr(errMsg(error)) : setS(data as Session)))
  }, [sessionId])

  // class size + course code for the header and progress ring
  useEffect(() => {
    if (!s) return
    supabase.from('enrollments').select('student_id', { count: 'exact', head: true }).eq('course_id', s.course_id)
      .then(({ count }) => setEnrolled(count ?? null))
    supabase.from('courses').select('code').eq('id', s.course_id).single().then(({ data }) => setCourseCode(data?.code ?? ''))
  }, [s?.course_id])

  // rotating code
  useEffect(() => {
    if (!s || !live || !s.require_code) return
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    const fetchCode = async () => {
      const { data, error } = await supabase.rpc('get_session_code', { p_session_id: s.id })
      if (stopped) return
      if (error) {
        // a dropped connection must not freeze an old code on the projector: keep retrying
        setErr(`Can't reach the server to refresh the code (${errMsg(error)}). Retrying…`)
        timer = setTimeout(fetchCode, 3000)
        return
      }
      setErr('')
      const d = data as { code: string; expires_in: number }
      setCode(d.code); setLeft(d.expires_in)
      const url = `${window.location.origin}/checkin/${s.id}?c=${d.code}`
      setQr(await QRCode.toDataURL(url, { width: 520, margin: 1 }))
      timer = setTimeout(fetchCode, Math.max(1, d.expires_in) * 1000 + 300)
    }
    fetchCode()
    return () => { stopped = true; clearTimeout(timer) }
  }, [s, live])

  // countdown + re-render for "live" status
  useEffect(() => { const t = setInterval(() => { setLeft((x) => Math.max(0, x - 1)); tick((n) => n + 1) }, 1000); return () => clearInterval(t) }, [])

  // attendance list (polls every 4 s)
  useEffect(() => {
    if (!s) return
    const load = async () => {
      const { data, error } = await supabase.from('attendance')
        .select('id,student_id,checked_in_at,distance_m,accuracy_m,selfie_path,lat,lng,face_distance,flags,liveness,stayed_at,profiles(full_name,index_number)')
        .eq('session_id', s.id).order('checked_in_at', { ascending: false })
      if (error) return // keep showing the last list; the next poll retries
      const list = (data ?? []) as unknown as Row[]
      setRows(list)
      const need = list.filter((r) => r.selfie_path && !photosRef.current[r.selfie_path]).map((r) => r.selfie_path!)
      if (need.length) {
        const { data: signed } = await supabase.storage.from('selfies').createSignedUrls(need, 3600)
        if (signed) setPhotos((p) => ({ ...p, ...Object.fromEntries(signed.filter((x) => x.signedUrl && x.path).map((x) => [x.path as string, x.signedUrl as string])) }))
      }
    }
    load()
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [s])

  async function endNow() {
    if (!s || !confirm('Close check-in now?')) return
    const { error } = await supabase.from('sessions').update({ ends_at: new Date().toISOString() }).eq('id', s.id)
    if (error) setErr(errMsg(error)); else setS({ ...s, ends_at: new Date().toISOString() })
  }
  async function extend() {
    if (!s) return
    const ends = new Date(Math.max(Date.now(), new Date(s.ends_at).getTime()) + 10 * 60000).toISOString()
    const { error } = await supabase.from('sessions').update({ ends_at: ends }).eq('id', s.id)
    if (error) setErr(errMsg(error)); else setS({ ...s, ends_at: ends })
  }
  async function remove(r: Row) {
    if (!confirm(`Remove ${r.profiles?.full_name}'s check-in?`)) return
    await supabase.from('attendance').delete().eq('id', r.id)
    setRows((x) => x.filter((y) => y.id !== r.id))
  }

  if (err) return <div className="error">{err}</div>
  if (!s) return <Loader label="Loading the session" />

  const pct = enrolled ? Math.min(100, Math.round((100 * rows.length) / enrolled)) : 0
  const avg = rows.length ? Math.round(rows.reduce((a, r) => a + r.distance_m, 0) / rows.length) : null
  const closes = new Date(s.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const tints = ['#DBEAFE', '#FEF9C3', '#DCFCE7', '#FCE7F3']
  const win = stayWindow(s)
  const winOpen = win && Date.now() >= win.opens && Date.now() <= win.closes
  const winOver = win && Date.now() > win.closes + 2 * 60000
  const stayed = rows.filter((r) => r.stayed_at).length
  const flagged = rows.filter((r) => r.flags?.length).length
  const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const initials = (n?: string) => (n ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

  return (
    <div className="stack">
      <Link to={`/course/${s.course_id}`} className="inline small"><Back size={16} /> Course</Link>
      <div className="live-head">
        <div className="grow">
          <div className="inline">
            {live ? <span className="pill live">Live</span> : <span className="pill closed">Closed</span>}
            <span className="small muted">{live ? `closes ${closes}` : `closed ${closes}`} · {s.venue_name || 'Class location'} · {s.radius_m} m</span>
          </div>
          <h1 style={{ marginTop: 6 }}>{courseCode && `${courseCode} · `}{s.title || 'Class session'}</h1>
        </div>
        <div className="inline live-actions">
          <button onClick={extend}>+10 min</button>
          {live && <button className="primary" onClick={endNow}>End check-in</button>}
        </div>
      </div>

      <div className="live-grid">
        {live && s.require_code ? (
          <section className="card qr-card">
            {qr ? <img src={qr} alt="Check-in QR code" className="qr" /> : <div className="qr" style={{ aspectRatio: '1' }} />}
            <div className="big-code">{code.slice(0, 3)} {code.slice(3)}</div>
            <div className="bar"><div style={{ width: `${(left / 30) * 100}%` }} /></div>
            <p className="small muted" style={{ margin: 0 }}>Scan with the phone camera · new code in {left}s</p>
          </section>
        ) : (
          <section className="card empty">
            <h2 style={{ marginBottom: 4 }}>{live ? 'No code needed' : 'Check-in closed'}</h2>
            <p className="small" style={{ margin: 0 }}>{live ? 'Students only need location (and a selfie if required).' : 'Tap +10 min to reopen it.'}</p>
          </section>
        )}

        <div className="stack">
          <section className="card inline" style={{ gap: 18, flexWrap: 'nowrap' }}>
            <div className="ring" style={{ background: `conic-gradient(#16A34A 0 ${pct}%, #E2E8F0 ${pct}% 100%)` }}><div>{enrolled ? `${pct}%` : rows.length}</div></div>
            <div className="grow">
              <div style={{ fontSize: '1.6rem', fontWeight: 800 }}>{rows.length}{enrolled !== null && ` of ${enrolled}`} here</div>
              <div className="small muted">{avg !== null ? `average ${avg} m from the venue` : 'Waiting for the first check-in…'}</div>
              <div className="inline" style={{ marginTop: 6 }}>
                {flagged > 0 && <span className="pill" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>{flagged} flagged</span>}
                {win && <span className={`pill${winOpen ? ' live' : winOver ? ' ok' : ''}`}>
                  {winOpen ? `End-of-class check open · ${stayed}/${rows.length} confirmed`
                    : winOver ? `${stayed}/${rows.length} stayed to the end`
                    : `End-of-class check ${hhmm(win.opens)}–${hhmm(win.closes)}`}
                </span>}
              </div>
            </div>
          </section>

          <section className="card">
            {rows.length === 0 && <p className="muted small" style={{ margin: 0 }}>Students appear here the moment they check in.</p>}
            <div className="people">
              {rows.map((r, i) => (
                <div key={r.id} className="person">
                  {r.selfie_path && photos[r.selfie_path]
                    ? <a href={photos[r.selfie_path]} target="_blank" rel="noreferrer" className="avatar" aria-label={`Selfie of ${r.profiles?.full_name}`}><img src={photos[r.selfie_path]} alt="" /></a>
                    : <div className="avatar" style={{ background: tints[i % 4] }}>{initials(r.profiles?.full_name)}</div>}
                  <div className="grow" title={r.profiles?.index_number ?? undefined}>
                    <div className="nm">{r.profiles?.full_name ?? 'Student'}</div>
                    <div className="meta">{Math.round(r.distance_m)} m{r.accuracy_m ? ` · ±${Math.round(r.accuracy_m)} m` : ''}{r.face_distance !== null ? ' · face ✓' : ''}{r.liveness === 'passed' ? ' · live ✓' : ''}</div>
                    {(r.flags?.length > 0 || (win && (r.stayed_at || winOver))) && (
                      <div className="inline" style={{ gap: 4, marginTop: 4 }}>
                        {r.flags?.map((f) => <span key={f} className="pill" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: '.68rem' }}>{flagLabel(f)}</span>)}
                        {win && r.stayed_at && <span className="pill ok" style={{ fontSize: '.68rem' }}>Stayed</span>}
                        {win && !r.stayed_at && winOver && <span className="pill" style={{ background: 'var(--lemon-soft)', color: 'var(--lemon-ink)', fontSize: '.68rem' }}>Left early</span>}
                      </div>
                    )}
                  </div>
                  <span className="time-pill">{new Date(r.checked_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  <button className="x-btn" aria-label={`Remove ${r.profiles?.full_name}'s check-in`} onClick={() => remove(r)}><X size={12} /></button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      <section className="card">
        <h2>Where students checked in</h2>
        <MapPicker value={classSpot} radius={s.radius_m} height={320} dots={dots} />
        <p className="small muted" style={{ margin: 0 }}>Green circle: check-in area. Green dots: each student's position when they checked in.</p>
      </section>
    </div>
  )
}
