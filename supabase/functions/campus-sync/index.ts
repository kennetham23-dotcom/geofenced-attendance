// Copies named places on the University of Ghana, Legon campus from OpenStreetMap into
// public.campus_places, plus the campus outline into public.campus_meta. The app reads those
// tables, so the map has building names and campus search even if OpenStreetMap is slow or down.
//
// Source: the official OSM API (/api/0.6/map), fetched in small tiles. (The Overpass API is
// often overloaded; this endpoint is more dependable for a one-off campus-sized download.)
//
// GET /functions/v1/campus-sync  → syncs if the last sync is over 1 hour old, else reports counts.
// Public (verify_jwt = false): it only refreshes public map data, and the 1-hour rule rate-limits it.
import { createClient } from 'npm:@supabase/supabase-js@2'

const UG = { south: 5.626, west: -0.212, north: 5.672, east: -0.165 }
const API = 'https://api.openstreetmap.org/api/0.6'
const UA = { 'User-Agent': 'geofenced-attendance/1.0 (University of Ghana class attendance app)', Accept: 'application/json' }
const GRID = 4 // 4x4 tiles of ~1.2 km

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

interface OsmNode { type: 'node'; id: number; lat: number; lon: number; tags?: Record<string, string> }
interface OsmWay { type: 'way'; id: number; nodes: number[]; tags?: Record<string, string> }
interface OsmRel { type: 'relation'; id: number; members: { type: string; ref: number; role: string }[]; tags?: Record<string, string> }
type OsmEl = OsmNode | OsmWay | OsmRel

const PLACE_KEYS = ['building', 'amenity', 'leisure', 'office', 'shop', 'tourism', 'healthcare', 'sport', 'historic']
const isPlace = (t: Record<string, string>) =>
  !!t.name && !t.highway && (PLACE_KEYS.some((k) => t[k]) || /education|institutional|recreation_ground/.test(t.landuse ?? ''))
const kindOf = (t: Record<string, string>) =>
  t.amenity || t.building || t.leisure || t.office || t.healthcare || t.sport || t.shop || t.tourism || t.historic || t.landuse || 'place'

const R = 6371000, rad = Math.PI / 180
function dist(a: number[], b: number[]) {
  const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
const r6 = (n: number) => Math.round(n * 1e6) / 1e6

// ray casting; ring = [[lat,lng], ...]
function inRing(lat: number, lng: number, ring: number[][]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j]
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
// approx. metres from a point to the nearest outline vertex/segment
function distToLines(lat: number, lng: number, lines: number[][][]) {
  const kx = 111320 * Math.cos(lat * rad), ky = 110540
  let best = Infinity
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const ax = (l[i - 1][1] - lng) * kx, ay = (l[i - 1][0] - lat) * ky, bx = (l[i][1] - lng) * kx, by = (l[i][0] - lat) * ky
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy))
  }
  return best
}
// noise that never makes sense as a class venue
const SKIP_KINDS = new Set(['atm', 'fuel', 'bureau_de_change', 'parking_space', 'vending_machine', 'beauty', 'hairdresser',
  'mobile_phone', 'convenience', 'pharmacy', 'bank', 'money_transfer', 'car_wash', 'car_repair', 'residential'])

