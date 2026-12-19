import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { ACCRA, UG, areaLabel, inCampus, isTeachingPlace, loadCampus, searchNames, type CampusData, type CampusPlace } from '../lib/campus'

export interface LatLng { lat: number; lng: number }
export interface MapVenue extends LatLng { id: string; name: string; radius_m: number }
export interface MapDot extends LatLng { label: string }

interface Props {
  /** Class location (centre of the check-in circle). */
  value: LatLng | null
  radius: number
  /** Pass to make the map editable: tap the map or drag the pin to move the class location. */
  onChange?: (p: LatLng) => void
  /** Called when the lecturer taps a campus building (or picks it from search). */
  onPickPlace?: (p: CampusPlace) => void
  /** Saved venues (rooms named by lecturers), drawn as purple labelled pins. */
  venues?: MapVenue[]
  onPickVenue?: (v: MapVenue) => void
  /** "You are here" (student check-in page). */
  me?: (LatLng & { accuracy?: number }) | null
  /** Extra dots, e.g. where students checked in (live session page). */
  dots?: MapDot[]
  height?: number
}

const BOUNDS = L.latLngBounds([UG.south, UG.west], [UG.north, UG.east])
const ACCRA_BOUNDS = L.latLngBounds([ACCRA.south, ACCRA.west], [ACCRA.north, ACCRA.east])
// Map tiles exist to zoom 19; Leaflet enlarges them for 20–21 so single rooms can be placed precisely.
const TILE = { maxZoom: 21, maxNativeZoom: 19 }
const LABEL_ZOOM_TEACHING = 17
const LABEL_ZOOM_ALL = 18
const BIG_AREA_M = 120
/** the University of Ghana area itself isn't a venue */
const isWholeCampus = (p: CampusPlace) => /^university of ghana$/i.test(p.name.trim()) || (p.kind === 'university' && (p.radius_m ?? 0) >= 250)

/**
 * "Detailed map": OpenStreetMap vector tiles from OpenFreeMap (free, no key), drawn with MapLibre.
 * Sharp at every zoom, with building outlines, shop/place names and house numbers. MapLibre is
 * loaded only when a map is shown; if it can't run (no WebGL, tiles blocked) the street map is used.
 */
const VECTOR_STYLE = 'https://tiles.openfreemap.org/styles/liberty'
const VECTOR_ATTRIB = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors'
type GlLayer = L.Layer & { getMaplibreMap(): import('maplibre-gl').Map }

// TEMPORARY debug trail for the /map-preview page
const dbg = (m: string) => { const w = window as unknown as { __mapDbg?: string[] }; (w.__mapDbg ??= []).push(`${Math.round(performance.now())}ms ${m}`); window.dispatchEvent(new Event('mapdbg')) }
async function loadVector(group: L.LayerGroup): Promise<GlLayer | null> {
  dbg('loadVector start')
  try {
    // MapLibre needs WebGL2 (missing on some older phones): use the street map there
    if (!document.createElement('canvas').getContext('webgl2')) throw new Error('WebGL2 not available')
    const [ml, worker] = await Promise.all([
      import('maplibre-gl'),
      // the worker is a separate file; ship it as-is and tell MapLibre where it is (the bundler can't find it otherwise)
      import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
      import('maplibre-gl/dist/maplibre-gl.css'),
    ])
    dbg('maplibre loaded, worker ' + worker.default + ', setWorkerUrl ' + typeof ml.setWorkerUrl)
    ml.setWorkerUrl(worker.default)
    await import('@maplibre/maplibre-gl-leaflet')
    dbg('plugin loaded ' + typeof (L as unknown as { maplibreGL?: unknown }).maplibreGL)
    const gl = (L as unknown as { maplibreGL(o: object): GlLayer }).maplibreGL({ style: VECTOR_STYLE, attribution: VECTOR_ATTRIB })
    group.addLayer(gl)
    const glMap = gl.getMaplibreMap()
    dbg('gl layer added, map ' + typeof glMap)
    glMap.on('error', (e) => dbg('gl error: ' + String(e.error?.message ?? e.error)))
    glMap.on('load', () => dbg('gl load'))
    glMap.on('idle', () => dbg('gl idle'))
    // style failed to load (offline / blocked): fall back to the raster street map
    await new Promise<void>((ok, fail) => {
      const t = setTimeout(() => fail(new Error('style timeout')), 12000)
      glMap.once('load', () => { clearTimeout(t); ok() })
      glMap.once('error', (e) => { if (!glMap.isStyleLoaded()) { clearTimeout(t); fail(e.error) } })
    })
    return gl
  } catch (e) {
    dbg('FALLBACK: ' + String((e as Error)?.message ?? e))
    // a half-created vector layer can throw while being removed; drop it regardless
    group.eachLayer((l) => { try { group.removeLayer(l) } catch { /* ignore */ } })
    group.addLayer(campusMap())
    return null
  }
}

