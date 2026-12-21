import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase, errMsg, SESSION_COLS, type Course, type Session, type Profile } from '../lib/supabase'
import { bestFix, type Fix } from '../lib/geo'
import MapPicker from '../components/MapPicker'
import Loader from '../components/Loader'
import { Back, Pin } from '../components/Icons'
import { areaLabel, inCampus, loadCampus, type CampusPlace } from '../lib/campus'

interface FaceAlert {
  id: string; kind: 'enroll_duplicate' | 'same_face'; created_at: string
  account_name: string | null; account_index: string | null; face_owner_name: string | null; face_owner_index: string | null
  session_title: string | null; session_start: string | null
}
interface Venue { id: string; name: string; lat: number; lng: number; radius_m: number }
interface Att { session_id: string; student_id: string }

export default function CoursePage() {
  const { courseId = '' } = useParams()
  const nav = useNavigate()
  const [course, setCourse] = useState<Course | null>(null)
  const [students, setStudents] = useState<Profile[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [att, setAtt] = useState<Att[]>([])
  const [venues, setVenues] = useState<Venue[]>([])

  // new-session form
  const [title, setTitle] = useState('')
  const [venueName, setVenueName] = useState('')
  const [fix, setFix] = useState<Fix | null>(null)
  const [manual, setManual] = useState({ lat: '', lng: '' })
  const [radius, setRadius] = useState(50)
  const [minutes, setMinutes] = useState(15)
  const [classMins, setClassMins] = useState(120)
  const [stayCheck, setStayCheck] = useState(true)
  const [locating, setLocating] = useState(false)
  const [err, setErr] = useState('')
  const [alerts, setAlerts] = useState<FaceAlert[]>([])
  const [faces, setFaces] = useState<Record<string, string>>({}) // student id → signed URL of first reference photo

  async function load() {
    const [c, e, s, v] = await Promise.all([
      supabase.from('courses').select('id,code,title,lecturer_id,join_code').eq('id', courseId).single(),
      supabase.from('enrollments').select('profiles(id,full_name,index_number,role,device_id)').eq('course_id', courseId),
      supabase.from('sessions').select(SESSION_COLS).eq('course_id', courseId).order('starts_at', { ascending: false }),
      supabase.from('venues').select('id,name,lat,lng,radius_m').order('name'),
    ])
    setCourse(c.data as Course)
    setStudents(((e.data ?? []) as unknown as { profiles: Profile }[]).map((r) => r.profiles)
      .sort((a, b) => a.full_name.localeCompare(b.full_name)))
    const ss = (s.data ?? []) as Session[]
    setSessions(ss)
    setVenues((v.data ?? []) as Venue[])
    supabase.rpc('course_face_alerts', { p_course_id: courseId }).then(({ data }) => setAlerts((data ?? []) as FaceAlert[]))
    if (ss.length) {
      const a = await supabase.from('attendance').select('session_id,student_id').in('session_id', ss.map((x) => x.id))
      setAtt((a.data ?? []) as Att[])
    }
    // reference faces: one photo per enrolled student
    const ids = ((e.data ?? []) as unknown as { profiles: Profile }[]).map((r) => r.profiles.id)
    if (ids.length) {
      const { data: refs } = await supabase.from('face_refs').select('student_id,photo_path,created_at').in('student_id', ids).order('created_at')
      const first = new Map<string, string>()
      for (const r of (refs ?? []) as { student_id: string; photo_path: string }[]) if (!first.has(r.student_id)) first.set(r.student_id, r.photo_path)
      if (first.size) {
        const { data: signed } = await supabase.storage.from('selfies').createSignedUrls([...first.values()], 3600)
        const byPath = new Map((signed ?? []).map((x) => [x.path, x.signedUrl]))
        setFaces(Object.fromEntries([...first].map(([sid, path]) => [sid, byPath.get(path) ?? ''])))
      } else setFaces({})
    }
  }
  useEffect(() => { load() }, [courseId])

  async function useHere() {
    setLocating(true); setErr('')
    try {
      const f = await bestFix(15000, 15)
      if (!inCampus(f.lat, f.lng)) throw new Error(`You don't appear to be in ${areaLabel()}. Tap the class location on the map instead.`)
      setFix(f); setManual({ lat: f.lat.toFixed(6), lng: f.lng.toFixed(6) })
    }
    catch (e) { setErr(errMsg(e)) } finally { setLocating(false) }
  }

  // tapping a campus building: centre on it, size the circle to the building, and name the venue after it
  function pickPlace(p: CampusPlace) {
    setFix(null)
    setManual({ lat: p.lat.toFixed(6), lng: p.lng.toFixed(6) })
    setRadius(Math.min(150, Math.max(25, p.radius_m ?? 40)))
    setVenueName(p.name)
  }

  function pickVenue(id: string) {
    const v = venues.find((x) => x.id === id)
    if (!v) return
    setVenueName(v.name); setRadius(v.radius_m); setFix(null)
    setManual({ lat: String(v.lat), lng: String(v.lng) })
  }

  const [starting, setStarting] = useState(false)
  async function start(e: FormEvent) {
    e.preventDefault(); setErr('')
    if (starting) return
    const lat = parseFloat(manual.lat), lng = parseFloat(manual.lng)
    if (Number.isNaN(lat) || Number.isNaN(lng)) return setErr('Set the class location first: tap the map, search for the building, or use your current location')
    if (!inCampus(lat, lng)) return setErr(`The class location must be in ${areaLabel()}.`)
    const open = sessions.find((x) => new Date(x.ends_at).getTime() > Date.now())
    if (open && !confirm(`A session for this course is still open (check-in closes at ${new Date(open.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}). Start another one anyway?`)) return
    setStarting(true)
    const now = new Date()
    const { data, error } = await supabase.from('sessions').insert({
      course_id: courseId, title: title || null, venue_name: venueName || null, lat, lng, radius_m: radius,
      starts_at: now.toISOString(), ends_at: new Date(now.getTime() + Math.min(minutes, classMins) * 60000).toISOString(), require_selfie: true,
      class_ends_at: new Date(now.getTime() + classMins * 60000).toISOString(), stay_check: stayCheck,
    }).select('id').single()
    if (error) { setStarting(false); return setErr(errMsg(error)) }
    // save as a shared campus venue (ignored if a venue with that name already exists)
    const campusNames = new Set((await loadCampus().catch(() => ({ places: [] as CampusPlace[] }))).places.map((p) => p.name.toLowerCase()))
    if (venueName.trim() && !campusNames.has(venueName.trim().toLowerCase())
        && !venues.some((v) => v.name.toLowerCase() === venueName.trim().toLowerCase()))
      await supabase.from('venues').insert({ name: venueName.trim(), lat, lng, radius_m: radius })
    nav(`/live/${data.id}`)
  }

  async function resetFace(p: Profile) {
    if (!confirm(`Reset ${p.full_name}'s face check? They'll take 3 new selfies the next time they open the app.`)) return
    const { error } = await supabase.rpc('reset_face', { p_student_id: p.id })
    if (error) alert(errMsg(error)); else load()
  }

  function exportCsv() {
    const past = [...sessions].reverse()
    const has = new Set(att.map((a) => `${a.session_id}:${a.student_id}`))
    const label = (s: Session) => {
      const d = new Date(s.starts_at)
      const when = d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      return s.title ? `${s.title} (${when})` : when
    }
    const head = ['Name', 'Index number', ...past.map(label), 'Attended', 'Attendance %']
    const rows = students.map((p) => {
      const marks = past.map((s) => (has.has(`${s.id}:${p.id}`) ? 'P' : 'A'))
      const n = marks.filter((m) => m === 'P').length
      return [p.full_name, p.index_number ?? '', ...marks, n, past.length ? Math.round((100 * n) / past.length) : 0]
    })
    const csv = [head, ...rows].map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n')
    // the byte-order mark makes Excel read names with accents correctly
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${(course?.code ?? 'course').replace(/\s+/g, '-')}-attendance.csv`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  if (!course) return <Loader label="Loading the course" />
  const count = (sid: string) => att.filter((a) => a.session_id === sid).length
  const now = Date.now()

  return (
    <div className="stack">
      <Link to="/courses" className="inline small"><Back size={16} /> Courses</Link>
      <h1>{course.code} <span className="muted">{course.title}</span></h1>
      <section className="hero join-banner" style={{ flexDirection: 'row' }}>
        <div className="grow">
          <div className="sub">Students join this course with the code</div>
          <div style={{ fontSize: '2rem', fontWeight: 800, letterSpacing: '.12em', color: 'var(--lemon)' }}>{course.join_code}</div>
        </div>
        <span className="pill live">{students.length} joined</span>
      </section>

      <section className="card">
        <h2>Start a class session</h2>
        <form onSubmit={start} className="stack">
          <div className="inline">
            <input placeholder="Title (e.g. Week 3 lecture)" value={title} onChange={(e) => setTitle(e.target.value)} />
            <input placeholder="Venue, e.g. JQB 23 (tap a building to fill)" value={venueName} onChange={(e) => setVenueName(e.target.value)} list="venues" />
            <datalist id="venues">{venues.map((v) => <option key={v.id} value={v.name} />)}</datalist>
            {venues.length > 0 && (
              <select onChange={(e) => pickVenue(e.target.value)} defaultValue="">
                <option value="" disabled>Saved venue…</option>
                {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            )}
          </div>
          <MapPicker
            value={manual.lat && manual.lng && !Number.isNaN(+manual.lat) && !Number.isNaN(+manual.lng) ? { lat: +manual.lat, lng: +manual.lng } : null}
            radius={radius}
            onChange={(p) => { setFix(null); setManual({ lat: p.lat.toFixed(6), lng: p.lng.toFixed(6) }) }}
            venues={venues}
            onPickVenue={(v) => pickVenue(v.id)}
            onPickPlace={pickPlace}
          />
          <div className="inline">
            <button type="button" onClick={useHere} disabled={locating}><Pin size={16} />{locating ? 'Locating…' : 'Use my current location'}</button>
            {fix && <span className="small muted">GPS accuracy ±{Math.round(fix.accuracy)} m{fix.accuracy > 30 ? ' (consider a larger radius)' : ''}</span>}
          </div>
          <label><span>Check-in radius · <span style={{ color: 'var(--navy)' }}>{radius} m</span></span>
            <input type="range" min={10} max={300} step={5} value={Math.min(radius, 300)} onChange={(e) => setRadius(+e.target.value)} />
          </label>
          <details className="small">
            <summary className="muted">Enter coordinates manually</summary>
            <div className="inline" style={{ marginTop: 8 }}>
              <input placeholder="Latitude" value={manual.lat} onChange={(e) => setManual({ ...manual, lat: e.target.value })} />
              <input placeholder="Longitude" value={manual.lng} onChange={(e) => setManual({ ...manual, lng: e.target.value })} />
              <label>Radius <input type="number" min={10} max={1000} value={radius} onChange={(e) => setRadius(+e.target.value)} /> m</label>
            </div>
          </details>
          <div className="inline">
            <label>Class length
              <select value={classMins} onChange={(e) => setClassMins(+e.target.value)}>
                <option value={60}>1 hour</option><option value={90}>1 h 30</option><option value={120}>2 hours</option>
                <option value={150}>2 h 30</option><option value={180}>3 hours</option>
              </select>
            </label>
            <label>Check-in open for <input type="number" min={1} max={180} value={minutes} onChange={(e) => setMinutes(+e.target.value)} /> min</label>
            <label className="check"><input type="checkbox" checked={stayCheck} onChange={(e) => setStayCheck(e.target.checked)} /> End-of-class check (last 10 min)</label>
          </div>
          <button className="primary big" disabled={starting}>{starting ? 'Starting…' : 'Start session & show QR'}</button>
          {err && <div className="error">{err}</div>}
        </form>
      </section>

      <section className="card">
        <div className="row"><h2>Sessions</h2>{sessions.length > 0 && <button onClick={exportCsv}>Export CSV</button>}</div>
        {sessions.length === 0 && <p className="muted">None yet.</p>}
        {sessions.map((s) => {
          const live = new Date(s.ends_at).getTime() > now
          return (
            <Link key={s.id} to={`/live/${s.id}`} className="row link-row">
              <div>
                {live && <span className="pill live">Live</span>} <b>{s.title || new Date(s.starts_at).toLocaleDateString()}</b>
                <div className="small muted">{new Date(s.starts_at).toLocaleString()} · {s.venue_name || `${s.radius_m} m radius`}</div>
              </div>
              <span>{count(s.id)}/{students.length} ›</span>
            </Link>
          )
        })}
      </section>

      {alerts.length > 0 && (
        <section className="card" style={{ borderLeft: '5px solid var(--danger)' }}>
          <h2 style={{ color: 'var(--danger)' }}>Face alerts ({alerts.length})</h2>
          <p className="small muted" style={{ margin: '0 0 6px' }}>The same face was used on more than one student account. Check the photos below and speak to the students involved.</p>
          {alerts.map((a) => {
            const who = (n: string | null, i: string | null) => <b>{n || 'A student'}{i ? ` (${i})` : ''}</b>
            return (
              <div key={a.id} className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow small">
                  {a.kind === 'enroll_duplicate'
                    ? <>{who(a.face_owner_name, a.face_owner_index)}'s face was used to try to set up {who(a.account_name, a.account_index)}'s account. It was refused.</>
                    : <>{who(a.account_name, a.account_index)} and {who(a.face_owner_name, a.face_owner_index)} checked in with the same face{a.session_title ? ` in ${a.session_title}` : ''}. Both check-ins are flagged.</>}
                </div>
                <span className="small muted" style={{ whiteSpace: 'nowrap' }}>{new Date(a.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            )
          })}
        </section>
      )}

      <section className="card">
        <h2>Students ({students.length})</h2>
        {students.map((p) => {
          const n = att.filter((a) => a.student_id === p.id).length
          return (
            <div key={p.id} className="row">
              <div className="inline tight grow">
                {faces[p.id] !== undefined
                  ? <a href={faces[p.id]} target="_blank" rel="noreferrer" className="avatar" aria-label={`Registered face of ${p.full_name}`}><img src={faces[p.id]} alt="" /></a>
                  : <div className="avatar" style={{ background: 'var(--lemon-soft)', color: 'var(--lemon-ink)', fontSize: '.65rem' }} title="Face not set up yet">—</div>}
                <div className="grow">{p.full_name || '(no name)'} <span className="muted small">{p.index_number}</span>
                  {faces[p.id] === undefined && <div className="small" style={{ color: 'var(--lemon-ink)' }}>Face not set up yet</div>}
                </div>
              </div>
              <div className="inline tight">
                <span className="small">{n}/{sessions.length}</span>
                {faces[p.id] !== undefined && <button className="small-btn" onClick={() => resetFace(p)} title="Student takes 3 new selfies">Reset face</button>}
              </div>
            </div>
          )
        })}
      </section>
    </div>
  )
}
