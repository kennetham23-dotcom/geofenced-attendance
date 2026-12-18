/**
 * University of Ghana, Legon campus. The app only works inside this box: the map can't leave it,
 * search only returns places inside it, and the database rejects sessions/venues outside it
 * (see public.in_ug_campus in Supabase — keep the two in sync).
 */
export const UG = {
  name: 'University of Ghana, Legon',
  south: 5.626,
  west: -0.212,
  north: 5.672,
  east: -0.165,
  /** Main campus (Balme Library / Commonwealth Hall area). */
  center: { lat: 5.6508, lng: -0.1869 },
}

export function inCampus(lat: number, lng: number) {
  return lat >= UG.south && lat <= UG.north && lng >= UG.west && lng <= UG.east
}
