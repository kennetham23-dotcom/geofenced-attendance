export interface Fix {
  lat: number
  lng: number
  accuracy: number
}

/** Watches GPS for up to `ms` and returns the most accurate fix seen. */
export function bestFix(ms = 12000, goodEnough = 20): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This browser has no location support'))
    let best: Fix | null = null
    const finish = () => {
      navigator.geolocation.clearWatch(watch)
      clearTimeout(timer)
      if (best) resolve(best)
      else reject(new Error('Could not get your location. Turn on location/GPS and allow access.'))
    }
    const watch = navigator.geolocation.watchPosition(
      (p) => {
        const f = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }
        if (!best || f.accuracy < best.accuracy) best = f
        if (f.accuracy <= goodEnough) finish()
      },
      (err) => {
        // a timeout with a fix already in hand is fine: use the best one
        if (err.code === err.TIMEOUT && best) return finish()
        navigator.geolocation.clearWatch(watch)
        clearTimeout(timer)
        reject(new Error(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Allow location for this site in your browser settings, then tap the Location tile.'
            : err.code === err.TIMEOUT
              ? "Couldn't get a GPS fix in time. Turn on Location (precise), move near a window or doorway, and tap the Location tile again."
              : "Your phone couldn't work out its location. Turn on Location and tap the Location tile again."))
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: ms },
    )
    const timer = setTimeout(finish, ms)
  })
}

export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Shrinks a camera photo to a ~640px JPEG before upload. */
export async function compressImage(file: File, max = 640): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return new Promise((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not process photo'))), 'image/jpeg', 0.8))
}
