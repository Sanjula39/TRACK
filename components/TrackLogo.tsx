/**
 * TRACK mark: a "T" whose crossbar is a progress track, with a marker
 * showing work moving along it. Same drawing as app/icon.svg.
 */
export default function TrackLogo({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="TRACK">
      <defs>
        <linearGradient id="track-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#track-logo-bg)" />
      <path d="M16 20h32" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="7" strokeLinecap="round" />
      <path d="M16 20h20" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" />
      <path d="M32 20v26" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" />
      <circle cx="44" cy="20" r="6" fill="#34d399" stroke="#ffffff" strokeWidth="2.5" />
    </svg>
  );
}
