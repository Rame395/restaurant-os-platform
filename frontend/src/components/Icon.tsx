export type IconName =
  | 'bag'
  | 'search'
  | 'plus'
  | 'minus'
  | 'x'
  | 'menu'
  | 'arrow'
  | 'camera'
  | 'phone'
  | 'mail'
  | 'pin'
  | 'clock'
  | 'copy'
  | 'check'
  | 'print'
  | 'chart'
  | 'ig'
  | 'fb'
  | 'tt'
  | 'utensils'
  | 'bell'
  | 'wifi'
  | 'calendar'
  | 'grid'
  | 'message'
  | 'tag'
  | 'gift'
  | 'chevron';

interface IconProps {
  name: IconName;
  className?: string;
}

export function Icon({ name, className = 'ic' }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      {name === 'bag' && (
        <>
          <path d="M5 8h14l-1 12H6L5 8z" />
          <path d="M9 8V6a3 3 0 0 1 6 0v2" />
        </>
      )}
      {name === 'search' && (
        <>
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        </>
      )}
      {name === 'plus' && <path d="M12 5v14M5 12h14" />}
      {name === 'minus' && <path d="M5 12h14" />}
      {name === 'x' && <path d="M6 6l12 12M18 6 6 18" />}
      {name === 'menu' && <path d="M4 7h16M4 12h16M4 17h16" />}
      {name === 'arrow' && <path d="M5 12h14M13 6l6 6-6 6" />}
      {name === 'camera' && (
        <>
          <path d="M4 8h3l1.5-2h7L17 8h3v11H4V8z" />
          <circle cx="12" cy="13" r="3.2" />
        </>
      )}
      {name === 'phone' && (
        <path d="M6 4h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A15 15 0 0 1 4 6a2 2 0 0 1 2-2z" />
      )}
      {name === 'mail' && (
        <>
          <rect x="3.5" y="6" width="17" height="12" rx="1" />
          <path d="m4 7 8 6 8-6" />
        </>
      )}
      {name === 'pin' && (
        <>
          <path d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z" />
          <circle cx="12" cy="10" r="2.3" />
        </>
      )}
      {name === 'clock' && (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </>
      )}
      {name === 'copy' && (
        <>
          <rect x="8" y="8" width="11" height="11" rx="1" />
          <path d="M5 16V5h11" />
        </>
      )}
      {name === 'check' && <path d="m5 12.5 4.5 4.5L19 7.5" />}
      {name === 'print' && (
        <>
          <path d="M7 9V4h10v5M7 17H4v-7h16v7h-3" />
          <path d="M7 14h10v6H7z" />
        </>
      )}
      {name === 'chart' && (
        <path d="M4 20V4M4 20h16M8.5 16v-5M13 16V8M17.5 16v-3" />
      )}
      {name === 'ig' && (
        <>
          <rect x="4" y="4" width="16" height="16" rx="4" />
          <circle cx="12" cy="12" r="3.6" />
          <path d="M16.8 7.2h.01" />
        </>
      )}
      {name === 'fb' && (
        <path d="M14 8.5V7a1.5 1.5 0 0 1 1.5-1.5H17V3h-2a4 4 0 0 0-4 4v1.5H9V11h2v10h3V11h2.5l.5-2.5H14z" />
      )}
      {name === 'tt' && (
        <>
          <path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5" />
          <path d="M14 4c.3 2.5 2 4.2 4.5 4.5" />
        </>
      )}
      {name === 'utensils' && (
        <>
          <path d="M5 4v6a3 3 0 0 0 3 3h0a3 3 0 0 0 3-3V4" />
          <path d="M8 4v16" />
          <path d="M16 4v16" />
          <path d="M16 4c2 0 3 2 3 5v3h-3" />
        </>
      )}
      {name === 'bell' && (
        <>
          <path d="M5 17h14" />
          <path d="M7 17a5 5 0 0 1 10 0" />
          <path d="M12 9v3" />
          <path d="M10 9h4" />
          <path d="M4 20h16" />
        </>
      )}
      {name === 'wifi' && (
        <>
          <path d="M5 12.5a10 10 0 0 1 14 0" />
          <path d="M8.2 15.5a5.5 5.5 0 0 1 7.6 0" />
          <path d="M12 18.8h.01" />
        </>
      )}
      {name === 'calendar' && (
        <>
          <rect x="4" y="5" width="16" height="15" rx="2" />
          <path d="M8 3v4M16 3v4M4 10h16" />
        </>
      )}
      {name === 'grid' && (
        <>
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M9.33 4v16M14.67 4v16M4 9.33h16M4 14.67h16" />
        </>
      )}
      {name === 'message' && (
        <path d="M5 6h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-6l-4 3v-3H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" />
      )}
      {name === 'tag' && (
        <>
          <path d="M12 4H6a2 2 0 0 0-2 2v6l8.5 8.5a2 2 0 0 0 2.8 0l4.2-4.2a2 2 0 0 0 0-2.8L12 4z" />
          <circle cx="8.5" cy="8.5" r="1.2" />
        </>
      )}
      {name === 'gift' && (
        <>
          <rect x="4" y="8" width="16" height="4" rx="1" />
          <path d="M6 12v7a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-7" />
          <path d="M12 8v12" />
          <path d="M12 8H8.5a2 2 0 1 1 0-4C11 4 12 8 12 8z" />
          <path d="M12 8h3.5a2 2 0 1 0 0-4C13 4 12 8 12 8z" />
        </>
      )}
      {name === 'chevron' && <path d="m9 6 6 6-6 6" />}
    </svg>
  );
}