/** Distance in metres between two points (flat approximation, fine at building scale). */
function metres(a: [number, number], b: [number, number]) {
  const kx = 111320 * Math.cos((a[0] * Math.PI) / 180)
  return Math.hypot((a[1] - b[1]) * kx, (a[0] - b[0]) * 110540)
}

const campusMap = () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  ...TILE, attribution: '&copy; OpenStreetMap contributors',
})
function satellite() {
  const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services'
  return L.layerGroup([
    L.tileLayer(`${esri}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { ...TILE, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' }),
    // road names only; building names come from our campus data (Esri's place labels mislabel some UG buildings)
    L.tileLayer(`${esri}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { ...TILE, opacity: 0.7 }),
  ])
}

const pinIcon = L.divIcon({ className: 'map-pin', html: '<div></div>', iconSize: [28, 28], iconAnchor: [14, 28] })
const BUILDING = { color: '#334155', weight: 1, opacity: 0.55, fillColor: '#94a3b8', fillOpacity: 0.08 }
const BUILDING_HOVER = { weight: 2, opacity: 0.9, fillOpacity: 0.2 }
const SELECTED = { color: '#e8590c', weight: 3, opacity: 1, fillColor: '#e8590c', fillOpacity: 0.15 }

type Hit = { name: string; lat: number; lng: number; place?: CampusPlace; venue?: MapVenue; sub?: string }

