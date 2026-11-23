/** Iconos de línea del panel (24×24, trazo 1.8). Sin dependencias. */
import type { SVGProps } from "react";

export type IconName =
  | "home" | "campaigns" | "videos" | "stats" | "money" | "referrals" | "user" | "link" | "help"
  | "upload" | "check" | "clock" | "alert" | "copy" | "whatsapp" | "logout" | "menu" | "close"
  | "search" | "chevron" | "external" | "invoice" | "shield" | "bell" | "sparkles" | "refresh" | "trash"
  | "tiktok" | "instagram" | "youtube" | "facebook" | "arrow" | "pause" | "play" | "ticket" | "camera" | "dance" | "mic" | "inbox" | "settings"
  | "music" | "wallet" | "plus" | "gift" | "image" | "back" | "trophy" | "banknote" | "list";

const PATHS: Record<IconName, React.ReactNode> = {
  home: <><path d="M3 11.5 12 4l9 7.5" /><path d="M5 10v10h5v-6h4v6h5V10" /></>,
  campaigns: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m10 9 5 3-5 3z" /></>,
  videos: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 8h16M4 16h16M9 3v18M15 3v18" opacity=".5" /></>,
  stats: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  money: <><circle cx="12" cy="12" r="9" /><path d="M12 7v10M9.5 9.5c0-1 1-1.7 2.5-1.7s2.5.7 2.5 1.7-1 1.5-2.5 1.9-2.5.9-2.5 1.9 1 1.7 2.5 1.7 2.5-.7 2.5-1.7" /></>,
  referrals: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><circle cx="17" cy="9" r="2.4" /><path d="M21 19c0-2.4-1.6-4.4-3.8-5" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 1.9M12 17h.01" /></>,
  upload: <><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></>,
  check: <path d="m5 12 4.5 4.5L19 7" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  alert: <><path d="M12 3 2.5 20h19z" /><path d="M12 10v4M12 17h.01" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h10" /></>,
  whatsapp: <><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z" /><path d="M9.5 9.5c.3 2.4 2.6 4.7 5 5l1.5-1.5-2-1-1 .8c-.8-.4-1.6-1.2-2-2l.8-1-1-2z" /></>,
  logout: <><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" /><path d="m15 8 5 4-5 4M20 12H9" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.3-4.3" /></>,
  chevron: <path d="m6 9 6 6 6-6" />,
  external: <><path d="M14 4h6v6M20 4l-9 9" /><path d="M19 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6" /></>,
  invoice: <><path d="M6 3h9l4 4v14H6z" /><path d="M15 3v4h4M9 12h6M9 16h6" /></>,
  shield: <><path d="M12 3 4 6v6c0 4.5 3.4 7.8 8 9 4.6-1.2 8-4.5 8-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  sparkles: <><path d="m12 3 1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.3-5.7" /><path d="M20 4v5h-5" /></>,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></>,
  tiktok: <path d="M14 4c.3 2.3 1.8 3.8 4 4v3.2a7 7 0 0 1-4-1.3v5.6A4.6 4.6 0 1 1 9.4 11v3.2a1.5 1.5 0 1 0 1.5 1.5V4z" />,
  instagram: <><rect x="4" y="4" width="16" height="16" rx="4.5" /><circle cx="12" cy="12" r="3.5" /><path d="M16.8 7.2h.01" /></>,
  youtube: <><path d="M3.5 8.5c.2-1.5 1.1-2.3 2.6-2.4C8 6 10 6 12 6s4 0 5.9.1c1.5.1 2.4.9 2.6 2.4.2 1.2.2 2.3.2 3.5s0 2.3-.2 3.5c-.2 1.5-1.1 2.3-2.6 2.4C16 18 14 18 12 18s-4 0-5.9-.1c-1.5-.1-2.4-.9-2.6-2.4C3.3 14.3 3.3 13.2 3.3 12s0-2.3.2-3.5z" /><path d="m10 9.5 4.5 2.5-4.5 2.5z" /></>,
  facebook: <path d="M14 8h2V5h-2.5C11.6 5 10.5 6.3 10.5 8.3V10H8v3h2.5v7h3v-7H16l.5-3h-3V8.6c0-.4.2-.6.5-.6z" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  pause: <><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></>,
  play: <path d="M7 5v14l11-7z" />,
  ticket: <><path d="M4 6h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4V7a1 1 0 0 1 1-1z" /><path d="M14 6v2M14 11v2M14 16v2" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13.5" r="3.5" /></>,
  dance: <><circle cx="13" cy="4.5" r="2" /><path d="M13 7.5 11 13l3 3v5M11 13l-3 2-2 4M12.5 9 17 11l2-3M12 9.5 8 9 6 6" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" /></>,
  inbox: <><path d="M4 13 6.5 5h11L20 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" /><path d="M4 13h4.5l1 2.5h5l1-2.5H20" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M4.2 7.5l2.1 1.2M17.7 15.3l2.1 1.2M4.2 16.5l2.1-1.2M17.7 8.7l2.1-1.2" /><circle cx="12" cy="12" r="6.6" /></>,
  music: <><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>,
  wallet: <><rect x="3" y="5.5" width="18" height="14" rx="3" /><path d="M21 10h-4a2.5 2.5 0 0 0 0 5h4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  gift: <><rect x="3.5" y="8" width="17" height="4" rx="1" /><path d="M5 12v8h14v-8M12 8v12" /><path d="M12 8c-1.5-3-5-3.5-5-1.2C7 8 9.5 8 12 8c2.5 0 5 0 5-1.2C17 4.5 13.5 5 12 8z" /></>,
  image: <><rect x="4" y="4" width="16" height="16" rx="3" /><circle cx="9" cy="9.5" r="1.6" /><path d="m20 15-4.5-4.5L6 20" /></>,
  back: <path d="m15 6-6 6 6 6" />,
  // Bolsa de premios (especificación del 20/11/2026).
  trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0z" /><path d="M8 6H5v1.5A3.5 3.5 0 0 0 8.5 11M16 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 13v4M8.5 20h7M9.5 17h5v3h-5z" /></>,
  // Ampliar presupuesto (billete, no flecha).
  banknote: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6 9.5v.01M18 14.5v.01" /></>,
  // Mis campañas.
  list: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9h8M8 12h8M8 15h5" /></>,
};

export function Icon({ name, size = 20, className = "", ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className} {...rest}>
      {PATHS[name]}
    </svg>
  );
}
