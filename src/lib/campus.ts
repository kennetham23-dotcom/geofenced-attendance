import { supabase } from './supabase'

/**
 * University of Ghana, Legon campus.
 * - UG: bounding box (the map can't pan outside it).
 * - The precise campus outline and named buildings come from OpenStreetMap via the
 *   `campus-sync` Edge Function, stored in campus_meta / campus_places.
 * The database enforces the same rule (public.on_ug_campus).
 */
export const UG = {
  name: 'University of Ghana, Legon',
  south: 5.626,
  west: -0.212,
  north: 5.672,
  east: -0.165,
  /** Main campus (Balme Library area). */
  center: { lat: 5.6508, lng: -0.1869 },
}

/** Temporary test area: the Greater Accra box (same as public.in_accra in the database). */
export const ACCRA = { name: 'Accra', south: 5.48, west: -0.46, north: 5.88, east: 0.06 }

/**
 * Which area class locations may be set in, from campus_meta 'geo_area' (the database enforces it too):
 * 'ug' = University of Ghana outline (normal), 'accra' = anywhere in Accra (test mode).
 */
export type GeoArea = 'ug' | 'accra'
let area: GeoArea | null = null
export const geoArea = () => area
export const areaLabel = () => (area === 'accra' ? 'Accra' : 'the University of Ghana campus')

export interface CampusPlace {
  osm_id: string
  name: string
  kind: string | null
  lat: number
  lng: number
  radius_m: number | null
  /** [[lat,lng], ...] building footprint, when known */
  outline: number[][] | null
}

export interface CampusData {
  places: CampusPlace[]
  /** campus outline: one or more [[lat,lng], ...] rings */
  boundary: number[][][]
  area: GeoArea
}

let cache: Promise<CampusData> | null = null
let loaded: CampusData | null = null

/** Loads campus buildings + outline once per app session. */
export function loadCampus(): Promise<CampusData> {
  if (!cache) {
    cache = (async () => {
      const [p, m, a] = await Promise.all([
        supabase.from('campus_places').select('osm_id,name,kind,lat,lng,radius_m,outline').limit(5000),
        supabase.from('campus_meta').select('value').eq('key', 'boundary').maybeSingle(),
        supabase.from('campus_meta').select('value').eq('key', 'geo_area').maybeSingle(),
      ])
      area = a.data?.value === 'accra' ? 'accra' : 'ug'
      const data: CampusData = {
        places: (p.data ?? []) as CampusPlace[],
        boundary: (m.data?.value ?? []) as number[][][],
        area,
      }
      loaded = data
      return data
    })().catch((e) => { cache = null; throw e })
  }
  return cache
}

function inBox(lat: number, lng: number) {
  return lat >= UG.south && lat <= UG.north && lng >= UG.west && lng <= UG.east
}

function inRing(lat: number, lng: number, ring: number[][]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j]
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function distToRings(lat: number, lng: number, rings: number[][][]) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110540
  let best = Infinity
  for (const l of rings) for (let i = 1; i < l.length; i++) {
    const ax = (l[i - 1][1] - lng) * kx, ay = (l[i - 1][0] - lat) * ky, bx = (l[i][1] - lng) * kx, by = (l[i][0] - lat) * ky
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy))
  }
  return best
}

/**
 * Same rule as the database (public.on_ug_campus): inside the campus outline or within 50 m of it.
 * Before the outline has loaded, falls back to the bounding box.
 */
export function inAccra(lat: number, lng: number) {
  return lat >= ACCRA.south && lat <= ACCRA.north && lng >= ACCRA.west && lng <= ACCRA.east
}

/** Is this spot allowed as a class location in the current area (UG campus, or Accra in test mode)? */
export function inCampus(lat: number, lng: number, toleranceM = 50) {
  if (area === 'ug') return onUG(lat, lng, toleranceM)
  // Accra test mode, or the setting hasn't loaded yet (then the database has the final say)
  return inAccra(lat, lng)
}

function onUG(lat: number, lng: number, toleranceM: number) {
  if (!inBox(lat, lng)) return false
  const rings = loaded?.boundary
  if (!rings || rings.length === 0) return true
  return rings.some((r) => inRing(lat, lng, r)) || distToRings(lat, lng, rings) <= toleranceM
}

const TEACHING = /lecture|department|dept|faculty|school|college|block|jqb|gcb|auditor|theat|institute|centre|center|library|great hall|n ?block|nnb|laborator|lab\b|annex|building|hall/i
const TEACHING_KINDS = new Set(['university', 'college', 'school', 'library', 'lecture_hall', 'theatre', 'auditorium', 'research_institute'])

/** Lecture halls, departments, libraries etc. — shown first in search and labelled earlier on the map. */
export function isTeachingPlace(p: { name: string; kind?: string | null }) {
  return TEACHING_KINDS.has(p.kind ?? '') || TEACHING.test(p.name)
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Ranks names against a search term: whole-name and word-start matches first, then teaching buildings.
 * Also matches abbreviations in names, e.g. "jqb" → "James Quartey Building, JQB".
 */
export function searchNames<T extends { name: string; kind?: string | null }>(items: T[], term: string, limit = 12): T[] {
  const q = norm(term)
  if (!q) return []
  const words = q.split(' ')
  const scored: { item: T; score: number }[] = []
  for (const item of items) {
    const n = norm(item.name)
    if (!words.every((w) => n.includes(w))) {
      // initials, e.g. "jqb" for "James Quartey Building"
      const initials = n.split(' ').map((w) => w[0]).join('')
      if (!(q.length >= 2 && !q.includes(' ') && initials.includes(q))) continue
    }
    let score = 0
    if (n === q) score += 100
    if (n.startsWith(q)) score += 50
    if (words.every((w) => new RegExp(`\\b${w}`).test(n))) score += 25
    if (isTeachingPlace(item)) score += 10
    score -= n.length / 20
    scored.push({ item, score })
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.item)
}
