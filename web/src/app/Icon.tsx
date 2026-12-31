/** One family of line icons. Each is drawn on a 24-unit grid. */
const PATHS = {
  chart: 'M5 20v-6M12 20V4M19 20v-9', calendar: 'M4 6h16v14H4zM4 10.5h16M8 3.5V8M16 3.5V8',
  team: 'M9 11.5a3.7 3.7 0 1 0 0-7.4 3.7 3.7 0 0 0 0 7.4zM2.5 20c0-3.6 2.7-5.6 6.5-5.6s6.5 2 6.5 5.6M16 4.6a3.5 3.5 0 0 1 0 6.5M18 14.8c2.2.7 3.5 2.5 3.5 5.2',
  court: 'M4 4h16v16H4zM4 10h16M9.3 14.5h.01M14.7 14.5h.01M12 7h.01',
  plus: 'M12 5v14M5 12h14', play: 'M8 5.5v13l10-6.5z', help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.6 9.5c.2-1.4 1.2-2.2 2.5-2.2 1.4 0 2.5.9 2.5 2.2 0 1.9-2.5 2-2.5 4M12.1 16.7v.1',
  menu: 'M4 7h16M4 12h16M4 17h16', close: 'M6 6l12 12M18 6L6 18', search: 'M10.8 17.3a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.6 15.6L20.5 20.5',
  download: 'M12 4v11M7.5 10.8L12 15.3l4.5-4.5M4.5 19.5h15', compare: 'M4 5h5.5v14H4zM14.5 5H20v14h-5.5z',
  sliders: 'M4 8h8M17 8h3M4 16h3M12 16h8M14.5 10.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM9.5 18.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z',
  up: 'M6.5 14.5L12 9l5.5 5.5', down: 'M6.5 9.5L12 15l5.5-5.5', sort: 'M8 9.5L12 5.5l4 4M8 14.5l4 4 4-4', right: 'M9.5 6.5L15 12l-5.5 5.5', left: 'M14.5 6.5L9 12l5.5 5.5', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  radar: 'M12 3.5l8.5 6.2-3.2 10H6.7l-3.2-10zM12 8.5l4 3-1.5 4.5h-5L8 11.5z', bars: 'M4 6.5h15M4 12h9M4 17.5h12',
  swap: 'M4 8.5h15M15.5 5L19 8.5 15.5 12M20 15.5H5M8.5 12L5 15.5 8.5 19', check: 'M5 12.5l4.5 4.5L19 7.5', edit: 'M4.5 19.5l1-4L16 5l3 3L8.5 18.5z', target: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
} as const
export type IconName = keyof typeof PATHS

export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
)

export const Ball = () => (
  <svg className="icon" width={30} height={30} viewBox="0 0 32 32" aria-hidden="true">
    <clipPath id="ball"><circle cx="16" cy="16" r="15" /></clipPath>
    <circle cx="16" cy="16" r="15" fill="currentColor" />
    <g clipPath="url(#ball)" fill="none" stroke="#fff" strokeWidth="1.5">
      {[0, 120, 240].map((a) => <path key={a} transform={`rotate(${a} 16 16)`} d="M16 16A11.5 11.5 0 0 0 31.78 18.69M9.71 18.75A17 17 0 0 0 22.89 30.34" />)}
    </g>
  </svg>
)
