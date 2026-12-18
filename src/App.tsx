import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { supabase } from './lib/supabase'
import Login from './pages/Login'
import StudentHome from './pages/StudentHome'
import CheckIn from './pages/CheckIn'
import LecturerHome from './pages/LecturerHome'
import CoursePage from './pages/CoursePage'
import LiveSession from './pages/LiveSession'

function Shell() {
  const { session, profile, loading } = useAuth()
  if (loading) return <div className="center muted">Loading…</div>
  // Not signed in: show login on any URL, so a scanned QR link resumes after sign-in.
  if (!session) return <Login />
  if (!profile) return <div className="center muted">Loading profile…</div>

  const staff = profile.role === 'lecturer' || profile.role === 'admin'
  return (
    <>
      <header className="top">
        <Link to="/" className="brand"><span className="pin">◉</span> Geo-Attendance</Link>
        <div className="inline tight small">
          <span className="muted">{profile.full_name} · {profile.role}</span>
          <button className="small-btn" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="/" element={staff ? <LecturerHome /> : <StudentHome />} />
          <Route path="/checkin/:sessionId" element={<CheckIn />} />
          {staff && <Route path="/course/:courseId" element={<CoursePage />} />}
          {staff && <Route path="/live/:sessionId" element={<LiveSession />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Shell />
      </BrowserRouter>
    </AuthProvider>
  )
}
