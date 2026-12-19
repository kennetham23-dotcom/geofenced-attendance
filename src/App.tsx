import { useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { supabase } from './lib/supabase'
import Logo from './components/Logo'
import Loader from './components/Loader'
import { Download, Logout } from './components/Icons'
import Login from './pages/Login'
import StudentHome from './pages/StudentHome'
import CheckIn from './pages/CheckIn'
import LecturerHome from './pages/LecturerHome'
import CoursePage from './pages/CoursePage'
import LiveSession from './pages/LiveSession'
import FaceSetup from './pages/FaceSetup'
import StayCheck from './pages/StayCheck'
import StaffAdmin from './pages/StaffAdmin'
import ResetPassword from './pages/ResetPassword'
import SetPassword from './pages/SetPassword'
import Install from './pages/Install'
import MapPicker from './components/MapPicker'
import { isInstalled } from './lib/install'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning,' : h < 17 ? 'Good afternoon,' : 'Good evening,'
}

function signOut() {
  if (confirm('Sign out?')) supabase.auth.signOut()
}

function StaffShell() {
  const { profile } = useAuth()
  const { pathname } = useLocation()
  const onCourses = pathname === '/' || pathname.startsWith('/course')
  const isAdmin = profile?.role === 'admin'
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    if (!isAdmin) return
    supabase.rpc('list_staff').then(({ data }) =>
      setWaiting(((data ?? []) as { role: string }[]).filter((r) => r.role === 'pending').length))
  }, [isAdmin, pathname])
  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <Link to="/" className="brand"><Logo /><span>Geo-Attendance</span></Link>
        <Link to="/" className={onCourses ? 'on' : ''}>Courses</Link>
        {isAdmin && <Link to="/lecturers" className={pathname === '/lecturers' ? 'on' : ''}>Lecturers{waiting > 0 && <span className="pill live" style={{ marginLeft: 6 }}>{waiting}</span>}</Link>}
        {pathname.startsWith('/live') && <a className="on" aria-current="page">Live session</a>}
        {!isInstalled() && <Link to="/install">Install app</Link>}
        <button className="nav" onClick={signOut}>Sign out</button>
        <div className="who">{profile?.full_name || 'Staff'} · {profile?.role}</div>
      </nav>
      <div className="content">
        <main>
          <Routes>
            <Route path="/" element={<LecturerHome />} />
            <Route path="/course/:courseId" element={<CoursePage />} />
            <Route path="/live/:sessionId" element={<LiveSession />} />
            <Route path="/checkin/:sessionId" element={<CheckIn />} />
            {isAdmin && <Route path="/lecturers" element={<StaffAdmin />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}

/** Students must register their face (3 selfies) before using the app; then they return to where they were going. */
function RequireFace({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const { pathname, search } = useLocation()
  const [enrolled, setEnrolled] = useState<boolean | null>(null)
  useEffect(() => {
    if (!session) return
    supabase.from('face_refs').select('id', { count: 'exact', head: true }).eq('student_id', session.user.id)
      .then(({ count, error }) => setEnrolled(error ? true : (count ?? 0) > 0))
  }, [session?.user.id, pathname])
  if (enrolled === null) return <Loader label="Checking your face setup" />
  if (!enrolled) return <Navigate to={`/face-setup?next=${encodeURIComponent(pathname + search)}`} replace />
  return <>{children}</>
}

function StudentShell() {
  const { profile } = useAuth()
  return (
    <>
      <header className="s-head">
        <Link to="/" aria-label="Home"><Logo /></Link>
        <div className="grow">
          <div className="hello">{greeting()}</div>
          <div className="name">{profile?.full_name?.split(' ')[0] || 'Student'}</div>
        </div>
        {!isInstalled() && <Link to="/install" className="icon-btn" aria-label="Install the app" title="Install the app"><Download /></Link>}
        <button className="icon-btn" aria-label="Sign out" onClick={signOut}><Logout /></button>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<RequireFace><StudentHome /></RequireFace>} />
          <Route path="/checkin/:sessionId" element={<RequireFace><CheckIn /></RequireFace>} />
          <Route path="/stay/:sessionId" element={<RequireFace><StayCheck /></RequireFace>} />
          <Route path="/face-setup" element={<FaceSetup />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  )
}

function Shell() {
  const { session, profile, profileChecked, loading } = useAuth()
  const { pathname } = useLocation()
  const resetCode = pathname.match(/^\/reset\/([A-Za-z0-9]{12,24})\/?$/)?.[1]
  if (resetCode) return <ResetPassword code={resetCode} />
  if (pathname === '/install') return <Install />
  // TEMPORARY: public map preview for testing the detailed map (remove after testing)
  if (pathname === '/map-preview') return <MapPreview />
  if (loading) return <Loader full />
  // Landing page for the invite and forgot-password emails.
  if (pathname === '/set-password') return <SetPassword />
  // Not signed in: show login on any URL, so a scanned QR link resumes after sign-in.
  if (!session) return <Login />
  if (!profile && profileChecked) return (
    <div className="center">
      <div className="card narrow stack" style={{ textAlign: 'center' }}>
        <h2 style={{ margin: 0 }}>Account not found</h2>
        <p className="muted small" style={{ margin: 0 }}>This sign-in no longer matches an account. Sign out and sign in again with your index number or staff email.</p>
        <button className="primary big" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  )
  if (!profile) return <Loader full label="Loading your profile" />
  if (profile.role === 'pending') return <WaitingForApproval />
  return profile.role === 'lecturer' || profile.role === 'admin' ? <StaffShell /> : <StudentShell />
}

function WaitingForApproval() {
  const { profile, refreshProfile } = useAuth()
  const [checking, setChecking] = useState(false)
  // Check again every 30 s so the app opens by itself once the admin approves.
  useEffect(() => { const t = setInterval(refreshProfile, 30000); return () => clearInterval(t) }, [refreshProfile])
  return (
    <div className="center">
      <div className="card narrow stack" style={{ textAlign: 'center', alignItems: 'center' }}>
        <Logo size="lg" />
        <h2 style={{ margin: 0 }}>Waiting for approval</h2>
        <p className="muted small" style={{ margin: 0 }}>
          Thanks{profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}. Your lecturer account has been created. The admin needs to approve it before you can open courses. This page opens by itself once you're approved.
        </p>
        <button className="primary big" style={{ width: '100%' }} disabled={checking}
          onClick={async () => { setChecking(true); await refreshProfile(); setChecking(false) }}>{checking ? 'Checking…' : 'Check again'}</button>
        <button className="linklike small" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  )
}

function MapPreview() {
  const [log, setLog] = useState<string[]>([])
  useEffect(() => {
    const f = () => setLog([...((window as unknown as { __mapDbg?: string[] }).__mapDbg ?? [])])
    window.addEventListener('mapdbg', f); f()
    let gl = 'no'; try { gl = document.createElement('canvas').getContext('webgl2') ? 'webgl2' : document.createElement('canvas').getContext('webgl') ? 'webgl1' : 'none' } catch { gl = 'err' }
    ;(window as unknown as { __mapDbg?: string[] }).__mapDbg?.push('webgl: ' + gl); f()
    return () => window.removeEventListener('mapdbg', f)
  }, [])
  return <div style={{ padding: 12 }}>
    <MapPicker value={{ lat: 5.6508, lng: -0.1869 }} radius={60} onChange={() => {}} height={560} />
    <pre style={{ fontSize: 11, whiteSpace: 'pre-wrap' }}>{log.join('\n')}</pre>
  </div>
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
