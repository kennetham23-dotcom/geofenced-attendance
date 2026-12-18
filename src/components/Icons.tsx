// Small stroke icons (no emoji), sized by the parent.
type P = { size?: number }
const base = (size = 18) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true })

export const Check = ({ size = 16 }: P) => <svg {...base(size)} strokeWidth={3}><path d="m5 12 5 5 9-10" /></svg>
export const Pin = ({ size = 18 }: P) => <svg {...base(size)}><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg>
export const Camera = ({ size = 16 }: P) => <svg {...base(size)}><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3" /></svg>
export const Hash = ({ size = 16 }: P) => <svg {...base(size)}><path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" /></svg>
export const X = ({ size = 16 }: P) => <svg {...base(size)} strokeWidth={3}><path d="M18 6 6 18M6 6l12 12" /></svg>
export const Logout = ({ size = 18 }: P) => <svg {...base(size)}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
export const Back = ({ size = 18 }: P) => <svg {...base(size)}><path d="m15 18-6-6 6-6" /></svg>
export const Calendar = ({ size = 28 }: P) => <svg {...base(size)}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>
export const Download = ({ size = 18 }: P) => <svg {...base(size)}><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
export const Share = ({ size = 18 }: P) => <svg {...base(size)}><path d="M12 3v13M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>
export const PlusSquare = ({ size = 18 }: P) => <svg {...base(size)}><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M12 8v8M8 12h8" /></svg>
export const Dots = ({ size = 18 }: P) => <svg {...base(size)}><circle cx="12" cy="5" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="12" cy="19" r="1.2" /></svg>
