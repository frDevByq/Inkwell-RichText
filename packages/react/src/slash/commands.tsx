import { defaultSlashCommands as coreCommands } from '@inkwell/core'
import type { ReactNode } from 'react'
import type { InkSlashCommand } from './store'

const svg = (children: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    {children}
  </svg>
)

const H = <path d="M4 12h8M4 18V6M12 18V6" />

const icons: Record<string, ReactNode> = {
  paragraph: svg(<path d="M4 7V5h16v2M9 19h6M12 5v14" />),
  h1: svg(<>{H}<path d="m17 12 3-2v8" /></>),
  h2: svg(<>{H}<path d="M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1" /></>),
  h3: svg(
    <>
      {H}
      <path d="M17.5 10.5c1.7-1 3.5 0 3.5 1.5a2 2 0 0 1-2 2M17 17.5c2 1.5 4 .3 4-1.5a2 2 0 0 0-2-2" />
    </>,
  ),
  bullet: svg(<path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01M8 6h13M8 12h13M8 18h13" />),
  ordered: svg(<path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />),
  task: svg(
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>,
  ),
  quote: svg(<path d="M4 5v14M9 7h11M9 12h11M9 17h7" />),
  code: svg(<path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />),
  table: svg(
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="M3.5 10h17M3.5 15h17M10 10v9.5" />
    </>,
  ),
  divider: svg(<path d="M3 12h18M8 7l4-3 4 3M16 17l-4 3-4-3" />),
}

/** 默认斜杠命令（React 版，图标为 SVG） */
export const defaultSlashCommands: InkSlashCommand[] = coreCommands.map((c) => ({ ...c, icon: icons[c.id] ?? c.icon }))
