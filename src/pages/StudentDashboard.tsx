import { Link } from 'react-router-dom'
import { stayWindow } from '../lib/supabase'
import { useStudentData, countedSessions, StudentTabs } from './StudentHome'
import { Alert, Calendar, Check } from '../components/Icons'
import Loader from '../components/Loader'

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })

export function Ring({ pct, size = 92, label }: { pct: number | null; size?: number; label?: string }) {
  const r = 40, c = 2 * Math.PI * r, v = pct ?? 0
  const tone = pct === null ? 'var(--line)' : v >= 75 ? 'var(--ok-line)' : v >= 50 ? 'var(--lemon)' : 'var(--danger)'
  return (
    <svg className="ring" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={label ?? (pct === null ? 'No classes yet' : `${v}%`)}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--tint)" strokeWidth="11" />
      <circle cx="50" cy="50" r={r} fill="none" stroke={tone} strokeWidth="11" strokeLinecap="round"
        strokeDasharray={`${(c * v) / 100} ${c}`} transform="rotate(-90 50 50)" />
      <text x="50" y="50" textAnchor="middle" dominantBaseline="central" fontSize="22" fontWeight="800" fill="var(--ink)">
        {pct === null ? '–' : `${v}%`}
      </text>
    </svg>
  )
}

export function Meter({ pct }: { pct: number | null }) {
  const v = pct ?? 0
  return (
    <div className="meter" aria-hidden="true">
      <div className={v >= 75 ? 'ok' : v >= 50 ? 'mid' : 'low'} style={{ width: `${pct === null ? 0 : Math.max(v, 3)}%` }} />
      <span className="goal" title="75% minimum" />
    </div>
  )
}

