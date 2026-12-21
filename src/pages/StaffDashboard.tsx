import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth } from '../auth'
import Loader from '../components/Loader'
import { Ring, Meter } from './StudentDashboard'
import { Alert, Book, Camera, Radio, Users } from '../components/Icons'

interface Dash {
  totals: { courses: number; students: number; sessions_held: number; sessions_week: number; avg_pct: number | null
    below75: number; flagged_week: number; face_alerts: number }
  courses: { id: string; code: string; title: string; students: number; sessions_held: number; avg_pct: number | null; below75: number }[]
  live: { session_id: string; code: string; title: string | null; venue_name: string | null; ends_at: string; present: number; enrolled: number }[]
  recent: { session_id: string; course_id: string; code: string; title: string | null; starts_at: string; present: number; enrolled: number }[]
  at_risk: { name: string; index: string; code: string; course_id: string; attended: number; held: number; pct: number }[]
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const short = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' })

export default function StaffDashboard() {
  const { profile } = useAuth()
  const [d, setD] = useState<Dash | null>(null)
  const [err, setErr] = useState('')

  async function load() {
    const { data, error } = await supabase.rpc('staff_dashboard')
    if (error) { if (!d) setErr(errMsg(error)); return } // keep the last numbers on a weak connection
    setErr(''); setD(data as Dash)
  }
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t) }, [])

  if (!d && err) return <div className="stack"><h1>Dashboard</h1><div className="error">{err}</div><button onClick={load}>Try again</button></div>
  if (!d) return <Loader label="Loading your dashboard" />
  const t = d.totals
  const first = profile?.full_name?.split(' ')[0]

  return (
    <div className="stack dash">
      <div className="inline" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{first ? `Hello, ${first}` : 'Dashboard'}</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            {new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })} · your courses at a glance
          </p>
        </div>
        <Link to="/courses" className="btn primary">Start a session</Link>
      </div>

      {d.live.map((s) => (
        <section key={s.session_id} className="hero live-card">
          <div className="inline"><span className="pill live"><Radio size={12} /> Live now</span><span className="sub">ends {time(s.ends_at)}</span></div>
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ margin: 0 }}>{s.code}{s.title ? ` · ${s.title}` : ''}</h2>
              <div className="sub">{s.venue_name || 'Class location'}</div>
            </div>
            <div className="live-count"><b>{s.present}</b><span>/{s.enrolled} checked in</span></div>
          </div>
          <Link to={`/live/${s.session_id}`} className="btn lemon">Open live session</Link>
        </section>
      ))}

      <section className="stats">
        <div className="stat big">
          <Ring pct={t.avg_pct} />
          <div>
            <div className="k">Average attendance</div>
            <div className="small muted">{t.sessions_held ? `across ${t.sessions_held} classes held` : 'No classes held yet'}</div>
          </div>
        </div>
        <div className="stat"><div className="v">{t.students}</div><div className="k">Students</div></div>
        <div className="stat"><div className="v">{t.sessions_week}</div><div className="k">Classes this week</div></div>
        <div className="stat"><div className="v">{t.courses}</div><div className="k">Courses</div></div>
      </section>

      <section className="alerts">
        <a href="#at-risk" className={`alert-tile${t.below75 ? ' warn' : ''}`}><Users size={20} /><div><b>{t.below75}</b><span>below 75%</span></div></a>
        <div className={`alert-tile${t.flagged_week ? ' warn' : ''}`}><Alert size={20} /><div><b>{t.flagged_week}</b><span>flagged check-ins this week</span></div></div>
        <div className={`alert-tile${t.face_alerts ? ' bad' : ''}`}><Camera size={20} /><div><b>{t.face_alerts}</b><span>face alerts (30 days)</span></div></div>
      </section>

      <div className="dash-grid">
        <section className="card">
          <h2>Last {d.recent.length || ''} classes</h2>
          {d.recent.length === 0 && <p className="muted small">Attendance for each class will chart here once you've held one.</p>}
          {d.recent.length > 0 && (
            <div className="bars" role="img" aria-label="Share of students present in each recent class">
              {d.recent.map((s) => {
                const pct = s.enrolled ? Math.round((100 * s.present) / s.enrolled) : 0
                return (
                  <Link key={s.session_id} to={`/course/${s.course_id}`} className="bar-col"
                    title={`${s.code}${s.title ? ' · ' + s.title : ''} · ${short(s.starts_at)}: ${s.present}/${s.enrolled}`}>
                    <span className="pct">{pct}%</span>
                    <span className="track"><span className={pct >= 75 ? 'ok' : pct >= 50 ? 'mid' : 'low'} style={{ height: `${Math.max(pct, 2)}%` }} /></span>
                    <span className="lbl">{short(s.starts_at)}</span>
                  </Link>
                )
              })}
            </div>
          )}
        </section>

        <section className="card" id="at-risk">
          <h2>Students below 75%</h2>
          {d.at_risk.length === 0 && <p className="muted small">Nobody is below 75% right now.</p>}
          {d.at_risk.map((s) => (
            <Link key={s.index + s.course_id} to={`/course/${s.course_id}`} className="row link-row">
              <div className="grow"><b>{s.name}</b><div className="small muted">{s.index} · {s.code}</div></div>
              <span className="pill" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>{s.attended}/{s.held} · {s.pct}%</span>
            </Link>
          ))}
          {t.below75 > d.at_risk.length && <p className="small muted">Showing {d.at_risk.length} of {t.below75}. Open a course for the full list.</p>}
        </section>
      </div>

      <section className="card">
        <div className="inline" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Courses</h2>
          <Link to="/courses" className="small" style={{ fontWeight: 700 }}>Manage courses</Link>
        </div>
        {d.courses.length === 0 && (
          <div className="empty"><Book size={28} /><p>No courses yet. <Link to="/courses">Create your first course</Link>.</p></div>
        )}
        {d.courses.map((c) => (
          <Link key={c.id} to={`/course/${c.id}`} className="row link-row course-row">
            <div className="grow">
              <b>{c.code}</b> <span className="small muted">{c.title}</span>
              <div className="small muted">{c.students} students · {c.sessions_held} classes{c.below75 ? ` · ${c.below75} below 75%` : ''}</div>
            </div>
            <div className="course-meter"><Meter pct={c.avg_pct} /><b>{c.avg_pct === null ? '–' : `${c.avg_pct}%`}</b></div>
          </Link>
        ))}
      </section>
    </div>
  )
}
