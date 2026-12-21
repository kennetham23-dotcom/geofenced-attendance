// Face recognition on the phone (open-source @vladmandic/face-api, models served from /models).
// A selfie becomes a 128-number "descriptor"; the server compares descriptors (public.check_in).
// The library (~1.5 MB) and models (~13 MB, cached by the browser) load only when first needed.

type FaceApi = typeof import('@vladmandic/face-api')
let poseReady: Promise<FaceApi> | null = null
let ready: Promise<FaceApi> | null = null

/** Warm the GPU up once so the first real frame isn't slow (shaders compile on first use). */
async function warm(faceapi: FaceApi) {
  const c = document.createElement('canvas'); c.width = c.height = 160
  const g = c.getContext('2d')!; g.fillStyle = '#888'; g.fillRect(0, 0, 160, 160)
  try {
    await faceapi.detectAllFaces(c, new faceapi.TinyFaceDetectorOptions({ inputSize: 224 })).withFaceLandmarks()
  } catch { /* warm-up only */ }
}

/** Small, fast models (~0.5 MB) for following the face live: the camera starts reacting as soon as these are in. */
function loadPose(): Promise<FaceApi> {
  if (!poseReady) {
    poseReady = (async () => {
      const faceapi = await import('@vladmandic/face-api')
      // wait for the TensorFlow.js backend (WebGL on phones) before loading the models
      await (faceapi.tf as unknown as { ready?: () => Promise<void> }).ready?.()
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
        faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
      ])
      await warm(faceapi)
      return faceapi
    })().catch((e) => { poseReady = null; throw e })
  }
  return poseReady
}

/** Everything, including the bigger recognition models (only needed when the photo is taken). */
function load(): Promise<FaceApi> {
  if (!ready) {
    ready = (async () => {
      const faceapi = await loadPose()
      await Promise.all([
        // more accurate detector for the photos that get compared (lines faces up more consistently)
        faceapi.nets.ssdMobilenetv1.loadFromUri('/models'),
        faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
      ])
      return faceapi
    })().catch((e) => { ready = null; throw e })
  }
  return ready
}

/** Start downloading the models early (e.g. when the check-in page opens). */
export function preloadFace() { load().catch(() => {}) }

/** Returns the face descriptor of the single clear face in the photo, or throws a friendly error. */
export async function describeFace(photo: Blob): Promise<number[]> {
  let faceapi: FaceApi
  try { faceapi = await load() } catch {
    throw new Error("Couldn't load face check. Check your internet connection and try again.")
  }
  const img = await createImageBitmap(photo)
  const canvas = document.createElement('canvas')
  canvas.width = img.width; canvas.height = img.height
  canvas.getContext('2d')!.drawImage(img, 0, 0)

  // SSD MobileNet first: its face boxes are more precise, so descriptors of the same person agree more.
  // The fast detector at a few sizes is only a fallback for faces SSD misses.
  let found = await faceapi.detectAllFaces(canvas, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 5 }))
    .withFaceLandmarks().withFaceDescriptors()
  async function detectAt(size: number) {
    return faceapi.detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions({ inputSize: size, scoreThreshold: 0.45 }))
      .withFaceLandmarks().withFaceDescriptors()
  }
  for (const size of [320, 512]) {
    if (found.length) break
    found = await detectAt(size)
  }
  if (found.length === 0) throw new Error('No face found. Hold the phone at arm’s length, face the camera, in good light.')
  if (found.length > 1) {
    // allow people far behind the student, but not two people of similar size
    const sorted = [...found].sort((a, b) => b.detection.box.area - a.detection.box.area)
    if (sorted[1].detection.box.area > sorted[0].detection.box.area * 0.5) {
      throw new Error('More than one face in the photo. Take the selfie on your own.')
    }
    return Array.from(sorted[0].descriptor)
  }
  const face = found[0]
  if (face.detection.box.width < canvas.width * 0.15) {
    throw new Error('Your face is too small in the photo. Hold the phone closer.')
  }
  return Array.from(face.descriptor)
}

export interface Pose {
  /** head turn: about 0 facing the camera; positive/negative = turned one way/the other (raw, un-mirrored image) */
  yaw: number
  /** face width as a share of the frame width */
  size: number
  /** face box centre, 0–1 of the frame */
  cx: number
  cy: number
  /** eye openness (eye aspect ratio): ~0.3 open, < ~0.2 closed */
  ear: number
}

/** Fast check of the single biggest face in a video frame: where it is and which way it's turned. */
export async function readPose(source: HTMLVideoElement | HTMLCanvasElement): Promise<Pose | null> {
  const faceapi = await loadPose()
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height
  if (!w || !h) return null
  const found = await faceapi.detectAllFaces(source, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 })).withFaceLandmarks()
  if (!found.length) return null
  const f = found.sort((a, b) => b.detection.box.area - a.detection.box.area)[0]
  const pts = f.landmarks.positions
  const mean = (from: number, to: number) => {
    let x = 0, y = 0
    for (let i = from; i <= to; i++) { x += pts[i].x; y += pts[i].y }
    const n = to - from + 1
    return { x: x / n, y: y / n }
  }
  const eyeA = mean(36, 41), eyeB = mean(42, 47), nose = pts[30]
  const eyeDist = Math.hypot(eyeB.x - eyeA.x, eyeB.y - eyeA.y) || 1
  const box = f.detection.box
  const d = (i: number, j: number) => Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)
  const earOf = (a: number) => (d(a + 1, a + 5) + d(a + 2, a + 4)) / (2 * d(a, a + 3) || 1)
  return {
    ear: (earOf(36) + earOf(42)) / 2,
    // nose offset along the eye line, so a tilted (rolled) head doesn't read as a turn
    yaw: ((nose.x - (eyeA.x + eyeB.x) / 2) * (eyeB.x - eyeA.x) + (nose.y - (eyeA.y + eyeB.y) / 2) * (eyeB.y - eyeA.y)) / (eyeDist * eyeDist),
    size: box.width / w,
    cx: (box.x + box.width / 2) / w,
    cy: (box.y + box.height / 2) / h,
  }
}
