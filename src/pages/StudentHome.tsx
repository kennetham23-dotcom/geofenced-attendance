import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase, errMsg, SESSION_COLS, type Course, type Session } from '../lib/supabase'
import { useAuth } from '../auth'

interface Row { session_id: string; checked_in_at: string; distance_m: number }

export default function StudentHome() {
  const { profile } = useAuth()
  const [courses, setCourses] = useState<Course[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [mine, setMine] = useState<Row[]>([])
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function load() {
    const [c, s, a] = await Promise.all([
      supabase.from('courses').select('id,code,title,lecturer_id,join_code').order('code'),
      supabase.from('sessions').select(SESSION_COLS).order('starts_at', { ascending: false }).limit(100),
      supabase.from('attendance').select('session_id,checked_in_at,distance_m').order('checked_in_at', { ascending: false }),
    ])
    setCourses((c.data ?? []) as Course[])
    setSessions((s.data ?? []) as Session[])
    setMine((a.data ?? []) as Row[])
  }
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t) }, [])

  async function join(e: FormEvent) {
    e.preventDefault(); setMsg(null)
    const { error } = await supabase.rpc('join_course', { p_join_code: code })
    if (error) return setMsg({ ok: false, text: errMsg(error) })
    setCode(''); setMsg({ ok: true, text: 'Joined!' }); load()
  }

  const now = Date.now()
  const done = new Set(mine.map((m) => m.session_id))
  const open = sessions.filter((s) => new Date(s.starts_at).getTime() <= now && new Date(s.ends_at).getTime() >= now)
  const courseName = (id: string) => courses.find((c) => c.id === id)?.code ?? ''
  const past = sessions.filter((s) => new Date(s.ends_at).getTime() < now)

  return (
    <div className="stack">
      <h1>Hi {profile?.full_name?.split(' ')[0] || 'there'}</h1>

      <section className="card">
        <h2>Open now</h2>
        {open.length === 0 && <p className="muted">No class is open for check-in right now. Your lecturer's QR code will bring you straight here.</p>}
        {open.map((s) => (
          <div key={s.id} className="row">
            <div>
              <b>{courseName(s.course_id)}</b> {s.title && <>· {s.title}</>}
              <div className="muted small">{s.venue_name || 'Class location'} · closes {new Date(s.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
            </div>
            {done.has(s.id)
              ? <span className="pill ok">✓ Present</span>
              : <Link className="btn primary" to={`/checkin/${s.id}`}>Check in</Link>}
          </div>
        ))}
      </section>

      <section className="card">
        <h2>My courses</h2>
        {courses.map((c) => {
          const cs = past.filter((s) => s.course_id === c.id)
          const attended = cs.filter((s) => done.has(s.id)).length
          return (
            <div key={c.id} className="row">
              <div><b>{c.code}</b> <span className="muted">{c.title}</span></div>
              <span className="small muted">{cs.length ? `${attended}/${cs.length} attended` : 'no past classes'}</span>
            </div>
          )
        })}
        <form onSubmit={join} className="inline">
          <input placeholder="Course join code e.g. A1B2C3" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required />
          <button>Join course</button>
        </form>
        {msg && <div className={msg.ok ? 'ok' : 'error'}>{msg.text}</div>}
      </section>
    </div>
  )
}
