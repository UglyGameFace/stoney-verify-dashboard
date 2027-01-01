// Drawn line icons for the revamp shell (the approved design bans emoji
// iconography). 24px viewBox, stroke = currentColor, sized by the caller.

type IconProps = {
  size?: number;
  strokeWidth?: number;
};

function base(size: number, strokeWidth: number) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  };
}

export function ShieldLeafIcon({ size = 20, strokeWidth = 1.9 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M12 3l7 2.6v5.2c0 4.6-3 8.4-7 10.2-4-1.8-7-5.6-7-10.2V5.6L12 3z" />
      <path d="M12 17c0-3.2 1.2-5.6 4.2-7-.2 3.4-1.4 5.8-4.2 7zm0 0c0 1 .2 1.9.6 2.7" />
    </svg>
  );
}

export function HomeIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M4 11.2L12 4l8 7.2" />
      <path d="M6.2 9.8V20h11.6V9.8" />
      <path d="M10 20v-5h4v5" />
    </svg>
  );
}

export function ChartIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M4 4v16h16" />
      <path d="M8 16v-5" />
      <path d="M12 16V8" />
      <path d="M16 16v-8" />
      <path d="M20 16V5" />
    </svg>
  );
}

export function ShieldIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M12 3l7 2.6v5.2c0 4.6-3 8.4-7 10.2-4-1.8-7-5.6-7-10.2V5.6L12 3z" />
      <path d="M9.2 11.8l2 2 3.8-4" />
    </svg>
  );
}

export function BadgeCheckIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <circle cx="12" cy="10" r="6.2" />
      <path d="M9.6 10.1l1.8 1.8 3.2-3.4" />
      <path d="M8.6 15.2L7.4 21l4.6-2.4L16.6 21l-1.2-5.8" />
    </svg>
  );
}

export function UsersIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <circle cx="9" cy="8.4" r="3.6" />
      <path d="M3.4 19.6c.7-3 2.9-4.6 5.6-4.6s4.9 1.6 5.6 4.6" />
      <path d="M15.6 5.4a3.6 3.6 0 010 6.4" />
      <path d="M17.8 15.4c1.6.7 2.6 2.1 3 4.2" />
    </svg>
  );
}

export function TicketIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M4 8.2A1.8 1.8 0 015.8 6.4h12.4A1.8 1.8 0 0120 8.2v2.1a2.9 2.9 0 000 5.4v2.1a1.8 1.8 0 01-1.8 1.8H5.8A1.8 1.8 0 014 17.8v-2.1a2.9 2.9 0 000-5.4V8.2z" />
      <path d="M13.4 7v2.2M13.4 11.4v2.2M13.4 15.8V18" strokeDasharray="0.1 3.4" />
    </svg>
  );
}

export function SparklesIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M11 4.2l1.3 4.1 4.1 1.3-4.1 1.3L11 15l-1.3-4.1-4.1-1.3 4.1-1.3L11 4.2z" />
      <path d="M18.4 13.6l.8 2.4 2.4.8-2.4.8-.8 2.4-.8-2.4-2.4-.8 2.4-.8.8-2.4z" />
      <path d="M5 15.8l.6 1.9 1.9.6-1.9.6L5 20.8l-.6-1.9-1.9-.6 1.9-.6L5 15.8z" />
    </svg>
  );
}

export function PaletteIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M12 3.8a8.2 8.2 0 100 16.4c1.4 0 2-.9 2-1.9 0-.8-.6-1.3-.6-2.1 0-.9.7-1.6 1.7-1.6h1.7a4.2 4.2 0 004.2-4.2c0-4.1-4-7.6-9-7.6z" />
      <circle cx="7.6" cy="10.2" r="0.6" fill="currentColor" />
      <circle cx="11" cy="7.2" r="0.6" fill="currentColor" />
      <circle cx="15.6" cy="8.2" r="0.6" fill="currentColor" />
    </svg>
  );
}

export function ArchiveIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M4 5.2A1.2 1.2 0 015.2 4h13.6A1.2 1.2 0 0120 5.2V8H4V5.2z" />
      <path d="M5.4 8v10.2A1.8 1.8 0 007.2 20h9.6a1.8 1.8 0 001.8-1.8V8" />
      <path d="M10 12.4h4" />
    </svg>
  );
}

export function GearIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3.4v2.4M12 18.2v2.4M3.4 12h2.4M18.2 12h2.4M5.9 5.9l1.7 1.7M16.4 16.4l1.7 1.7M18.1 5.9l-1.7 1.7M7.6 16.4l-1.7 1.7" />
    </svg>
  );
}

export function ServersIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <rect x="4" y="4" width="16" height="6.4" rx="1.8" />
      <rect x="4" y="13.6" width="16" height="6.4" rx="1.8" />
      <path d="M7.4 7.2h.01M7.4 16.8h.01" strokeWidth="2.6" />
    </svg>
  );
}

export function SearchIcon({ size = 16, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <circle cx="11" cy="11" r="6.4" />
      <path d="M15.8 15.8L20.4 20.4" />
    </svg>
  );
}

export function AlertTriangleIcon({ size = 16, strokeWidth = 1.9 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M12 4.4L21 19.4H3L12 4.4z" />
      <path d="M12 10v4" />
      <path d="M12 16.8h.01" strokeWidth="2.6" />
    </svg>
  );
}

export function ChevronRightIcon({ size = 16, strokeWidth = 2 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

export function MoreIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
    </svg>
  );
}

export function GridIcon({ size = 18, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...base(size, strokeWidth)}>
      <rect x="4" y="4" width="7" height="7" rx="1.6" />
      <rect x="13" y="4" width="7" height="7" rx="1.6" />
      <rect x="4" y="13" width="7" height="7" rx="1.6" />
      <rect x="13" y="13" width="7" height="7" rx="1.6" />
    </svg>
  );
}
