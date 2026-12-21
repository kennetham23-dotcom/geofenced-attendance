import { useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { supabase } from './lib/supabase'
import Logo from './components/Logo'
import Loader from './components/Loader'
import { Book, Clock, Download, Grid, Logout, QrScan, Radio, Users } from './components/Icons'
import { Burger, Drawer, ThemeChip, ThemeSwitch, useMenu } from './components/Menu'
import StaffDashboard from './pages/StaffDashboard'
import StudentDashboard from './pages/StudentDashboard'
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
  const menu = useMenu()
  const onCourses = pathname.startsWith('/course')
  const isAdmin = profile?.role === 'admin'
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    if (!isAdmin) return
    supabase.rpc('list_staff').then(({ data }) =>
      setWaiting(((data ?? []) as { role: string }[]).filter((r) => r.role === 'pending').length))
  }, [isAdmin, pathname])
  const role = profile?.role === 'admin' ? 'Admin' : 'Teaching Assistant'
  return (
    <div className="app">
      <header className="topbar">
        <Burger open={menu.open} onClick={menu.toggle} />
        <Link to="/" className="brand"><Logo /><span>Geo-Attendance</span></Link>
        <div className="grow" />
        <span className="who-chip">{profile?.full_name || 'Staff'} · {role}</span>
      </header>
      <div className="app-body">
        <Drawer {...menu} onClose={menu.close}>
          <Link to="/" className="brand"><Logo /><span>Geo-Attendance</span></Link>
          <Link to="/" className={pathname === '/' ? 'on' : ''}><Grid /> Dashboard</Link>
          <Link to="/courses" className={onCourses ? 'on' : ''}><Book /> Courses</Link>
          {isAdmin && <Link to="/lecturers" className={pathname === '/lecturers' ? 'on' : ''}><Users /> Teaching Assistants{waiting > 0 && <span className="pill live" style={{ marginLeft: 'auto' }}>{waiting}</span>}</Link>}
          {pathname.startsWith('/live') && <a className="on" aria-current="page"><Radio /> Live session</a>}
          {!isInstalled() && <Link to="/install"><Download /> Install app</Link>}
          <ThemeSwitch />
          <button className="nav" onClick={signOut}><Logout /> Sign out</button>
          <div className="who">{profile?.full_name || 'Staff'} · {role}</div>
        </Drawer>
        <div className="content">
          <main>
            <Routes>
              <Route path="/" element={<StaffDashboard />} />
              <Route path="/courses" element={<LecturerHome />} />
              <Route path="/course/:courseId" element={<CoursePage />} />
              <Route path="/live/:sessionId" element={<LiveSession />} />
              <Route path="/checkin/:sessionId" element={<CheckIn />} />
              {isAdmin && <Route path="/lecturers" element={<StaffAdmin />} />}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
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
  const { pathname } = useLocation()
  const menu = useMenu(true)
  const on = (p: string) => (pathname === p ? 'on' : '')
  return (
    <>
      <header className="s-head">
        <Burger open={menu.open} onClick={menu.toggle} />
        <Link to="/" aria-label="Home"><Logo /></Link>
        <div className="grow">
          <div className="hello">{greeting()}</div>
          <div className="name">{profile?.full_name?.split(' ')[0] || 'Student'}</div>
        </div>
      </header>
      <Drawer {...menu} onClose={menu.close}>
        <Link to="/" className="brand"><Logo /><span>Geo-Attendance</span></Link>
        <Link to="/" className={on('/')}><Grid /> Dashboard</Link>
        <Link to="/today" className={on('/today')}><QrScan /> Check in</Link>
        <Link to="/courses" className={on('/courses')}><Book /> My courses</Link>
        <Link to="/history" className={on('/history')}><Clock /> History</Link>
        {!isInstalled() && <Link to="/install"><Download /> Install app</Link>}
        <ThemeSwitch />
        <button className="nav" onClick={signOut}><Logout /> Sign out</button>
        <div className="who">{profile?.full_name || 'Student'}{profile?.index_number ? ` · ${profile.index_number}` : ''}</div>
      </Drawer>
      <main>
        <Routes>
          <Route path="/" element={<RequireFace><StudentDashboard /></RequireFace>} />
          <Route path="/today" element={<RequireFace><StudentHome tab="today" /></RequireFace>} />
          <Route path="/courses" element={<RequireFace><StudentHome tab="courses" /></RequireFace>} />
          <Route path="/history" element={<RequireFace><StudentHome tab="history" /></RequireFace>} />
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
  const { session, profile, profileChecked, loading, profileError, refreshProfile } = useAuth()
  const { pathname } = useLocation()
  const resetCode = pathname.match(/^\/reset\/([A-Za-z0-9]{12,24})\/?$/)?.[1]
  if (resetCode) return <ResetPassword code={resetCode} />
  if (pathname === '/install') return <Install />
  if (loading) return <Loader full />
  // Landing page for the invite and forgot-password emails.
  if (pathname === '/set-password') return <SetPassword />
  // Not signed in: show login on any URL, so a scanned QR link resumes after sign-in.
  if (!session) return <><Login /><ThemeChip /></>
  if (!profile && profileError) return (
    <div className="center">
      <div className="card narrow stack" style={{ textAlign: 'center', alignItems: 'center' }}>
        <Logo size="lg" />
        <h2 style={{ margin: 0 }}>Can't connect</h2>
        <p className="muted small" style={{ margin: 0 }}>Geo-Attendance couldn't reach the server. Check your internet connection, then try again.</p>
        <button className="primary big" style={{ width: '100%' }} onClick={() => refreshProfile()}>Try again</button>
        <button className="linklike small" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  )
  if (!profile && profileChecked) return (
    <div className="center">
      <div className="card narrow stack" style={{ textAlign: 'center' }}>
        <h2 style={{ margin: 0 }}>Account not found</h2>
        <p className="muted small" style={{ margin: 0 }}>This sign-in no longer matches an account. Sign out and sign in again with your index number or your Teaching Assistant email.</p>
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
          Thanks{profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}. Your Teaching Assistant account has been created. The admin needs to approve it before you can open courses. This page opens by itself once you're approved.
        </p>
        <button className="primary big" style={{ width: '100%' }} disabled={checking}
          onClick={async () => { setChecking(true); await refreshProfile(); setChecking(false) }}>{checking ? 'Checking…' : 'Check again'}</button>
        <button className="linklike small" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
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