async function getJson(url: string) {
  const r = await fetch(url, { headers: UA })
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r.json()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const { data: meta } = await db.from('campus_meta').select('value, updated_at').eq('key', 'last_sync').maybeSingle()
  if (meta && Date.now() - new Date(meta.updated_at).getTime() < 3600_000) {
    return json(200, { skipped: 'synced less than an hour ago', last: meta.value })
  }

  try {
    // 1. download the campus in tiles
    const nodes = new Map<number, OsmNode>(), ways = new Map<number, OsmWay>(), rels = new Map<number, OsmRel>()
    const dLat = (UG.north - UG.south) / GRID, dLon = (UG.east - UG.west) / GRID
    for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
      const s = UG.south + i * dLat, w = UG.west + j * dLon
      const data = await getJson(`${API}/map.json?bbox=${w.toFixed(6)},${s.toFixed(6)},${(w + dLon).toFixed(6)},${(s + dLat).toFixed(6)}`)
      for (const e of data.elements as OsmEl[]) {
        if (e.type === 'node') nodes.set(e.id, e)
        else if (e.type === 'way') ways.set(e.id, e)
        else rels.set(e.id, e)
      }
    }
    const coords = (w: OsmWay) => w.nodes.map((id) => nodes.get(id)).filter(Boolean).map((n) => [r6(n!.lat), r6(n!.lon)])

    const now = new Date().toISOString()
    // 2. campus outline: the University of Ghana amenity=university area
    let outlineParts = 0
    let campusLines: number[][][] = []
    try {
      const isUG = (t?: Record<string, string>) => t?.amenity === 'university' && /university of ghana/i.test(t?.name ?? '')
      const lines: number[][][] = []
      const ugWay = [...ways.values()].find((w) => isUG(w.tags))
      const ugRel = [...rels.values()].find((r) => isUG(r.tags))
      if (ugRel) {
        const full = await getJson(`${API}/relation/${ugRel.id}/full.json`)
        const n2 = new Map<number, number[]>()
        const w2 = new Map<number, number[][]>()
        for (const e of full.elements as OsmEl[]) if (e.type === 'node') n2.set(e.id, [r6(e.lat), r6(e.lon)])
        for (const e of full.elements as OsmEl[]) {
          if (e.type === 'way') w2.set(e.id, e.nodes.map((id) => n2.get(id)).filter((p): p is number[] => !!p))
        }
        for (const m of ugRel.members) {
          const line = m.type === 'way' && m.role !== 'inner' ? w2.get(m.ref) : undefined
          if (line && line.length > 1) lines.push(line)
        }
      } else if (ugWay) {
        const full = await getJson(`${API}/way/${ugWay.id}/full.json`)
        const n2 = new Map<number, number[]>()
        for (const e of full.elements as OsmEl[]) if (e.type === 'node') n2.set(e.id, [r6(e.lat), r6(e.lon)])
        lines.push(ugWay.nodes.map((id) => n2.get(id)).filter((p): p is number[] => !!p))
      }
      if (lines.length) { outlineParts = lines.length; campusLines = lines }
    } catch { /* outline is optional; fall back to the bounding box */ }

    // keep places inside the campus outline (or within 20 m of its edge)
    const onCampus = (lat: number, lng: number) => {
      if (!campusLines.length) return true
      const closed = campusLines.length === 1 && campusLines[0].length > 3
      if (closed && inRing(lat, lng, campusLines[0])) return true
      if (!closed && campusLines.some((l) => inRing(lat, lng, l))) return true
      return distToLines(lat, lng, campusLines) <= 20
    }

    // 3. pick named places
    const rows: Record<string, unknown>[] = []
    const add = (osm_id: string, t: Record<string, string>, pts: number[][], outline: number[][] | null) => {
      if (!pts.length) return
      const lats = pts.map((p) => p[0]), lons = pts.map((p) => p[1])
      const lat = (Math.min(...lats) + Math.max(...lats)) / 2, lng = (Math.min(...lons) + Math.max(...lons)) / 2
      if (lat < UG.south || lat > UG.north || lng < UG.west || lng > UG.east) return
      if (SKIP_KINDS.has(kindOf(t)) || !onCampus(lat, lng)) return
      const radius = pts.length > 1
        ? Math.min(300, Math.max(25, Math.round(dist([Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]) / 2 + 15)))
        : null
      rows.push({ osm_id, name: t.name.trim(), kind: kindOf(t), lat: r6(lat), lng: r6(lng), radius_m: radius, outline, updated_at: now })
    }
    for (const n of nodes.values()) if (n.tags && isPlace(n.tags)) add(`node/${n.id}`, n.tags, [[n.lat, n.lon]], null)
    for (const w of ways.values()) if (w.tags && isPlace(w.tags)) {
      const c = coords(w)
      add(`way/${w.id}`, w.tags, c, c.length >= 3 && c.length <= 400 ? c : null)
    }
    for (const r of rels.values()) if (r.tags && isPlace(r.tags)) {
      const outer = r.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => ways.get(m.ref)).filter(Boolean) as OsmWay[]
      const pts = outer.flatMap(coords)
      add(`relation/${r.id}`, r.tags, pts, outer.length === 1 && pts.length <= 400 ? pts : null)
    }
    // de-duplicate: same name within 80 m → keep the one with a building outline / bigger footprint
    rows.sort((a, b) => (b.outline ? 1 : 0) - (a.outline ? 1 : 0) || ((b.radius_m as number) ?? 0) - ((a.radius_m as number) ?? 0))
    const kept: Record<string, unknown>[] = []
    for (const r of rows) {
      const dup = kept.find((k) => String(k.name).toLowerCase() === String(r.name).toLowerCase()
        && dist([k.lat as number, k.lng as number], [r.lat as number, r.lng as number]) < 80)
      if (!dup) kept.push(r)
    }
    rows.length = 0; rows.push(...kept)
    if (rows.length === 0) throw new Error('No named places found on campus')

    // 4. replace the table contents with the fresh copy
    const { error: delErr } = await db.from('campus_places').delete().neq('osm_id', '')
    if (delErr) throw delErr
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await db.from('campus_places').insert(rows.slice(i, i + 500))
      if (error) throw error
    }

    if (campusLines.length) await db.from('campus_meta').upsert({ key: 'boundary', value: campusLines, updated_at: now })
    const summary = { places: rows.length, outline_parts: outlineParts, at: now }
    await db.from('campus_meta').upsert({ key: 'last_sync', value: summary, updated_at: now })
    return json(200, summary)
  } catch (e) {
    return json(502, { error: String(e) })
  }
})
