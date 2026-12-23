import type { Standing } from './passing'

const TEXT: Partial<Record<Standing, string>> = {
  limited: 'Limited evidence', low: 'Needs work', middle: 'In between', strong: 'Strong',
}

export const StandingTag = ({ value }: { value: Standing }) =>
  TEXT[value] ? <span className={`badge ${value}`}>{TEXT[value]}</span> : null
