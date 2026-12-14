import type { ReactNode } from 'react'

function SvgBox({ children }: { children: ReactNode }): ReactNode {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      {children}
    </svg>
  )
}

export function ProjectsIcon(): ReactNode {
  return <SvgBox><rect x="2" y="2" width="5" height="5" rx="1" /><rect x="9" y="2" width="5" height="5" rx="1" /><rect x="2" y="9" width="5" height="5" rx="1" /><rect x="9" y="9" width="5" height="5" rx="1" /></SvgBox>
}
export function SpecIcon(): ReactNode {
  return <SvgBox><path d="M3 2.5h7l3 3v8H3z" /><path d="M5.5 7.5h5M5.5 10.5h3.5" /></SvgBox>
}
export function OntologyIcon(): ReactNode {
  return <SvgBox><circle cx="8" cy="3.5" r="2" /><circle cx="3.5" cy="12" r="2" /><circle cx="12.5" cy="12" r="2" /><path d="M7 5.2L4.5 10.2M9 5.2l2.5 5" /></SvgBox>
}
export function SkillsIcon(): ReactNode {
  return <SvgBox><path d="M8 2l5 2.8v6.4L8 14l-5-2.8V4.8z" /><path d="M8 8l5-3.2M8 8v6M8 8L3 4.8" /></SvgBox>
}
export function DeployIcon(): ReactNode {
  return <SvgBox><path d="M8 12V3M4.5 6.5L8 3l3.5 3.5" /><path d="M2.5 13h11" /></SvgBox>
}
export function EvalIcon(): ReactNode {
  return <SvgBox><path d="M2.5 12.5h11" /><path d="M4.5 10V7M8 10V4M11.5 10V5.5" /></SvgBox>
}
