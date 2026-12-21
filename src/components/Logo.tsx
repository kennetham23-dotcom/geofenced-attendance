import { useState } from 'react'

/** AFPEN (Association of Food Process Engineers, UG) logo, with a location-pin fallback if the file can't load. */
export default function Logo({ size }: { size?: 'lg' }) {
  const [missing, setMissing] = useState(false)
  return (
    <div className={`logo${size === 'lg' ? ' lg' : ''}`}>
      {missing ? (
        <svg width={size === 'lg' ? 34 : 22} height={size === 'lg' ? 34 : 22} viewBox="0 0 24 24" fill="none" stroke="#1E3A8A"
          strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Geo-Attendance">
          <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" fill="#FACC15" />
        </svg>
      ) : (
        <img src="/afpen-logo.png" alt="AFPEN, Association of Food Process Engineers" onError={() => setMissing(true)} />
      )}
    </div>
  )
}
