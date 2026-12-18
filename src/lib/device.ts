const KEY = 'geo-attendance:device-id'

/**
 * A random ID kept in this browser. The server binds it to the student's
 * account on first check-in; a different ID is rejected until a lecturer resets it.
 * Clearing site data or switching browsers produces a new ID.
 */
export function getDeviceId(): string {
  let id = localStorage.getItem(KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(KEY, id)
  }
  return id
}
