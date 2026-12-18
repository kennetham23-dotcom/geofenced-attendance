import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { supabase, errMsg, SESSION_COLS, type Session } from '../lib/supabase'
import MapPicker from '../components/MapPicker'

interface Row {
  id: string; student_id: string; checked_in_at: string; distance_m: number; accuracy_m: number | null; selfie_path: string | null
  lat: number; lng: number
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

  // rotating code
  useEffect(() => {
    if (!s || !live || !s.require_code) return
    let timer: ReturnType<typeof setTimeout>
    const fetchCode = async () => {
      const { data, error } = await supabase.rpc('get_session_code', { p_session_id: s.id })
      if (error) { setErr(errMsg(error)); return }
      const d = data as { code: string; expires_in: number }
      setCode(d.code); setLeft(d.expires_in)
      const url = `${window.location.origin}/checkin/${s.id}?c=${d.code}`
      setQr(await QRCode.toDataURL(url, { width: 520, margin: 1 }))
      timer = setTimeout(fetchCode, Math.max(1, d.expires_in) * 1000 + 300)
    }
    fetchCode()
    return () => clearTimeout(timer)
  }, [s, live])

  // countdown + re-render for "live" status
  useEffect(() => { const t = setInterval(() => { setLeft((x) => Math.max(0, x - 1)); tick((n) => n + 1) }, 1000); return () => clearInterval(t) }, [])

  // attendance list (polls every 4 s)
  useEffect(() => {
    if (!s) return
    const load = async () => {
      const { data } = await supabase.from('attendance')
        .select('id,student_id,checked_in_at,distance_m,accuracy_m,selfie_path,lat,lng,profiles(full_name,index_number)')
        .eq('session_id', s.id).order('checked_in_at', { ascending: false })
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
  if (!s) return <p className="muted">Loading…</p>

  return (
    <div className="stack">
      <Link to={`/course/${s.course_id}`} className="small">← Course</Link>
      <div className="row">
        <h1>{s.title || 'Class session'} {live ? <span className="pill live">LIVE</span> : <span className="pill">Closed</span>}</h1>
        <div className="inline tight">
          <button onClick={extend}>+10 min</button>
          {live && <button className="danger" onClick={endNow}>End check-in</button>}
        </div>
      </div>
      <p className="muted">
        {s.venue_name || 'Class location'} · {s.radius_m} m radius · closes {new Date(s.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        {s.require_selfie && ' · selfie required'}
      </p>

      <div className="live-grid">
        {live && s.require_code && (
          <section className="card qr-card">
            {qr && <img src={qr} alt="Check-in QR code" className="qr" />}
            <div className="big-code">{code.slice(0, 3)} {code.slice(3)}</div>
            <div className="bar"><div style={{ width: `${(left / 30) * 100}%` }} /></div>
            <p className="small muted">Scan with your phone camera · new code in {left}s</p>
          </section>
        )}
        <section className="card">
          <h2>Present ({rows.length})</h2>
          {rows.length === 0 && <p className="muted">Waiting for check-ins…</p>}
          {rows.map((r) => (
            <div key={r.id} className="row">
              <div className="inline tight">
                {r.selfie_path && (photos[r.selfie_path]
                  ? <a href={photos[r.selfie_path]} target="_blank"><img src={photos[r.selfie_path]} className="thumb" alt="" /></a>
                  : <div className="thumb" />)}
                <div>
                  <b>{r.profiles?.full_name}</b> <span className="muted small">{r.profiles?.index_number}</span>
                  <div className="small muted">{new Date(r.checked_in_at).toLocaleTimeString()} · {Math.round(r.distance_m)} m{r.accuracy_m ? ` (±${Math.round(r.accuracy_m)})` : ''}</div>
                </div>
              </div>
              <button className="small-btn" onClick={() => remove(r)}>Remove</button>
            </div>
          ))}
        </section>
      </div>

      <section className="card">
        <h2>Where students checked in</h2>
        <MapPicker value={classSpot} radius={s.radius_m} height={300} dots={dots} />
        <p className="small muted">Green circle: check-in area. Green dots: each student's GPS position when they checked in.</p>
      </section>
    </div>
  )
}
