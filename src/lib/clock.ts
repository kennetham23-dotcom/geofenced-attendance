// Detects a phone whose clock is badly wrong.
//
// Sign-in tokens carry the server's issue time (iat). If the phone's clock is off by more than a few
// minutes, Supabase's client thinks every fresh token has already expired, refreshes it over and over,
// hits the rate limit and signs the person out — they just keep landing on the login page.
// We compare a freshly issued token's iat with the phone's clock and, if they disagree, tell the person
// how to fix their clock.

const KEY = 'ga-clock-skew-min'
const LIMIT_MIN = 5

function payload(token: string): { iat?: number } | null {
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')))
  } catch { return null }
}

/** Call with a token that was issued just now (after sign-in or a refresh). */
export function noteFreshToken(token: string | undefined) {
  if (!token) return
  const iat = payload(token)?.iat
  if (!iat) return
  const skewMin = Math.round((Date.now() / 1000 - iat) / 60) // + = phone clock fast, - = slow
  try {
    if (Math.abs(skewMin) >= LIMIT_MIN) localStorage.setItem(KEY, String(skewMin))
    else localStorage.removeItem(KEY)
  } catch { /* private mode etc. */ }
}

/** Minutes the phone's clock is off (+ fast, - slow), or null if it looks right. */
export function clockSkew(): number | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === null ? null : Number(v)
  } catch { return null }
}

export function clockSkewMessage(min: number): string {
  const amount = Math.abs(min) >= 90 ? `about ${Math.round(Math.abs(min) / 60)} hours` : `about ${Math.abs(min)} minutes`
  return `This phone's clock is ${amount} ${min > 0 ? 'fast' : 'slow'}, so Geo-Attendance can't keep you signed in. ` +
    'Fix it: on iPhone, Settings → General → Date & Time → turn on Set Automatically. ' +
    'On Android, Settings → System → Date & time → turn on automatic date and time. Then sign in again.'
}
