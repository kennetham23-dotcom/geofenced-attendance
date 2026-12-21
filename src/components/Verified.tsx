import { useEffect } from 'react'

/**
 * Face ID–style confirmation: a frosted square, a scanning ring with a dot,
 * then the ring settles and a tick draws in, with "Verification Completed".
 * Closes itself after a moment (or on tap) and then calls onDone.
 */
export default function Verified({ onDone, label = 'Verification Completed' }: { onDone: () => void; label?: string }) {
  useEffect(() => {
    try { setTimeout(() => navigator.vibrate?.(18), 1600) } catch { /* not supported (e.g. iPhone) */ }
    const t = setTimeout(onDone, 2900)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className="verified" role="status" aria-live="assertive" onClick={onDone}>
      <div className="verified-box">
        <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
          <g className="v-spin">
            <circle className="v-ring" cx="60" cy="60" r="46" />
            <circle className="v-dot" cx="44" cy="61" r="4.4" />
          </g>
          <path className="v-tick" d="M42 62 L55 75 L80 46" />
        </svg>
        <div className="verified-text">{label}</div>
      </div>
    </div>
  )
}