export default function MapPicker({ value, radius, onChange, onPickPlace, venues = [], onPickVenue, me, dots, height = 380 }: Props) {
  const editable = !!onChange
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layers = useRef<{
    pin?: L.Marker; circle?: L.Circle; me?: L.LayerGroup; venues?: L.LayerGroup; dots?: L.LayerGroup
    buildings?: L.LayerGroup; points?: L.LayerGroup; labels?: L.LayerGroup; selected?: L.Polygon
  }>({})
  const campusRef = useRef<CampusData | null>(null)
  // building-name labels are only needed on satellite: the campus map tiles already print names
  const satelliteOn = useRef(false)
  const gl = useRef<GlLayer | null>(null)
  const detailed = useRef(L.layerGroup())
  const cb = useRef({ onChange, onPickPlace, onPickVenue })
  const [campus, setCampus] = useState<CampusData | null>(null)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [warn, setWarn] = useState('')
  const [hover, setHover] = useState('')

  useEffect(() => { cb.current = { onChange, onPickPlace, onPickVenue } })

  // ---- create the map (once) ----------------------------------------------------------------
  useEffect(() => {
    if (!el.current || map.current) return
    const base = detailed.current
    const sat = satellite()
    const m = L.map(el.current, {
      layers: [base], maxBounds: BOUNDS.pad(0.05), maxBoundsViscosity: 1, minZoom: 14, maxZoom: 21,
      preferCanvas: true, zoomSnap: 0.5,
    })
    L.control.layers({ 'Detailed map': base, 'Street map': campusMap(), 'Satellite': sat }, undefined, { position: 'topright' }).addTo(m)
    loadVector(base).then((layer) => { gl.current = layer })
    m.on('baselayerchange', (e: L.LayersControlEvent) => { satelliteOn.current = e.layer === sat; refreshLabels() })
    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(m)
    m.setView(value ? [value.lat, value.lng] : [UG.center.lat, UG.center.lng], value ? 18 : 16)
    if (editable) m.on('click', (e: L.LeafletMouseEvent) => {
      // on the detailed map, tapping any mapped building (anywhere, not just UG) selects it with its outline and name
      const place = featureAt(e.latlng.lat, e.latlng.lng)
      if (place) selectPlace(place)
      else pickPoint(e.latlng.lat, e.latlng.lng)
    })
    layers.current.buildings = L.layerGroup().addTo(m)
    layers.current.points = L.layerGroup()
    layers.current.labels = L.layerGroup().addTo(m)
    layers.current.venues = L.layerGroup().addTo(m)
    layers.current.dots = L.layerGroup().addTo(m)
    m.on('zoomend moveend', () => refreshLabels())
    map.current = m
    setTimeout(() => m.invalidateSize(), 200)
    loadCampus().then(setCampus).catch(() => { /* map still works without building data */ })
    return () => { m.remove(); map.current = null; layers.current = {} }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function showCampus() {
    const rings = campusRef.current?.boundary.filter((r) => r.length > 3)
    map.current?.fitBounds(rings?.length ? L.latLngBounds(rings.flat() as L.LatLngTuple[]) : BOUNDS)
  }

  function pickPoint(lat: number, lng: number) {
    if (!inCampus(lat, lng)) { setWarn(`That spot is outside ${areaLabel()}.`); return }
    setWarn('')
    clearSelected()
    cb.current.onChange?.({ lat, lng })
  }

  /** The building (and its name, if a named place sits inside it) under a tap on the detailed map. */
  function featureAt(lat: number, lng: number): CampusPlace | null {
    const m = map.current, layer = gl.current
    if (!m || !layer || !m.hasLayer(detailed.current)) return null
    const glMap = layer.getMaplibreMap()
    const pt = glMap.project([lng, lat])
    const near = (r: number) => glMap.queryRenderedFeatures([[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]])
    const hit = near(4)
    const bld = hit.find((f) => f.sourceLayer === 'building' && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
    const nameOf = (f: { properties: Record<string, unknown> }) => String(f.properties.name_en ?? f.properties.name ?? '').trim()
    if (bld) {
      const g = bld.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon
      const ring = (g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0][0]).map(([x, y]) => [y, x] as [number, number])
      const c: [number, number] = [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length]
      const radius = Math.round(Math.min(150, Math.max(20, Math.max(...ring.map((p) => metres(c, p))) + 5)))
      // a named place (shop, office, school…) inside the building gives it its name
      const named = near(60).filter((f) => f.sourceLayer === 'poi' && nameOf(f))
        .map((f) => ({ f, d: metres(c, [(f.geometry as GeoJSON.Point).coordinates[1], (f.geometry as GeoJSON.Point).coordinates[0]]) }))
        .filter((x) => x.d <= radius).sort((a, b) => a.d - b.d)[0]
      return { osm_id: `osm-${bld.id ?? `${c[0]},${c[1]}`}`, name: named ? nameOf(named.f) : '', kind: 'building', lat: c[0], lng: c[1], radius_m: radius, outline: ring }
    }
    const poi = hit.find((f) => f.sourceLayer === 'poi' && nameOf(f) && f.geometry.type === 'Point')
    if (poi) {
      const [x, y] = (poi.geometry as GeoJSON.Point).coordinates
      return { osm_id: `osm-${poi.id ?? `${y},${x}`}`, name: nameOf(poi), kind: String(poi.properties.class ?? 'place'), lat: y, lng: x, radius_m: 40, outline: null }
    }
    return null
  }

  function clearSelected() {
    layers.current.selected?.remove()
    layers.current.selected = undefined
  }

  function selectPlace(p: CampusPlace) {
    const m = map.current
    if (!m) return
    if (!inCampus(p.lat, p.lng)) { setWarn(`That spot is outside ${areaLabel()}.`); return }
    setWarn('')
    clearSelected()
    if (p.outline) layers.current.selected = L.polygon(p.outline as L.LatLngTuple[], { ...SELECTED, interactive: false }).addTo(m)
    if (cb.current.onPickPlace) cb.current.onPickPlace(p)
    else cb.current.onChange?.({ lat: p.lat, lng: p.lng })
  }

  // ---- campus outline, mask, buildings --------------------------------------------------------
  useEffect(() => {
    const m = map.current
    if (!m || !campus) return
    campusRef.current = campus
    const extra: L.Layer[] = []
    const rings = campus.boundary.filter((r) => r.length > 3) as L.LatLngTuple[][]
    if (campus.area === 'accra') {
      // test mode: let the map cover the whole of Accra; show the UG outline only for reference
      m.setMaxBounds(ACCRA_BOUNDS.pad(0.05)); m.setMinZoom(11)
      extra.push(L.rectangle(ACCRA_BOUNDS, { color: '#e8590c', weight: 2, dashArray: '8 6', fill: false, interactive: false }).addTo(m))
      if (rings.length) extra.push(L.polygon(rings, { color: '#0f7a5a', weight: 2, dashArray: '6 6', fill: false, interactive: false }).addTo(m))
    } else if (rings.length) {
      // grey out everything outside the campus
      const pad = 0.2
      const world: L.LatLngTuple[] = [[UG.south - pad, UG.west - pad], [UG.north + pad, UG.west - pad], [UG.north + pad, UG.east + pad], [UG.south - pad, UG.east + pad]]
      extra.push(L.polygon([world, ...rings], { stroke: false, fillColor: '#0f172a', fillOpacity: 0.28, interactive: false }).addTo(m))
      extra.push(L.polygon(rings, { color: '#0f7a5a', weight: 2.5, dashArray: '6 6', fill: false, interactive: false }).addTo(m))
    }

    const group = layers.current.buildings!, points = layers.current.points!
    group.clearLayers(); points.clearLayers()
    for (const p of campus.places) {
      if (isWholeCampus(p)) continue
      // big areas (hall complexes, fields) are drawn faintly and don't catch taps meant for buildings inside them
      const big = (p.radius_m ?? 0) >= BIG_AREA_M
      const shape: L.Path = p.outline
        ? L.polygon(p.outline as L.LatLngTuple[], big ? { ...BUILDING, fillOpacity: 0, dashArray: '2 4', interactive: false } : BUILDING)
        : L.circleMarker([p.lat, p.lng], { radius: 3.5, color: '#fff', weight: 1, fillColor: '#475569', fillOpacity: 0.85 })
      if (!big) {
        shape.on('mouseover', () => { setHover(p.name); if (p.outline) shape.setStyle(BUILDING_HOVER) })
        shape.on('mouseout', () => { setHover(''); if (p.outline) shape.setStyle(BUILDING) })
        if (editable) shape.on('click', (e) => { L.DomEvent.stopPropagation(e); selectPlace(p) })
        else shape.bindTooltip(p.name, { direction: 'top', sticky: true })
      }
      ;(p.outline ? group : points).addLayer(shape)
    }
    refreshLabels()
    return () => { extra.forEach((l) => l.remove()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campus])

  /** Permanent name labels, only for what's on screen and only when zoomed in enough. */
  function refreshLabels() {
    const m = map.current, group = layers.current.labels, data = campusRef.current
    if (!m || !group || !data) return
    group.clearLayers()
    const z = m.getZoom()
    const points = layers.current.points
    if (points) { if (z >= LABEL_ZOOM_TEACHING) points.addTo(m); else points.remove() }
    if (z < LABEL_ZOOM_TEACHING || !satelliteOn.current) return
    const view = m.getBounds().pad(0.1)
    const placed: L.Point[] = []
    // teaching buildings get first claim on label space
    const ordered = [...data.places].sort((a, b) => Number(isTeachingPlace(b)) - Number(isTeachingPlace(a)))
    let n = 0
    for (const p of ordered) {
      if (n > 120) break
      if (isWholeCampus(p) || (p.radius_m ?? 0) >= BIG_AREA_M && z < LABEL_ZOOM_ALL) continue
      if (!view.contains([p.lat, p.lng])) continue
      if (z < LABEL_ZOOM_ALL && !(isTeachingPlace(p) && p.outline)) continue
      const pt = m.latLngToContainerPoint([p.lat, p.lng])
      if (placed.some((q) => Math.abs(q.x - pt.x) < 90 && Math.abs(q.y - pt.y) < 15)) continue
      placed.push(pt)
      group.addLayer(L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: 'bldg-label', html: `<span>${escapeHtml(p.name)}</span>`, iconSize: [0, 0] }),
        interactive: false, keyboard: false,
      }))
      n++
    }
  }

  // ---- saved venues --------------------------------------------------------------------------
  useEffect(() => {
    const group = layers.current.venues
    if (!group) return
    group.clearLayers()
    for (const v of venues) {
      const mk = L.circleMarker([v.lat, v.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#7048e8', fillOpacity: 1 })
        .bindTooltip(v.name, { permanent: true, direction: 'right', offset: [8, 0], className: 'venue-label', interactive: true })
      if (cb.current.onPickVenue) mk.on('click', (e) => { L.DomEvent.stopPropagation(e); clearSelected(); cb.current.onPickVenue?.(v) })
      group.addLayer(mk)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venues])

  // ---- class pin + check-in circle -----------------------------------------------------------
  useEffect(() => {
    const m = map.current
    if (!m) return
    const ly = layers.current
    if (!value) { ly.pin?.remove(); ly.circle?.remove(); ly.pin = undefined; ly.circle = undefined; return }
    const ll: L.LatLngTuple = [value.lat, value.lng]
    if (!ly.pin) {
      ly.pin = L.marker(ll, { icon: pinIcon, draggable: editable, zIndexOffset: 1000 }).addTo(m)
      ly.pin.on('drag', (e) => ly.circle?.setLatLng((e.target as L.Marker).getLatLng()))
      ly.pin.on('dragend', (e) => {
        const p = (e.target as L.Marker).getLatLng()
        if (!inCampus(p.lat, p.lng)) {
          setWarn(`That spot is outside ${areaLabel()}.`)
          const back = ly.circle!.getLatLng(); ly.pin!.setLatLng(back)
          return
        }
        setWarn(''); clearSelected()
        cb.current.onChange?.({ lat: p.lat, lng: p.lng })
      })
      ly.circle = L.circle(ll, { radius, color: '#16a37a', weight: 2, fillColor: '#16a37a', fillOpacity: 0.16, interactive: false }).addTo(m)
      if (!me) m.setView(ll, Math.max(m.getZoom(), 18))
    } else {
      ly.pin.setLatLng(ll); ly.circle!.setLatLng(ll)
      if (!m.getBounds().contains(ll)) m.panTo(ll)
    }
    ly.circle!.setRadius(radius)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.lat, value?.lng, radius])

  // ---- "you are here" ------------------------------------------------------------------------
  useEffect(() => {
    const m = map.current
    if (!m) return
    layers.current.me?.remove(); layers.current.me = undefined
    if (!me) return
    layers.current.me = L.layerGroup([
      L.circle([me.lat, me.lng], { radius: me.accuracy ?? 0, color: '#2563eb', weight: 1, fillColor: '#2563eb', fillOpacity: 0.1, interactive: false }),
      L.circleMarker([me.lat, me.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).bindTooltip('You'),
    ]).addTo(m)
    // show both the student and the whole check-in circle
    const view = L.latLngBounds([[me.lat, me.lng]])
    const c = layers.current.circle
    if (c) view.extend(c.getBounds())
    if ((campusRef.current?.area === 'accra' ? ACCRA_BOUNDS : BOUNDS).contains([me.lat, me.lng])) m.fitBounds(view.pad(0.15), { maxZoom: 19 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.lat, me?.lng, me?.accuracy])

  // ---- dots (e.g. student check-ins) ---------------------------------------------------------
  useEffect(() => {
    const group = layers.current.dots
    if (!group) return
    group.clearLayers()
    for (const d of dots ?? []) {
      group.addLayer(L.circleMarker([d.lat, d.lng], { radius: 5, color: '#fff', weight: 1.5, fillColor: '#2f9e44', fillOpacity: 0.95 })
        .bindTooltip(d.label, { direction: 'top' }))
    }
  }, [dots])

  // ---- search --------------------------------------------------------------------------------
  async function search() {
    const term = q.trim()
    if (!term) return
    setSearching(true); setWarn('')
    const data = campus ?? await loadCampus().catch(() => null)
    const local: Hit[] = [
      ...searchNames(venues, term, 5).map((v) => ({ name: v.name, sub: 'Saved venue', lat: v.lat, lng: v.lng, venue: v })),
      ...searchNames((data?.places ?? []).filter((p) => !isWholeCampus(p)), term, 12).map((p) => ({ name: p.name, sub: labelKind(p), lat: p.lat, lng: p.lng, place: p })),
    ]
    let remote: Hit[] = []
    if (local.length === 0 || data?.area === 'accra') {
      try { // fallback: OpenStreetMap search, limited to the campus (or Accra in test mode)
        const box = data?.area === 'accra' ? ACCRA : UG
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&bounded=1` +
          `&viewbox=${box.west},${box.north},${box.east},${box.south}&q=${encodeURIComponent(term)}`
        const r = await fetch(url, { headers: { 'Accept-Language': 'en' } })
        const res = (await r.json()) as { display_name: string; lat: string; lon: string }[]
        remote = res.map((d) => ({ name: d.display_name.split(',')[0], sub: 'OpenStreetMap', lat: +d.lat, lng: +d.lon }))
          .filter((h) => inCampus(h.lat, h.lng))
      } catch { /* offline */ }
    }
    setHits([...local, ...remote])
    setSearching(false)
  }

  function pick(h: Hit) {
    setHits(null); setQ(h.name)
    map.current?.setView([h.lat, h.lng], 19)
    if (h.venue && cb.current.onPickVenue) { clearSelected(); cb.current.onPickVenue(h.venue) }
    else if (h.place) selectPlace(h.place)
    else pickPoint(h.lat, h.lng)
  }

  return (
    <div className="map-wrap">
      {editable && (
        <div className="map-search">
          <input placeholder={campus?.area === 'accra' ? 'Search Accra: JQB, Accra Mall, Osu Castle…' : 'Search UG campus: JQB, Great Hall, N Block, Balme…'} value={q}
            onChange={(e) => { setQ(e.target.value); setHits(null) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search() } if (e.key === 'Escape') setHits(null) }} />
          <button type="button" onClick={search} disabled={searching}>{searching ? '…' : 'Search'}</button>
          {hits && (
            <ul className="map-results">
              {hits.length === 0 && <li className="small muted" style={{ padding: 8 }}>No match {campus?.area === 'accra' ? 'in Accra' : 'on campus'}. Zoom in and tap the spot instead.</li>}
              {hits.map((h, i) => (
                <li key={i}><button type="button" onClick={() => pick(h)}>
                  <span>{h.name}</span>{h.sub && <span className="hit-sub">{h.sub}</span>}
                </button></li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="map-frame">
        <div ref={el} className="map" style={{ height }} />
        <button type="button" className="map-home" title="Show whole campus" onClick={showCampus}>UG</button>
        {hover && <div className="map-hover">{hover}</div>}
      </div>
      {warn && <div className="error small">{warn}</div>}
      {editable && (
        <p className="small muted">
          Tap a building to use it as the class venue (its outline and name are filled in), or tap anywhere / drag the pin for an exact spot.
          The green circle is where students can check in. {campus?.area === 'accra' ? 'Test mode: any spot inside the orange Accra box is allowed.' : 'Grey = outside UG.'}
        </p>
      )}
    </div>
  )
}

function labelKind(p: CampusPlace) {
  const k = (p.kind ?? '').replace(/_/g, ' ')
  if (!k || k === 'yes' || k === 'place') return isTeachingPlace(p) ? 'Campus building' : 'Campus'
  return k.charAt(0).toUpperCase() + k.slice(1)
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}
