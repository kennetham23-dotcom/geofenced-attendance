import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase, errMsg } from '../lib/supabase'
import { compressImage } from '../lib/geo'
import { describeFace, preloadFace, readPose } from '../lib/face'
import { useAuth } from '../auth'
import { Camera, Check } from '../components/Icons'

interface Shot { blob: Blob; url: string; descriptor: number[] }

// The three reference angles, captured in this order
const STEPS = [
  { label: 'Front', say: 'Look straight at the camera' },
  { label: 'Left', say: 'Slowly turn your head to the left' },
  { label: 'Right', say: 'Now slowly turn your head to the right' },
]
const FORWARD_MAX = 0.12   // |yaw| below this = facing the camera
const TURN_MIN = 0.22      // |yaw| above this = clearly turned
const TURN_MAX = 0.7       // beyond this the face is too side-on to recognise well
const HOLD_FRAMES = 3      // pose must hold for this many checks (~0.8 s) before the photo is taken

export default function FaceSetup() {
  const { session } = useAuth()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const next = params.get('next') || '/'
  const [mode, setMode] = useState<'camera' | 'upload'>('camera')
  const [shots, setShots] = useState<(Shot | null)[]>([null, null, null])
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => { preloadFace() }, [])

  async function save() {
    if (!session || shots.some((s) => !s)) return
    setSaving(true); setErr('')
    try {
      const stamp = Date.now()
      const faces = []
      for (let i = 0; i < 3; i++) {
        const path = `${session.user.id}/ref-${stamp}-${STEPS[i].label.toLowerCase()}.jpg`
        const up = await supabase.storage.from('selfies').upload(path, shots[i]!.blob, { contentType: 'image/jpeg', upsert: true })
        if (up.error) throw up.error
        faces.push({ path, descriptor: shots[i]!.descriptor })
      }
      const { error } = await supabase.rpc('enroll_face', { p_faces: faces })
      if (error) throw error
      nav(next, { replace: true })
    } catch (e) {
      setErr(errMsg(e))
    } finally {
      setSaving(false)
    }
  }

  const done = shots.every(Boolean)

  return (
    <div className="stack">
      <section className="hero">
        <span className="pill live" style={{ alignSelf: 'flex-start' }}>One-time setup</span>
        <h1>Set up your face check</h1>
        <div className="sub">We'll take 3 photos of your face: front, left and right. Each time you check in, your selfie is compared with these, so only you can sign your attendance, on any phone or browser.</div>
      </section>

      {!done && mode === 'camera' && (
        <GuidedCamera
          onShot={(i, shot) => setShots((s) => s.map((x, j) => (j === i ? shot : x)))}
          step={shots.findIndex((s) => !s)}
          onUnavailable={(why) => { setErr(why); setMode('upload') }}
        />
      )}
      {!done && mode === 'upload' && <ManualShots shots={shots} setShots={setShots} setErr={setErr} />}

      <div className="tiles">
        {STEPS.map((st, i) => (
          <div key={st.label} className={`tile${shots[i] ? '' : ' todo'}`} style={{ alignItems: 'center', textAlign: 'center' }}>
            {shots[i]
              ? <img src={shots[i]!.url} alt={`${st.label} photo`} className="selfie" style={{ width: 60, height: 60, transform: 'scaleX(-1)' }} />
              : <span className="ic" style={{ width: 60, height: 60 }}><Camera size={22} /></span>}
            <span className="t">{shots[i] ? <><Check size={12} /> {st.label}</> : st.label}</span>
          </div>
        ))}
      </div>

      {err && <div className="error">{err}</div>}

      {done && (
        <>
          <button className="primary big" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save my face'}</button>
          <button disabled={saving} onClick={() => { setShots([null, null, null]); setErr('') }}>Start again</button>
        </>
      )}
      <p className="small muted" style={{ margin: 0, textAlign: 'center' }}>
        Good light, no sunglasses or face covering. Photos are only visible to you and your lecturers.
      </p>
    </div>
  )
}

