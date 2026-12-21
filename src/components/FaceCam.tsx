import { useEffect, useRef, useState } from 'react'
import { describeFace, readPose, type Pose } from '../lib/face'
import { errMsg } from '../lib/supabase'

/**
 * Live front camera that walks the person through a list of steps (look straight, turn, blink)
 * and takes photos automatically. Used for face setup, the check-in liveness test and the
 * end-of-class check.
 */
export type StepKind = 'front' | 'turn' | 'turn-opposite' | 'blink'
export interface CamStep { label: string; say: string; kind: StepKind; capture: boolean }
export interface Shot { blob: Blob; url: string; descriptor: number[] }

const FORWARD_MAX = 0.15   // |yaw| below this = facing the camera
const TURN_MIN = 0.16      // |yaw| above this = clearly turned
const TURN_MAX = 0.7       // beyond this the face is too side-on to recognise well
const HOLD_FRAMES = 2      // pose must hold this many checks before a photo is taken
const FRAME_GAP = 40       // ms between checks (each check itself takes ~30–80 ms on a phone)
// Blinks are judged against each person's own open-eye level, since eye shape, glasses and
// camera angle all change the numbers: a blink is the eyes closing to under 75% of that level.
const BLINK_DROP = 0.75, EAR_FLOOR = 0.15

export default function FaceCam({ steps, step, onShot, onStepDone, onUnavailable, compact }: {
  steps: CamStep[]
  /** index of the current step (parent advances it) */
  step: number
  /** a capture step produced a photo */
  onShot?: (i: number, s: Shot) => void
  /** a step (capture or not) was completed */
  onStepDone?: (i: number) => void
  onUnavailable: (why: string) => void
  compact?: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [hint, setHint] = useState('Starting camera…')
  const [hold, setHold] = useState(0)
  const [flash, setFlash] = useState(false)
  const live = useRef({ step, steps, onShot, onStepDone })
  live.current = { step, steps, onShot, onStepDone }

  useEffect(() => {
    let stream: MediaStream | null = null
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    let held = 0
    let busy = false
    let turnSign = 0
    let earOpen = 0        // running estimate of this person's open-eye level
    let openFrames = 0     // frames seen with eyes open, before a blink counts
    let lastStep = -1

    const judge = (st: CamStep, pose: Pose): string | true => {
      if (st.kind === 'front') return Math.abs(pose.yaw) < FORWARD_MAX ? true : st.say
      if (st.kind === 'blink') {
        const closed = earOpen > 0 && pose.ear < Math.max(EAR_FLOOR, earOpen * BLINK_DROP)
        if (closed && openFrames >= 2) return true
        if (!closed) { earOpen = Math.max(pose.ear, earOpen * 0.97); openFrames++ }
        return st.say
      }
      const a = Math.abs(pose.yaw), sign = Math.sign(pose.yaw)
      if (a > TURN_MAX) return 'Too far, turn back a little'
      if (a > TURN_MIN && (st.kind === 'turn' || turnSign === 0 || sign === -turnSign)) return true
      return st.say
    }

    async function tick() {
      if (stop) return
      const v = video.current
      const { step: i, steps: list } = live.current
      const st = list[i]
      if (!v || !st || busy || v.readyState < 2) { timer = setTimeout(tick, 100); return }
      if (i !== lastStep) { lastStep = i; held = 0; earOpen = 0; openFrames = 0 }
      try {
        const pose = await readPose(v)
        if (stop) return
        let good = false
        if (!pose) setHint('Move your face into the oval')
        else if (pose.size < 0.16) setHint('Come a little closer')
        else if (pose.size > 0.85) setHint('Move the phone a bit further away')
        else if (Math.abs(pose.cx - 0.5) > 0.26 || Math.abs(pose.cy - 0.5) > 0.28) setHint('Centre your face in the oval')
        else {
          const r = judge(st, pose)
          good = r === true
          setHint(good ? (st.kind === 'blink' ? 'Got it' : 'Hold still…') : (r as string))
        }
        // a blink is a single moment; poses must be held briefly
        held = good ? held + 1 : 0
        setHold(st.kind === 'blink' ? 0 : held)
        if (pose && good && (st.kind === 'blink' || held >= HOLD_FRAMES)) {
          busy = true; held = 0; setHold(0)
          if (st.kind === 'turn' || st.kind === 'turn-opposite') turnSign = turnSign || Math.sign(pose.yaw)
          if (st.capture) {
            setHint('Got it, checking the photo…')
            const blob = await grab(v)
            setFlash(true); setTimeout(() => setFlash(false), 180)
            try {
              const descriptor = await describeFace(blob)
              live.current.onShot?.(i, { blob, url: URL.createObjectURL(blob), descriptor })
              live.current.onStepDone?.(i)
            } catch (e) { setHint(errMsg(e)) }
          } else {
            live.current.onStepDone?.(i)
          }
          busy = false
        }
      } catch { /* a single failed frame is fine */ }
      // blinks are short, so look as often as possible during a blink step
      timer = setTimeout(tick, st.kind === 'blink' ? 0 : FRAME_GAP)
    }

    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        onUnavailable("This browser can't open the live camera here. Open the app in Safari or Chrome for the full face check.")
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
        onUnavailable('Camera access was blocked. Allow the camera for this site and try again.')
      }
    })()
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const i = Math.min(Math.max(0, step), steps.length - 1)
  const kind = steps[i]?.kind
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      {steps.length > 1 && (
        <div className="inline" style={{ justifyContent: 'center' }}>
          {steps.map((s, k) => (
            <span key={k} className={`pill${k < step ? ' ok' : k === step ? ' live' : ' closed'}`}>{k < step ? '✓ ' : ''}{s.label}</span>
          ))}
        </div>
      )}
      <div className={`face-cam${flash ? ' flash' : ''}`} style={compact ? { width: 'min(100%, 240px)' } : undefined}>
        <video ref={video} playsInline muted autoPlay aria-label="Front camera preview" />
        <div className="face-ring" style={{ ['--p' as string]: `${Math.min(1, hold / HOLD_FRAMES) * 100}%` }} />
        {(kind === 'turn' || kind === 'turn-opposite') && /left|right/.test(steps[i].say) && <div className={`turn-arrow ${steps[i].say.includes('right') ? 'right' : 'left'}`} aria-hidden="true">{steps[i].say.includes('right') ? '›' : '‹'}</div>}
      </div>
      <div role="status" aria-live="polite" style={{ fontWeight: 700, fontSize: '1.05rem', textAlign: 'center', minHeight: '1.6em' }}>{hint}</div>
    </div>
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

/** Distance between two face descriptors (same measure as the server). */
export function faceDistance(a: number[], b: number[]) {
  return Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0))
}
