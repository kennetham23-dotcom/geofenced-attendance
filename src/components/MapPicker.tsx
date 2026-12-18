import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export interface LatLng { lat: number; lng: number }

interface Props {
  /** Class location (centre of the check-in circle). */
  value: LatLng | null
  radius: number
  /** Pass to make the map editable: tap the map or drag the pin to move the class location. */
  onChange?: (p: LatLng) => void
  /** Optional "you are here" dot (student check-in page). */
  me?: (LatLng & { accuracy?: number }) | null
  height?: number
}

const GHANA: L.LatLngTuple = [7.95, -1.03]

const streets = () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
})
const satellite = () => L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
  })

const pinIcon = L.divIcon({ className: 'map-pin', html: '<div></div>', iconSize: [28, 28], iconAnchor: [14, 28] })

export default function MapPicker({ value, radius, onChange, me, height = 320 }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const pin = useRef<L.Marker | null>(null)
  const circle = useRef<L.Circle | null>(null)
  const meDot = useRef<L.CircleMarker | null>(null)
  const meRing = useRef<L.Circle | null>(null)
  const onChangeRef = useRef(onChange)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<{ display_name: string; lat: string; lon: string }[]>([])
  const [searching, setSearching] = useState(false)

  useEffect(() => { onChangeRef.current = onChange })

  // create map once
  useEffect(() => {
    if (!el.current || map.current) return
    const sat = satellite()
    const m = L.map(el.current, { zoomControl: true, layers: [sat] })
    L.control.layers({ Satellite: sat, Streets: streets() }, undefined, { position: 'topright' }).addTo(m)
    m.setView(value ? [value.lat, value.lng] : GHANA, value ? 18 : 7)
    if (onChangeRef.current) m.on('click', (e: L.LeafletMouseEvent) => onChangeRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }))
    map.current = m
    // Leaflet measures its container on creation; re-measure once layout settles
    setTimeout(() => m.invalidateSize(), 200)
    return () => { m.remove(); map.current = null; pin.current = null; circle.current = null; meDot.current = null; meRing.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // class location pin + radius circle
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (!value) {
      pin.current?.remove(); circle.current?.remove(); pin.current = null; circle.current = null
      return
    }
    const ll: L.LatLngTuple = [value.lat, value.lng]
    if (!pin.current) {
      pin.current = L.marker(ll, { icon: pinIcon, draggable: !!onChangeRef.current }).addTo(m)
      pin.current.on('drag', (e) => circle.current?.setLatLng((e.target as L.Marker).getLatLng()))
      pin.current.on('dragend', (e) => {
        const p = (e.target as L.Marker).getLatLng()
        onChangeRef.current?.({ lat: p.lat, lng: p.lng })
      })
      circle.current = L.circle(ll, { radius, color: '#16a37a', weight: 2, fillOpacity: 0.18 }).addTo(m)
      if (m.getZoom() < 16) m.setView(ll, 18)
    } else {
      pin.current.setLatLng(ll)
      circle.current!.setLatLng(ll)
    }
    circle.current!.setRadius(radius)
  }, [value?.lat, value?.lng, radius])

  // "you are here"
  useEffect(() => {
    const m = map.current
    if (!m) return
    meDot.current?.remove(); meRing.current?.remove()
    if (!me) return
    meRing.current = L.circle([me.lat, me.lng], { radius: me.accuracy ?? 0, color: '#2563eb', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(m)
    meDot.current = L.circleMarker([me.lat, me.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#2563eb', fillOpacity: 1 }).addTo(m)
    const pts: L.LatLngTuple[] = [[me.lat, me.lng]]
    if (value) pts.push([value.lat, value.lng])
    m.fitBounds(L.latLngBounds(pts).pad(0.6), { maxZoom: 18 })
  }, [me?.lat, me?.lng, me?.accuracy])

  async function search() {
    if (!q.trim()) return
    setSearching(true)
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`, {
        headers: { 'Accept-Language': 'en' },
      })
      setResults(await r.json())
    } catch { setResults([]) } finally { setSearching(false) }
  }

  function pick(lat: number, lng: number) {
    setResults([])
    map.current?.setView([lat, lng], 18)
    onChangeRef.current?.({ lat, lng })
  }

  return (
    <div className="map-wrap">
      {onChange && (
        <div className="map-search">
          <input placeholder="Search a building or place, e.g. University of Ghana Great Hall" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search() } }} />
          <button type="button" onClick={search} disabled={searching}>{searching ? '…' : 'Search'}</button>
          {results.length > 0 && (
            <ul className="map-results">
              {results.map((r, i) => (
                <li key={i}><button type="button" onClick={() => pick(+r.lat, +r.lon)}>{r.display_name}</button></li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div ref={el} className="map" style={{ height }} />
      {onChange && <p className="small muted">Tap the map or drag the pin to the classroom. The green circle is where students can check in.</p>}
    </div>
  )
}
