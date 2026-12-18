import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { UG, inCampus } from '../lib/campus'

export interface LatLng { lat: number; lng: number }
export interface MapVenue extends LatLng { id: string; name: string; radius_m: number }

interface Props {
  /** Class location (centre of the check-in circle). */
  value: LatLng | null
  radius: number
  /** Pass to make the map editable: tap the map or drag the pin to move the class location. */
  onChange?: (p: LatLng) => void
  /** Saved campus venues, drawn as labelled pins. */
  venues?: MapVenue[]
  onPickVenue?: (v: MapVenue) => void
  /** Optional "you are here" dot (student check-in page). */
  me?: (LatLng & { accuracy?: number }) | null
  height?: number
}

const BOUNDS = L.latLngBounds([UG.south, UG.west], [UG.north, UG.east])
// Tiles exist to zoom 19; Leaflet enlarges them for zoom 20–21 so single rooms can be placed precisely.
const TILE = { maxZoom: 21, maxNativeZoom: 19, bounds: BOUNDS.pad(0.2) }

function campusMap() {
  return L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    ...TILE, attribution: '&copy; OpenStreetMap contributors',
  })
}
function satellite() {
  const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services'
  return L.layerGroup([
    L.tileLayer(`${esri}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { ...TILE, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' }),
    L.tileLayer(`${esri}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { ...TILE, opacity: 0.8 }),
    L.tileLayer(`${esri}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, TILE),
  ])
}

const pinIcon = L.divIcon({ className: 'map-pin', html: '<div></div>', iconSize: [28, 28], iconAnchor: [14, 28] })

interface SearchHit { name: string; lat: number; lng: number; venue?: MapVenue }

export default function MapPicker({ value, radius, onChange, venues = [], onPickVenue, me, height = 360 }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const pin = useRef<L.Marker | null>(null)
  const circle = useRef<L.Circle | null>(null)
  const meLayer = useRef<L.LayerGroup | null>(null)
  const venueLayer = useRef<L.LayerGroup | null>(null)
  const onChangeRef = useRef(onChange)
  const onPickVenueRef = useRef(onPickVenue)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [warn, setWarn] = useState('')

  useEffect(() => { onChangeRef.current = onChange; onPickVenueRef.current = onPickVenue })

  // create map once, locked to the UG campus
  useEffect(() => {
    if (!el.current || map.current) return
    const base = campusMap()
    const m = L.map(el.current, {
      layers: [base], maxBounds: BOUNDS.pad(0.05), maxBoundsViscosity: 1, minZoom: 15, maxZoom: 21,
    })
    L.control.layers({ 'Campus map': base, 'Satellite + labels': satellite() }, undefined, { position: 'topright' }).addTo(m)
    L.control.scale({ imperial: false }).addTo(m)
    m.setView(value ? [value.lat, value.lng] : [UG.center.lat, UG.center.lng], value ? 18 : 16)
    if (onChangeRef.current) {
      m.on('click', (e: L.LeafletMouseEvent) => {
        if (!inCampus(e.latlng.lat, e.latlng.lng)) { setWarn('That spot is outside the University of Ghana campus.'); return }
        setWarn('')
        onChangeRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng })
      })
    }
    venueLayer.current = L.layerGroup().addTo(m)
    map.current = m
    setTimeout(() => m.invalidateSize(), 200)
    return () => { m.remove(); map.current = null; pin.current = null; circle.current = null; meLayer.current = null; venueLayer.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // saved venues as labelled pins
  useEffect(() => {
    const layer = venueLayer.current
    if (!layer) return
    layer.clearLayers()
    for (const v of venues) {
      const mk = L.circleMarker([v.lat, v.lng], { radius: 6, color: '#fff', weight: 2, fillColor: '#7048e8', fillOpacity: 1 })
        .bindTooltip(v.name, { permanent: true, direction: 'right', offset: [8, 0], className: 'venue-label', interactive: true })
      if (onPickVenueRef.current) mk.on('click', (e) => { L.DomEvent.stopPropagation(e); onPickVenueRef.current?.(v) })
      layer.addLayer(mk)
    }
  }, [venues])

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
      pin.current = L.marker(ll, { icon: pinIcon, draggable: !!onChangeRef.current, zIndexOffset: 1000 }).addTo(m)
      pin.current.on('drag', (e) => circle.current?.setLatLng((e.target as L.Marker).getLatLng()))
      pin.current.on('dragend', (e) => {
        const p = (e.target as L.Marker).getLatLng()
        if (!inCampus(p.lat, p.lng)) {
          setWarn('That spot is outside the University of Ghana campus.')
          const back = circle.current!.getLatLng()
          pin.current!.setLatLng(back)
          return
        }
        setWarn('')
        onChangeRef.current?.({ lat: p.lat, lng: p.lng })
      })
      circle.current = L.circle(ll, { radius, color: '#16a37a', weight: 2, fillOpacity: 0.18 }).addTo(m)
      if (m.getZoom() < 17) m.setView(ll, 18)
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
    meLayer.current?.remove(); meLayer.current = null
    if (!me) return
    meLayer.current = L.layerGroup([
      L.circle([me.lat, me.lng], { radius: me.accuracy ?? 0, color: '#2563eb', weight: 1, fillOpacity: 0.08, interactive: false }),
      L.circleMarker([me.lat, me.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#2563eb', fillOpacity: 1 }),
    ]).addTo(m)
    if (inCampus(me.lat, me.lng)) {
      const pts: L.LatLngTuple[] = [[me.lat, me.lng]]
      if (value) pts.push([value.lat, value.lng])
      m.fitBounds(L.latLngBounds(pts).pad(0.6), { maxZoom: 19 })
    }
  }, [me?.lat, me?.lng, me?.accuracy])

  async function search() {
    const term = q.trim()
    if (!term) return
    setSearching(true); setWarn('')
    const local: SearchHit[] = venues
      .filter((v) => v.name.toLowerCase().includes(term.toLowerCase()))
      .map((v) => ({ name: `${v.name} (saved venue)`, lat: v.lat, lng: v.lng, venue: v }))
    let remote: SearchHit[] = []
    try {
      // OpenStreetMap search, restricted to the campus box
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=8&bounded=1` +
        `&viewbox=${UG.west},${UG.north},${UG.east},${UG.south}&q=${encodeURIComponent(term)}`
      const r = await fetch(url, { headers: { 'Accept-Language': 'en' } })
      const data = (await r.json()) as { display_name: string; lat: string; lon: string }[]
      remote = data
        .map((d) => ({ name: d.display_name.split(',').slice(0, 2).join(','), lat: +d.lat, lng: +d.lon }))
        .filter((h) => inCampus(h.lat, h.lng))
    } catch { /* offline or rate-limited: saved venues still work */ }
    setHits([...local, ...remote])
    setSearching(false)
  }

  function pick(h: SearchHit) {
    setHits(null)
    map.current?.setView([h.lat, h.lng], 19)
    if (h.venue && onPickVenueRef.current) onPickVenueRef.current(h.venue)
    else onChangeRef.current?.({ lat: h.lat, lng: h.lng })
  }

  return (
    <div className="map-wrap">
      {onChange && (
        <div className="map-search">
          <input placeholder="Search UG campus, e.g. Jones Quartey, Balme Library, N Block" value={q}
            onChange={(e) => { setQ(e.target.value); setHits(null) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search() } }} />
          <button type="button" onClick={search} disabled={searching}>{searching ? '…' : 'Search'}</button>
          {hits && (
            <ul className="map-results">
              {hits.length === 0 && <li className="small muted" style={{ padding: 8 }}>No match on campus. Zoom in and tap the building instead.</li>}
              {hits.map((h, i) => (
                <li key={i}><button type="button" onClick={() => pick(h)}>{h.name}</button></li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="map-frame">
        <div ref={el} className="map" style={{ height }} />
        <button type="button" className="map-home" title="Show whole campus"
          onClick={() => map.current?.fitBounds(BOUNDS)}>UG</button>
      </div>
      {warn && <div className="error small">{warn}</div>}
      {onChange && <p className="small muted">University of Ghana, Legon only. Zoom in, then tap the lecture hall or drag the pin. The green circle is where students can check in.</p>}
    </div>
  )
}
