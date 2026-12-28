/** The app icon (`public/brand/cityfil/app-icon-small.svg`) inlined: `next/og` cannot load it from `public/`. */
export function OgAppIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024">
      <defs>
        <linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="620">
          <stop offset="0" stopColor="#1C2348" />
          <stop offset="0.3" stopColor="#2A2952" />
          <stop offset="0.55" stopColor="#47305A" />
          <stop offset="0.78" stopColor="#783C49" />
          <stop offset="1" stopColor="#B4502F" />
        </linearGradient>
        <linearGradient id="crown" gradientUnits="userSpaceOnUse" x1="0" y1="180" x2="0" y2="620">
          <stop offset="0" stopColor="#FFF6D6" />
          <stop offset="0.5" stopColor="#FFE08A" />
          <stop offset="1" stopColor="#FFB83D" />
        </linearGradient>
        <linearGradient id="hill" gradientUnits="userSpaceOnUse" x1="0" y1="590" x2="0" y2="1024">
          <stop offset="0" stopColor="#1F2749" />
          <stop offset="1" stopColor="#0B0D17" />
        </linearGradient>
        <linearGradient id="road" gradientUnits="userSpaceOnUse" x1="0" y1="594" x2="0" y2="1024">
          <stop offset="0" stopColor="#FFA04D" />
          <stop offset="0.45" stopColor="#FF7A33" />
          <stop offset="1" stopColor="#FA4A1A" />
        </linearGradient>
        <radialGradient id="halo" gradientUnits="userSpaceOnUse" cx="512" cy="600" r="560">
          <stop offset="0" stopColor="#FFA04D" stopOpacity="0.95" />
          <stop offset="0.45" stopColor="#FF7A3D" stopOpacity="0.45" />
          <stop offset="1" stopColor="#FF7A3D" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="tip" cx=".4" cy=".28" r=".85">
          <stop offset="0" stopColor="#FFFDF2" />
          <stop offset="0.6" stopColor="#FFE59B" />
          <stop offset="1" stopColor="#FFCB5C" />
        </radialGradient>
        <clipPath id="r">
          <rect width="1024" height="1024" rx="230" />
        </clipPath>
      </defs>
      <g clipPath="url(#r)">
        <rect width="1024" height="1024" fill="url(#sky)" />
        <rect width="1024" height="1024" fill="url(#halo)" />
        <path
          d="M291 296L405 388L512 226L619 388L733 296L694 640H330Z"
          fill="url(#crown)"
          stroke="url(#crown)"
          strokeWidth="44"
          strokeLinejoin="round"
        />
        <circle cx="283" cy="268" r="42" fill="url(#tip)" />
        <circle cx="741" cy="268" r="42" fill="url(#tip)" />
        <circle cx="512" cy="184" r="50" fill="url(#tip)" />
        <path d="M0 640C250 578 774 578 1024 640V1024H0Z" fill="url(#hill)" />
        <path d="M446 594H578L838 1024H186Z" fill="url(#road)" />
        <g stroke="#FFF6E4" strokeLinecap="round">
          <path d="M512 690V748" strokeWidth="40" />
          <path d="M512 868V1000" strokeWidth="68" />
        </g>
      </g>
    </svg>
  );
}

/** Cityfil mark for Open Graph cards (`next/og` renders inline styles only, so it cannot reuse the site logo). */
export function OgBrand() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
      <OgAppIcon size={56} />
      <div style={{ fontSize: 36, fontWeight: 600, color: "#f5f3ee" }}>Cityfil</div>
    </div>
  );
}
