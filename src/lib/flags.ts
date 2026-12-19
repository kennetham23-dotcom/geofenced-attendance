/** Plain-English labels for suspicious check-in flags set by public.check_in. */
export const FLAG_LABELS: Record<string, string> = {
  face_borderline: 'Face match borderline',
  no_liveness: 'No live face check',
  gps_weak: 'Weak GPS',
  gps_too_perfect: 'GPS suspiciously exact',
  at_edge: 'At edge of area',
  same_position: 'Same spot as another student',
  same_face: 'Same face as another student',
}
export const flagLabel = (f: string) => FLAG_LABELS[f] ?? f.replace(/_/g, ' ')
