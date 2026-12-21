import { useEffect, useState, type FormEvent } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { supabase, errMsg, SESSION_COLS, stayWindow, type Course, type Session } from '../lib/supabase'
import { Calendar, Check } from '../components/Icons'
import Loader from '../components/Loader'

export interface Row { session_id: string; checked_in_at: string; distance_m: number; stayed_at: string | null }
export type Tab = 'today' | 'courses' | 'history'

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })

export interface StudentData {
  courses: Course[]; sessions: Session[]; mine: Row[]; joined: Map<string, string>; loaded: boolean; reload: () => void
}

/** Everything a student's screens need: their courses, the classes in them, and their own check-ins. */
export function useStudentData(): StudentData {
  const [courses, setCourses] = useState<Course[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [mine, setMine] = useState<Row[]>([])
  const [joined, setJoined] = useState<Map<string, string>>(new Map())
  const [loaded, setLoaded] = useState(false)
  async function load() {
    const [c, s, a, e] = await Promise.all([
      supabase.from('courses').select('id,code,title,lecturer_id,join_code').order('code'),
      supabase.from('sessions').select(SESSION_COLS).order('starts_at', { ascending: false }).limit(300),
      supabase.from('attendance').select('session_id,checked_in_at,distance_m,stayed_at').order('checked_in_at', { ascending: false }),
      supabase.from('enrollments').select('course_id,enrolled_at'),
    ])
    // a failed refresh (weak signal) keeps what is on screen instead of emptying it
    if (c.error || s.error || a.error) { setLoaded(true); return }
    setCourses((c.data ?? []) as Course[])
    setSessions((s.data ?? []) as Session[])
    setMine((a.data ?? []) as Row[])
    if (!e.error) setJoined(new Map((e.data ?? []).map((r: { course_id: string; enrolled_at: string }) => [r.course_id, r.enrolled_at])))
    setLoaded(true)
  }
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t) }, [])
  return { courses, sessions, mine, joined, loaded, reload: load }
}

/** Classes of a course that count towards a student's rate: ended, and ended after they joined. */
export function countedSessions(d: StudentData, courseId: string, now = Date.now()) {
  const since = d.joined.get(courseId)
  const from = since ? new Date(since).getTime() : 0
  return d.sessions.filter((s) => s.course_id === courseId && new Date(s.ends_at).getTime() < now && new Date(s.ends_at).getTime() > from)
}

