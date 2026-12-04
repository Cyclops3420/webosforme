/**
 * Custom macOS-inspired squircle SVG icons for every WebOS application.
 */
export function getAppIconSvg(iconId, size = 28) {
  const s = `width="${size}" height="${size}"`;
  switch (iconId) {
    case "drawer":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <rect x="4" y="4" width="6" height="6" rx="2" fill="#fff"/>
        <rect x="13" y="4" width="6" height="6" rx="2" fill="#93c5fd"/>
        <rect x="22" y="4" width="6" height="6" rx="2" fill="#c4b5fd"/>
        <rect x="4" y="13" width="6" height="6" rx="2" fill="#fde68a"/>
        <rect x="13" y="13" width="6" height="6" rx="2" fill="#fff"/>
        <rect x="22" y="13" width="6" height="6" rx="2" fill="#6ee7b7"/>
        <rect x="4" y="22" width="6" height="6" rx="2" fill="#fca5a5"/>
        <rect x="13" y="22" width="6" height="6" rx="2" fill="#a5f3fc"/>
        <rect x="22" y="22" width="6" height="6" rx="2" fill="#fff"/>
      </svg>`;
    case "files":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <path d="M4 9a3 3 0 0 1 3-3h6.2l2.4 2.4H25a3 3 0 0 1 3 3V23a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V9z" fill="url(#fgrad)" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>
        <path d="M4 12h24v11a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V12z" fill="rgba(255,255,255,0.2)"/>
        <defs><linearGradient id="fgrad" x1="4" y1="6" x2="28" y2="26"><stop stop-color="#60a5fa"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>
      </svg>`;
    case "browser":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="12" fill="rgba(255,255,255,0.16)" stroke="#fff" stroke-width="1.8"/>
        <polygon points="16,8 19.5,16 16,24 12.5,16" fill="#fff"/>
        <polygon points="16,8 19.5,16 12.5,16" fill="#f43f5e"/>
        <circle cx="16" cy="16" r="2" fill="#0ea5e9"/>
      </svg>`;
    case "terminal":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <rect x="4" y="6" width="24" height="20" rx="4" fill="#0f172a" stroke="rgba(255,255,255,0.35)" stroke-width="1.5"/>
        <polyline points="9 13 14 16.5 9 20" stroke="#34d399" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="16" y1="20" x2="23" y2="20" stroke="#e2e8f0" stroke-width="2.4" stroke-linecap="round"/>
      </svg>`;
    case "appstore":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="11" stroke="rgba(255,255,255,0.35)" stroke-width="1.5"/>
        <path d="M16 7l-6.5 13.5M16 7l6.5 13.5M11 17.5h10" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
      </svg>`;
    case "activity":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <polyline points="3 17 9 17 13 7 19 25 23 17 29 17" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
    case "preview":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <path d="M8 5h10l6 6v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" fill="rgba(255,255,255,0.22)" stroke="#fff" stroke-width="1.6"/>
        <circle cx="15" cy="18" r="4.5" stroke="#fff" stroke-width="1.8"/>
        <line x1="18.3" y1="21.3" x2="22" y2="25" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      </svg>`;
    case "settings":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="4.5" stroke="#fff" stroke-width="2.2"/>
        <path d="M16 5v3M16 24v3M5 16h3M24 16h3M8.2 8.2l2.2 2.2M21.6 21.6l2.2 2.2M23.8 8.2l-2.2 2.2M10.4 21.6l-2.2 2.2" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
      </svg>`;
    case "spotify":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="11" fill="rgba(255,255,255,0.18)"/>
        <path d="M9.5 13c4.2-1.2 9.2-.9 13 1" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M10.8 16.8c3.4-.9 7.3-.7 10.4.8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
        <path d="M12 20.5c2.6-.6 5.5-.4 7.8.6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
    case "youtube":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <rect x="4" y="8" width="24" height="16" rx="5" fill="#fff"/>
        <polygon points="13.5,12 21,16 13.5,20" fill="#ef4444"/>
      </svg>`;
    case "android":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <path d="M9 17a7 7 0 0 1 14 0v1H9v-1z" fill="#fff"/>
        <line x1="12" y1="11" x2="10" y2="8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
        <line x1="20" y1="11" x2="22" y2="8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
        <circle cx="13.5" cy="14" r="1" fill="#10b981"/>
        <circle cx="18.5" cy="14" r="1" fill="#10b981"/>
        <rect x="10" y="19" width="12" height="7" rx="2" fill="rgba(255,255,255,0.85)"/>
      </svg>`;
    case "linux":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="15" r="9" fill="rgba(255,255,255,0.18)" stroke="#fff" stroke-width="1.8"/>
        <path d="M12 18c1.5 2 6.5 2 8 0" stroke="#fbbf24" stroke-width="2" stroke-linecap="round"/>
        <circle cx="13" cy="13" r="1.4" fill="#fff"/>
        <circle cx="19" cy="13" r="1.4" fill="#fff"/>
      </svg>`;
    case "assistant":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <path d="M16 4l2.8 8.2L27 15l-8.2 2.8L16 26l-2.8-8.2L5 15l8.2-2.8L16 4z" fill="#fff"/>
      </svg>`;
    case "downloads":
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="11" fill="rgba(255,255,255,0.18)"/>
        <path d="M16 9v11m0 0l-4.5-4.5M16 20l4.5-4.5" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
    default:
      return `<svg ${s} viewBox="0 0 32 32" fill="none">
        <rect x="6" y="6" width="20" height="20" rx="6" fill="rgba(255,255,255,0.22)" stroke="#fff" stroke-width="1.8"/>
        <circle cx="16" cy="16" r="4" fill="#fff"/>
      </svg>`;
  }
}