export default function StudentDashboard() {
  const d = useStudentData()
  if (!d.loaded) return <Loader label="Loading your dashboard" />

  const now = Date.now()
  const done = new Map(d.mine.map((m) => [m.session_id, m]))
  const course = (id: string) => d.courses.find((c) => c.id === id)
  const open = d.sessions.filter((s) => new Date(s.starts_at).getTime() <= now && new Date(s.ends_at).getTime() >= now)
  const stayDue = d.sessions.filter((s) => {
    const w = stayWindow(s), a = done.get(s.id)
    return w && a && !a.stayed_at && now >= w.opens && now <= w.closes + 2 * 60000
  })

  const perCourse = d.courses.map((c) => {
    const held = countedSessions(d, c.id, now)
    const attended = held.filter((s) => done.has(s.id)).length
    return { c, held: held.length, attended, pct: held.length ? Math.round((100 * attended) / held.length) : null }
  })
  const held = perCourse.reduce((n, x) => n + x.held, 0)
  const attended = perCourse.reduce((n, x) => n + x.attended, 0)
  const overall = held ? Math.round((100 * attended) / held) : null
  const low = perCourse.filter((x) => x.pct !== null && x.pct < 75)

  // every counted class, newest first
  const history = d.courses.flatMap((c) => countedSessions(d, c.id, now))
    .sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime())
  let streak = 0
  for (const s of history) { if (done.has(s.id)) streak++; else break }
  const weekAgo = now - 7 * 864e5
  const week = history.filter((s) => new Date(s.starts_at).getTime() > weekAgo)
  const weekIn = week.filter((s) => done.has(s.id)).length
  const last = history.slice(0, 12).reverse()

  return (
    <div className="stack dash">
      {stayDue.map((s) => (
        <section key={'stay' + s.id} className="hero" style={{ background: 'var(--lemon)', color: 'var(--navy)' }}>
          <span className="pill" style={{ alignSelf: 'flex-start', background: 'var(--navy)', color: '#fff' }}>End-of-class check</span>
          <h2 style={{ color: 'var(--navy)', margin: 0 }}>Confirm you're still in {course(s.course_id)?.code ?? 'class'}</h2>
          <div>Closes at {time(s.class_ends_at!)}.</div>
          <Link className="btn primary" to={`/stay/${s.id}`}>Confirm now</Link>
        </section>
      ))}
      {open.map((s) => {
        const got = done.get(s.id)
        return (
          <section key={s.id} className="hero">
            <div className="inline">
              {got ? <span className="pill ok">Present · {time(got.checked_in_at)}</span> : <span className="pill live">Open now</span>}
              <span className="sub">closes {time(s.ends_at)}</span>
            </div>
            <h2 style={{ margin: 0 }}>{course(s.course_id)?.code ?? 'Class'}{s.title ? ` · ${s.title}` : ''}</h2>
            <div className="sub">{s.venue_name || 'Class location'}</div>
            {!got && <Link className="btn lemon big" to={`/checkin/${s.id}`}>Check in now</Link>}
          </section>
        )
      })}
      {open.length === 0 && stayDue.length === 0 && (
        <section className="card inline" style={{ flexWrap: 'nowrap' }}>
          <span className="tile-ico"><Calendar size={22} /></span>
          <div className="grow">
            <b>No class open right now</b>
            <div className="small muted">When your TA starts a session, scan the QR on the screen to check in.</div>
          </div>
        </section>
      )}

      <section className="stats">
        <div className="stat big">
          <Ring pct={overall} />
          <div>
            <div className="k">Overall attendance</div>
            <div className="small muted">{held ? `${attended} of ${held} classes` : 'No classes held yet'}</div>
          </div>
        </div>
        <div className="stat"><div className="v">{weekIn}<small>/{week.length}</small></div><div className="k">This week</div></div>
        <div className="stat"><div className="v">{streak}</div><div className="k">Class streak</div></div>
        <div className="stat"><div className="v">{d.courses.length}</div><div className="k">Courses</div></div>
      </section>

      {low.length > 0 && (
        <section className="warn-card">
          <Alert size={20} />
          <div>
            <b>Below 75% in {low.map((x) => x.c.code).join(', ')}</b>
            <div className="small">Most departments expect at least 75% attendance. Attend the next classes to bring it up.</div>
          </div>
        </section>
      )}

      <div className="dash-grid">
        <section className="card">
          <h2>Attendance by course</h2>
          {perCourse.length === 0 && <p className="muted small">Join a course from the <Link to="/courses">Courses</Link> page to see it here.</p>}
          {perCourse.map((x) => (
            <div key={x.c.id} className="meter-row">
              <div className="inline" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                <div className="grow"><b>{x.c.code}</b> <span className="small muted">{x.c.title}</span></div>
                <b className={x.pct !== null && x.pct < 75 ? 'bad' : ''}>{x.pct === null ? '–' : `${x.pct}%`}</b>
              </div>
              <Meter pct={x.pct} />
              <div className="small muted">{x.held ? `${x.attended} of ${x.held} classes` : 'No classes yet'}</div>
            </div>
          ))}
          {perCourse.length > 0 && <div className="small muted legend"><span className="goal-key" /> 75% minimum</div>}
        </section>

        <section className="card">
          <h2>Recent classes</h2>
          {last.length === 0 && <p className="muted small">Your last classes will show here.</p>}
          {last.length > 0 && (
            <div className="dots" role="img" aria-label={`Last ${last.length} classes: ${last.filter((s) => done.has(s.id)).length} attended`}>
              {last.map((s) => <span key={s.id} className={done.has(s.id) ? 'in' : ''} title={`${course(s.course_id)?.code} · ${day(s.starts_at)}`} />)}
            </div>
          )}
          {history.slice(0, 5).map((s) => {
            const got = done.get(s.id)
            return (
              <div key={s.id} className="row">
                <div className="grow">
                  <b>{course(s.course_id)?.code ?? 'Class'}</b>{s.title && <span className="muted"> · {s.title}</span>}
                  <div className="small muted">{day(s.starts_at)}</div>
                </div>
                {got ? <span className="pill ok"><Check size={12} /> Present</span> : <span className="pill closed">Absent</span>}
              </div>
            )
          })}
          {history.length > 5 && <Link to="/history" className="small" style={{ display: 'inline-block', marginTop: 10, fontWeight: 700 }}>See all history</Link>}
        </section>
      </div>
      <StudentTabs />
    </div>
  )
}