export default function StudentHome({ tab }: { tab: Tab }) {
  const data = useStudentData()
  const { courses, sessions, mine, loaded } = data
  const load = data.reload
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function join(e: FormEvent) {
    e.preventDefault(); setMsg(null)
    const { error } = await supabase.rpc('join_course', { p_join_code: code })
    if (error) return setMsg({ ok: false, text: errMsg(error) })
    setCode(''); setMsg({ ok: true, text: 'Joined! The course now appears in your list.' }); load()
  }

  const now = Date.now()
  const done = new Map(mine.map((m) => [m.session_id, m]))
  const open = sessions.filter((s) => new Date(s.starts_at).getTime() <= now && new Date(s.ends_at).getTime() >= now)
  const past = sessions.filter((s) => new Date(s.ends_at).getTime() < now)
  // end-of-class checks waiting for this student right now
  const stayDue = sessions.filter((s) => {
    const w = stayWindow(s), a = done.get(s.id)
    return w && a && !a.stayed_at && now >= w.opens && now <= w.closes + 2 * 60000
  })
  const course = (id: string) => courses.find((c) => c.id === id)

  if (!loaded) return <Loader label="Loading your classes" />

  return (
    <div className="stack">
      {tab === 'today' && (
        <>
          {stayDue.map((s) => (
            <section key={'stay' + s.id} className="hero" style={{ background: 'var(--lemon)', color: 'var(--navy)' }}>
              <span className="pill" style={{ alignSelf: 'flex-start', background: 'var(--navy)', color: '#fff' }}>End-of-class check</span>
              <h1 style={{ color: 'var(--navy)' }}>Confirm you're still in {course(s.course_id)?.code ?? 'class'}</h1>
              <div>Takes a few seconds: location and a quick selfie. Closes at {time(s.class_ends_at!)}.</div>
              <Link className="btn primary big" to={`/stay/${s.id}`}>Confirm now</Link>
            </section>
          ))}
          {open.length === 0 && stayDue.length === 0 && loaded && (
            <section className="card empty">
              <Calendar />
              <h2 style={{ margin: '8px 0 4px' }}>No class open right now</h2>
              <p className="small" style={{ margin: 0 }}>When your TA or lecturer starts a session, scan the QR on the screen and you'll land straight on check-in.</p>
            </section>
          )}
          {open.map((s) => {
            const c = course(s.course_id)
            const got = done.get(s.id)
            return (
              <section key={s.id} className="hero">
                <div className="inline">
                  {got ? <span className="pill ok">Present · {time(got.checked_in_at)}</span> : <span className="pill live">Open now</span>}
                  <span className="sub">closes {time(s.ends_at)}</span>
                </div>
                <div>
                  <h1>{c?.code ?? 'Class'}{s.title ? ` · ${s.title}` : ''}</h1>
                  <div className="sub" style={{ marginTop: 4 }}>{s.venue_name || 'Class location'}</div>
                </div>
                {!got && <Link className="btn lemon big" to={`/checkin/${s.id}`}>Check in now</Link>}
              </section>
            )
          })}
          {courses.length === 0 && loaded && (
            <section className="card">
              <h2>Join your first course</h2>
              <JoinForm code={code} setCode={setCode} onSubmit={join} />
              {msg && <div className={msg.ok ? 'ok' : 'error'}>{msg.text}</div>}
            </section>
          )}
        </>
      )}

      {tab === 'courses' && (
        <section className="card">
          <h2>My courses</h2>
          {courses.length === 0 && <p className="muted small">You haven't joined any course yet.</p>}
          {courses.map((c) => {
            const cs = countedSessions(data, c.id, now)
            const attended = cs.filter((s) => done.has(s.id)).length
            const pct = cs.length ? Math.round((100 * attended) / cs.length) : null
            return (
              <div key={c.id} className="row">
                <div className="grow"><b>{c.code}</b><div className="small muted">{c.title}</div></div>
                <span className={`pill${pct !== null && pct < 75 ? '' : ' ok'}`}>{pct === null ? 'No classes yet' : `${attended}/${cs.length} · ${pct}%`}</span>
              </div>
            )
          })}
          <div style={{ marginTop: 14 }}>
            <JoinForm code={code} setCode={setCode} onSubmit={join} />
            {msg && <div className={msg.ok ? 'ok' : 'error'} style={{ marginTop: 10 }}>{msg.text}</div>}
          </div>
        </section>
      )}

      {tab === 'history' && (
        <section className="card">
          <h2>Attendance history</h2>
          {past.length === 0 && <p className="muted small">Past classes will show here.</p>}
          {past.map((s) => {
            const got = done.get(s.id)
            return (
              <div key={s.id} className="row">
                <div className="grow">
                  <b>{course(s.course_id)?.code ?? 'Class'}</b>{s.title && <span className="muted"> · {s.title}</span>}
                  <div className="small muted">{day(s.starts_at)} · {s.venue_name || 'Class location'}</div>
                </div>
                {got
                  ? <span className="pill ok"><Check size={12} /> {time(got.checked_in_at)}</span>
                  : <span className="pill closed">Absent</span>}
              </div>
            )
          })}
        </section>
      )}

      <StudentTabs />
    </div>
  )
}

function JoinForm({ code, setCode, onSubmit }: { code: string; setCode: (v: string) => void; onSubmit: (e: FormEvent) => void }) {
  return (
    <form onSubmit={onSubmit} className="inline">
      <input aria-label="Course join code" placeholder="Course join code, e.g. A1B2C3" value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())} required />
      <button className="primary">Join course</button>
    </form>
  )
}

export function StudentTabs() {
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? 'on' : '')
  return (
    <nav className="bottom-nav" aria-label="Student">
      <NavLink to="/" end className={cls}>Home</NavLink>
      <NavLink to="/today" className={cls}>Today</NavLink>
      <NavLink to="/courses" className={cls}>Courses</NavLink>
      <NavLink to="/history" className={cls}>History</NavLink>
    </nav>
  )
}
