import Verified from '../components/Verified'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase, errMsg } from '../lib/supabase'
import { compressImage } from '../lib/geo'
import { describeFace, preloadFace } from '../lib/face'
import FaceCam, { type CamStep, type Shot } from '../components/FaceCam'
import { useAuth } from '../auth'
import { Camera, Check } from '../components/Icons'


// The three reference angles, captured in this order
const STEPS: CamStep[] = [
  { label: 'Front', say: 'Look straight at the camera', kind: 'front', capture: true },
  { label: 'Left', say: 'Slowly turn your head to the left', kind: 'turn', capture: true },
  { label: 'Right', say: 'Now slowly turn your head to the right', kind: 'turn-opposite', capture: true },
]

export default function FaceSetup() {
  const { session } = useAuth()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const next = params.get('next') || '/'
  const [mode, setMode] = useState<'camera' | 'upload'>('camera')
  const [shots, setShots] = useState<(Shot | null)[]>([null, null, null])
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [celebrate, setCelebrate] = useState(false)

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
      const { data, error } = await supabase.rpc('enroll_face', { p_faces: faces })
      if (error) throw error
      // e.g. this face is already registered to another student
      if (data && (data as { ok?: boolean }).ok === false) throw new Error((data as { error: string }).error)
      setCelebrate(true)
    } catch (e) {
      setErr(errMsg(e))
    } finally {
      setSaving(false)
    }
  }

  const done = shots.every(Boolean)

  return (
    <div className="stack">
      {celebrate && <Verified onDone={() => nav(next, { replace: true })} />}
      <section className="hero">
        <span className="pill live" style={{ alignSelf: 'flex-start' }}>One-time setup</span>
        <h1>Set up your face check</h1>
        <div className="sub">We'll take 3 photos of your face: front, left and right. Each time you check in, your selfie is compared with these, so only you can sign your attendance, on any phone or browser.</div>
      </section>

      {!done && mode === 'camera' && (
        <section className="card">
          <FaceCam
            steps={STEPS}
            step={shots.findIndex((s) => !s)}
            onShot={(i, shot) => setShots((s) => s.map((x, j) => (j === i ? shot : x)))}
            onUnavailable={(why) => { setErr(why + ' You can take the 3 photos with the buttons below instead.'); setMode('upload') }}
          />
          <p className="small muted" style={{ textAlign: 'center', margin: '8px 0 0' }}>Each photo is taken automatically when you're in position.</p>
        </section>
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