/** Live front camera that guides the student through front → left → right and takes each photo automatically. */
function GuidedCamera({ step, onShot, onUnavailable }: {
  step: number
  onShot: (i: number, s: Shot) => void
  onUnavailable: (why: string) => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [hint, setHint] = useState('Starting camera…')
  const [hold, setHold] = useState(0)
  const [flash, setFlash] = useState(false)
  const stepRef = useRef(step)
  const turnSign = useRef(0) // which way "left" was, so "right" must be the opposite turn
  stepRef.current = step

  useEffect(() => {
    let stream: MediaStream | null = null
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    let held = 0
    let busy = false

    async function tick() {
      if (stop) return
      const v = video.current
      const i = stepRef.current
      if (!v || i < 0 || busy || v.readyState < 2) { timer = setTimeout(tick, 250); return }
      try {
        const pose = await readPose(v)
        if (import.meta.env.DEV || (window as unknown as { __faceDebug?: boolean }).__faceDebug) console.debug('pose', pose)
        if (stop) return
        let good = false
        if (!pose) setHint('Move your face into the circle')
        else if (pose.size < 0.22) setHint('Come a little closer')
        else if (pose.size > 0.75) setHint('Move the phone a bit further away')
        else if (Math.abs(pose.cx - 0.5) > 0.2 || Math.abs(pose.cy - 0.5) > 0.22) setHint('Centre your face in the circle')
        else if (i === 0) {
          good = Math.abs(pose.yaw) < FORWARD_MAX
          setHint(good ? 'Hold still…' : STEPS[0].say)
        } else {
          const a = Math.abs(pose.yaw), sign = Math.sign(pose.yaw)
          const wantSign = i === 2 ? -turnSign.current : 0
          if (a > TURN_MAX) setHint('Too far, turn back a little')
          else if (a > TURN_MIN && (wantSign === 0 || sign === wantSign)) { good = true; setHint('Hold still…') }
          else setHint(STEPS[i].say)
        }
        held = good ? held + 1 : 0
        setHold(held)
        if (held >= HOLD_FRAMES && pose) {
          busy = true; held = 0; setHold(0); setHint('Got it, checking the photo…')
          const blob = await grab(v)
          setFlash(true); setTimeout(() => setFlash(false), 180)
          try {
            const descriptor = await describeFace(blob)
            if (i === 1) turnSign.current = Math.sign(pose.yaw)
            onShot(i, { blob, url: URL.createObjectURL(blob), descriptor })
          } catch (e) {
            setHint(errMsg(e))
          }
          busy = false
        }
      } catch { /* a single failed frame is fine */ }
      timer = setTimeout(tick, 250)
    }

    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        onUnavailable("This browser can't open the camera here. Take the 3 photos below instead, or open the app in Safari or Chrome.")
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 960 } }, audio: false })
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return }
        const v = video.current!
        v.srcObject = stream
        await v.play()
        setHint('Loading face check…')
        tick()
      } catch {
        onUnavailable('Camera access was blocked. Allow the camera for this site, or take the 3 photos below instead.')
      }
    })()
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const i = Math.max(0, step)
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <div className="inline" style={{ justifyContent: 'center' }}>
        {STEPS.map((s, k) => (
          <span key={s.label} className={`pill${k < i ? ' ok' : k === i ? ' live' : ' closed'}`}>{k < i ? '✓ ' : ''}{s.label}</span>
        ))}
      </div>
      <div className={`face-cam${hold > 0 ? ' holding' : ''}${flash ? ' flash' : ''}`}>
        <video ref={video} playsInline muted autoPlay aria-label="Front camera preview" />
        <div className="face-ring" style={{ ['--p' as string]: `${Math.min(1, hold / HOLD_FRAMES) * 100}%` }} />
        {i === 1 && <div className="turn-arrow left" aria-hidden="true">‹</div>}
        {i === 2 && <div className="turn-arrow right" aria-hidden="true">›</div>}
      </div>
      <div role="status" aria-live="polite" style={{ fontWeight: 700, fontSize: '1.05rem', textAlign: 'center', minHeight: '1.6em' }}>{hint}</div>
      <div className="small muted" style={{ textAlign: 'center' }}>Photo {i + 1} of 3 is taken automatically when you're in position.</div>
    </section>
  )
}

/** Fallback when the live camera isn't available: three photo buttons with the same instructions. */
function ManualShots({ shots, setShots, setErr }: {
  shots: (Shot | null)[]
  setShots: React.Dispatch<React.SetStateAction<(Shot | null)[]>>
  setErr: (s: string) => void
}) {
  const [busy, setBusy] = useState<number | null>(null)
  async function take(i: number, f: File | undefined) {
    if (!f) return
    setBusy(i); setErr('')
    try {
      const blob = await compressImage(f)
      const descriptor = await describeFace(blob)
      setShots((s) => s.map((x, j) => (j === i ? { blob, url: URL.createObjectURL(blob), descriptor } : x)))
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(null) }
  }
  return (
    <section className="card stack">
      {STEPS.map((st, i) => (
        <label key={st.label} className={`btn${shots[i] ? '' : ' primary'}`} style={{ justifyContent: 'space-between' }}>
          <span>{i + 1}. {st.say}</span>
          <span>{busy === i ? 'Checking…' : shots[i] ? 'Retake' : 'Take photo'}</span>
          <input hidden type="file" accept="image/*" capture="user" disabled={busy !== null}
            onChange={(e) => { take(i, e.target.files?.[0]); e.target.value = '' }} />
        </label>
      ))}
    </section>
  )
}

async function grab(v: HTMLVideoElement): Promise<Blob> {
  const max = 640
  const scale = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale)
  c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not take photo'))), 'image/jpeg', 0.85))
}
