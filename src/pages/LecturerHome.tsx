import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase, errMsg, type Course } from '../lib/supabase'
import { useAuth } from '../auth'
import Loader from '../components/Loader'

export default function LecturerHome() {
  const { session } = useAuth()
  const [courses, setCourses] = useState<Course[]>([])
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [err, setErr] = useState('')
  const [loaded, setLoaded] = useState(false)

  async function load() {
    const { data } = await supabase.from('courses').select('id,code,title,lecturer_id,join_code')
      .eq('lecturer_id', session!.user.id).order('code')
    setCourses((data ?? []) as Course[])
    setLoaded(true)
  }
  useEffect(() => { load() }, [])

  async function create(e: FormEvent) {
    e.preventDefault(); setErr('')
    const { error } = await supabase.from('courses').insert({ code: code.trim().toUpperCase(), title: title.trim(), lecturer_id: session!.user.id })
    if (error) return setErr(errMsg(error))
    setCode(''); setTitle(''); load()
  }

  if (!loaded) return <Loader label="Loading your courses" />

  return (
    <div className="stack">
      <div>
        <h1>My courses</h1>
        <p className="muted small" style={{ margin: '4px 0 0' }}>Open a course to start a class session and show the check-in QR.</p>
      </div>
      <section className="card">
        {courses.length === 0 && <p className="muted">No courses yet — create your first one below.</p>}
        {courses.map((c) => (
          <Link key={c.id} to={`/course/${c.id}`} className="row link-row">
            <div><b>{c.code}</b> <span className="muted">{c.title}</span></div>
            <span className="small muted">Join code <code>{c.join_code}</code></span>
          </Link>
        ))}
      </section>
      <section className="card">
        <h2>New course</h2>
        <form onSubmit={create} className="inline">
          <input placeholder="Code e.g. CSCD 415" required value={code} onChange={(e) => setCode(e.target.value)} />
          <input placeholder="Title" required value={title} onChange={(e) => setTitle(e.target.value)} />
          <button className="primary">Create</button>
        </form>
        {err && <div className="error">{err}</div>}
      </section>
    </div>
  )
}
