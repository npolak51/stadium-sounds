// Simple outline icons, drawn in the current text color so they match the theme
// on every device (emoji render differently on iOS, Android and desktop).
import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function Icon({ size = 20, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  )
}

export const PlayIcon = (p: IconProps) => (
  <Icon {...p}><path d="M7 4.5v15l12-7.5z" fill="currentColor" /></Icon>
)
export const PauseIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
    <rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
  </Icon>
)
export const StopIcon = (p: IconProps) => (
  <Icon {...p}><rect x="5.5" y="5.5" width="13" height="13" rx="2" fill="currentColor" stroke="none" /></Icon>
)
export const PrevIcon = (p: IconProps) => (
  <Icon {...p}><path d="M18 5v14L8 12z" fill="currentColor" /><path d="M6 5v14" /></Icon>
)
export const NextIcon = (p: IconProps) => (
  <Icon {...p}><path d="M6 5v14l10-7z" fill="currentColor" /><path d="M18 5v14" /></Icon>
)
export const ShuffleIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M16 3h5v5" /><path d="M4 20 21 3" />
    <path d="M21 16v5h-5" /><path d="m15 15 6 6" /><path d="M4 4l5 5" />
  </Icon>
)
export const RepeatIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" />
    <path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" />
  </Icon>
)
export const ListIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 6h11" /><path d="M9 12h11" /><path d="M9 18h11" />
    <circle cx="4.5" cy="6" r="1" fill="currentColor" /><circle cx="4.5" cy="12" r="1" fill="currentColor" />
    <circle cx="4.5" cy="18" r="1" fill="currentColor" />
  </Icon>
)
export const GearIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </Icon>
)
export const TrashIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6" /><path d="M14 11v6" />
  </Icon>
)
export const MusicIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
  </Icon>
)
export const PlusIcon = (p: IconProps) => (
  <Icon {...p}><path d="M12 5v14" /><path d="M5 12h14" /></Icon>
)
export const GripIcon = (p: IconProps) => (
  <Icon {...p}>
    {[6, 12, 18].map(y => (
      <g key={y}>
        <circle cx="9" cy={y} r="1.3" fill="currentColor" stroke="none" />
        <circle cx="15" cy={y} r="1.3" fill="currentColor" stroke="none" />
      </g>
    ))}
  </Icon>
)
export const ReorderIcon = (p: IconProps) => (
  <Icon {...p}><path d="m7 15 5 5 5-5" /><path d="m7 9 5-5 5 5" /></Icon>
)

export const LockIcon = (p: IconProps) => (
  <Icon {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Icon>
)
export const CheckIcon = (p: IconProps) => (
  <Icon {...p}><path d="M20 6 9 17l-5-5" /></Icon>
)
export const ArrowRightIcon = (p: IconProps) => (
  <Icon {...p}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></Icon>
)
export const BatIcon = (p: IconProps) => (
  <Icon {...p}><path d="M4 20 14 10" /><path d="m14 10 3-3a2.1 2.1 0 0 1 3 3l-3 3" /></Icon>
)
export const BallIcon = (p: IconProps) => (
  <Icon {...p}><circle cx="12" cy="12" r="8" /><path d="M8.5 6.5c1.5 3 1.5 8 0 11M15.5 6.5c-1.5 3-1.5 8 0 11" /></Icon>
)
export const DuckIcon = (p: IconProps) => (
  <Icon {...p}><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /></Icon>
)
export const SkipIcon = (p: IconProps) => (
  <Icon {...p}><path d="M5 5v14l10-7z" fill="currentColor" /><path d="M19 5v14" /></Icon>
)
export const MinusIcon = (p: IconProps) => (
  <Icon {...p}><path d="M5 12h14" /></Icon>
)
export const SunIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Icon>
)
export const MoonIcon = (p: IconProps) => (
  <Icon {...p}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></Icon>
)
export const ArrowDownIcon = (p: IconProps) => (
  <Icon {...p}><path d="M12 5v14" /><path d="m6 13 6 6 6-6" /></Icon>
)
export const SwapIcon = (p: IconProps) => (
  <Icon {...p}><path d="M7 16 3 12l4-4" /><path d="M3 12h14" /><path d="m17 8 4 4-4 4" /></Icon>
)
export const ChevronDownIcon = (p: IconProps) => (
  <Icon {...p}><path d="m6 9 6 6 6-6" /></Icon>
)

/** Animated equalizer bars shown on whatever is currently playing. */
export function EqualizerIcon({ size = 18 }: { size?: number }) {
  return (
    <span className="eq" style={{ width: size, height: size }} aria-hidden="true">
      <span /><span /><span />
    </span>
  )
}
export const DownloadIcon = (p: IconProps) => (
  <Icon {...p}><path d="M12 3v12M7 10l5 5 5-5" /><path d="M5 21h14" /></Icon>
)
export const RestoreIcon = (p: IconProps) => (
  <Icon {...p}><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /></Icon>
)
export const AlertIcon = (p: IconProps) => (
  <Icon {...p}><path d="M12 8v5" /><path d="M12 16.5v.5" /><circle cx="12" cy="12" r="9" /></Icon>
)
export const ArrowUpIcon = (p: IconProps) => (
  <Icon {...p}><path d="M12 19V5M6 11l6-6 6 6" /></Icon>
)
export const UsersIcon = (p: IconProps) => (
  <Icon {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></Icon>
)
export const ChecklistIcon = (p: IconProps) => (
  <Icon {...p}><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" /></Icon>
)
export const SearchIcon = (p: IconProps) => (
  <Icon {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></Icon>
)
export const FlagIcon = (p: IconProps) => (
  <Icon {...p}><path d="M4 22V4" /><path d="M4 4h13l-3 4 3 4H4" /></Icon>
)
