import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.tsx';

interface FlakeConfig {
  id: number;
  left: number;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
  drift: number;
  isCrystal: boolean;
}

/**
 * Gentle, lightweight snowfall overlay using GPU-composited transforms only.
 * Respects prefers-reduced-motion and never blocks user interaction.
 */
export const ChristmasSnowfall: React.FC = () => {
  const { isLight } = useTheme();

  const flakes: FlakeConfig[] = useMemo(
    () => [
      { id: 1, left: 4, size: 11, duration: 15, delay: -2, opacity: 0.55, drift: 18, isCrystal: true },
      { id: 2, left: 11, size: 6, duration: 12, delay: -7, opacity: 0.45, drift: -14, isCrystal: false },
      { id: 3, left: 18, size: 13, duration: 18, delay: -11, opacity: 0.5, drift: 22, isCrystal: true },
      { id: 4, left: 26, size: 5, duration: 13, delay: -4, opacity: 0.4, drift: -16, isCrystal: false },
      { id: 5, left: 33, size: 10, duration: 16, delay: -9, opacity: 0.52, drift: 15, isCrystal: true },
      { id: 6, left: 41, size: 6, duration: 11, delay: -1, opacity: 0.42, drift: -18, isCrystal: false },
      { id: 7, left: 49, size: 12, duration: 17, delay: -13, opacity: 0.55, drift: 20, isCrystal: true },
      { id: 8, left: 56, size: 5, duration: 14, delay: -6, opacity: 0.38, drift: -12, isCrystal: false },
      { id: 9, left: 63, size: 11, duration: 16, delay: -3, opacity: 0.5, drift: 16, isCrystal: true },
      { id: 10, left: 71, size: 6, duration: 12, delay: -10, opacity: 0.44, drift: -20, isCrystal: false },
      { id: 11, left: 78, size: 13, duration: 19, delay: -5, opacity: 0.52, drift: 14, isCrystal: true },
      { id: 12, left: 85, size: 5, duration: 13, delay: -12, opacity: 0.4, drift: -15, isCrystal: false },
      { id: 13, left: 92, size: 10, duration: 15, delay: -8, opacity: 0.48, drift: 18, isCrystal: true },
      { id: 14, left: 96, size: 6, duration: 14, delay: -2, opacity: 0.42, drift: -12, isCrystal: false },
    ],
    []
  );

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none overflow-hidden z-[5] select-none christmas-snow-layer"
    >
      <style>{`
        @keyframes xmasSnowFall {
          0% {
            transform: translate3d(0, -10vh, 0) rotate(0deg);
            opacity: 0;
          }
          10% {
            opacity: var(--flake-opacity);
          }
          50% {
            transform: translate3d(var(--flake-drift), 48vh, 0) rotate(180deg);
          }
          90% {
            opacity: var(--flake-opacity);
          }
          100% {
            transform: translate3d(calc(var(--flake-drift) * -0.5), 108vh, 0) rotate(360deg);
            opacity: 0;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .christmas-snow-layer {
            display: none !important;
          }
        }
      `}</style>

      {flakes.map((f) => (
        <div
          key={f.id}
          className="absolute top-0 will-change-transform"
          style={
            {
              left: `${f.left}%`,
              width: `${f.size}px`,
              height: `${f.size}px`,
              animation: `xmasSnowFall ${f.duration}s linear infinite`,
              animationDelay: `${f.delay}s`,
              '--flake-opacity': isLight ? Math.min(0.65, f.opacity * 1.1) : f.opacity,
              '--flake-drift': `${f.drift}px`,
            } as React.CSSProperties
          }
        >
          {f.isCrystal ? (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="w-full h-full"
            >
              <g
                stroke={isLight ? '#94a3b8' : '#ffffff'}
                strokeWidth="1.8"
                strokeLinecap="round"
                opacity={isLight ? 0.72 : 0.9}
              >
                <line x1="12" y1="2" x2="12" y2="22" />
                <line x1="2" y1="12" x2="22" y2="12" />
                <line x1="4.9" y1="4.9" x2="19.1" y2="19.1" />
                <line x1="19.1" y1="4.9" x2="4.9" y2="19.1" />
              </g>
            </svg>
          ) : (
            <div
              className={`w-full h-full rounded-full ${
                isLight
                  ? 'bg-sky-300/75 shadow-[0_0_4px_rgba(148,163,184,0.45)]'
                  : 'bg-white/85 shadow-[0_0_6px_rgba(255,255,255,0.65)]'
              }`}
            />
          )}
        </div>
      ))}
    </div>
  );
};

/**
 * Slim draped festive fairy-light garland for top of dashboard or auth cards.
 */
export const ChristmasLightsStrand: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { isLight } = useTheme();

  const bulbs = [
    { x: 24, y: 12, color: '#ef4444', glow: 'rgba(239,68,68,0.65)', delay: '0s' },
    { x: 64, y: 16, color: '#f59e0b', glow: 'rgba(245,158,11,0.65)', delay: '0.45s' },
    { x: 108, y: 17, color: '#10b981', glow: 'rgba(16,185,129,0.65)', delay: '0.9s' },
    { x: 152, y: 14, color: '#fde047', glow: 'rgba(253,224,71,0.65)', delay: '1.35s' },
    { x: 196, y: 12, color: '#ef4444', glow: 'rgba(239,68,68,0.65)', delay: '0.25s' },
    { x: 240, y: 16, color: '#10b981', glow: 'rgba(16,185,129,0.65)', delay: '0.7s' },
    { x: 284, y: 17, color: '#f59e0b', glow: 'rgba(245,158,11,0.65)', delay: '1.15s' },
    { x: 328, y: 14, color: '#ef4444', glow: 'rgba(239,68,68,0.65)', delay: '0.55s' },
    { x: 368, y: 11, color: '#fde047', glow: 'rgba(253,224,71,0.65)', delay: '1.0s' },
  ];

  return (
    <div
      aria-hidden="true"
      className={`w-full pointer-events-none select-none overflow-hidden ${className}`}
    >
      <style>{`
        @keyframes xmasBulbTwinkle {
          0%, 100% { opacity: 0.62; }
          50% { opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .xmas-bulb { animation: none !important; opacity: 0.9 !important; }
        }
      `}</style>
      <svg
        viewBox="0 0 392 26"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-5 sm:h-6 block"
        preserveAspectRatio="none"
      >
        {/* Delicate draped cord */}
        <path
          d="M 0 4 Q 98 20 196 9 Q 294 20 392 4"
          stroke={isLight ? '#94a3b8' : '#3f3f46'}
          strokeWidth="1.2"
          strokeOpacity={isLight ? 0.65 : 0.85}
          fill="none"
        />
        {bulbs.map((b, idx) => (
          <g
            key={idx}
            className="xmas-bulb"
            style={{
              animation: 'xmasBulbTwinkle 2.4s ease-in-out infinite',
              animationDelay: b.delay,
            }}
          >
            {/* Socket */}
            <rect
              x={b.x - 1.6}
              y={b.y - 3.2}
              width="3.2"
              height="3"
              rx="0.8"
              fill={isLight ? '#64748b' : '#52525b'}
            />
            {/* Soft outer halo */}
            <circle cx={b.x} cy={b.y + 2.5} r="5.5" fill={b.glow} opacity={isLight ? 0.25 : 0.42} />
            {/* Bulb glass */}
            <ellipse cx={b.x} cy={b.y + 2.5} rx="2.6" ry="3.5" fill={b.color} />
            {/* Tiny specular dot */}
            <circle cx={b.x - 0.8} cy={b.y + 1.3} r="0.8" fill="#ffffff" opacity="0.85" />
          </g>
        ))}
      </svg>
    </div>
  );
};

/**
 * Charming miniature Santa hat SVG to perch atop avatars or brand icons.
 */
export const MiniSantaHat: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 44 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={`pointer-events-none select-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.28)] ${className}`}
  >
    {/* Red felt cone */}
    <path
      d="M7 25 C10 11 21 4 34 8 C37 9 39 12 37 15 C32 13 27 15 26 24 Z"
      fill="url(#santaHatRed)"
      stroke="#991b1b"
      strokeWidth="0.9"
      strokeLinejoin="round"
    />
    {/* Fluffy white trim brim */}
    <rect x="4" y="22.5" width="25" height="7" rx="3.5" fill="#ffffff" stroke="#e2e8f0" strokeWidth="0.9" />
    {/* Fluffy pom-pom */}
    <circle cx="37.5" cy="14" r="4.2" fill="#ffffff" stroke="#e2e8f0" strokeWidth="0.9" />
    <defs>
      <linearGradient id="santaHatRed" x1="8" y1="6" x2="34" y2="26" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#ef4444" />
        <stop offset="60%" stopColor="#dc2626" />
        <stop offset="100%" stopColor="#b91c1c" />
      </linearGradient>
    </defs>
  </svg>
);

/**
 * Tiny holly leaves & red berries sprig for subtle card corners.
 */
export const ChristmasHollyCorner: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 48 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={`pointer-events-none select-none ${className}`}
  >
    {/* Left holly leaf */}
    <path
      d="M22 18 C15 10 8 10 4 15 C8 17 7 21 4 24 C10 25 16 23 22 18 Z"
      fill="#15803d"
      stroke="#14532d"
      strokeWidth="0.9"
    />
    <path d="M21 18 L9 18" stroke="#4ade80" strokeWidth="0.8" strokeOpacity="0.65" />
    {/* Right holly leaf */}
    <path
      d="M24 18 C31 10 38 11 43 16 C39 19 40 23 42 26 C36 26 29 24 24 18 Z"
      fill="#16a34a"
      stroke="#14532d"
      strokeWidth="0.9"
    />
    <path d="M25 18 L37 19" stroke="#86efac" strokeWidth="0.8" strokeOpacity="0.65" />
    {/* Three glossy crimson berries */}
    <circle cx="23" cy="15.5" r="3.1" fill="#dc2626" />
    <circle cx="20.2" cy="19.5" r="3.1" fill="#ef4444" />
    <circle cx="25.8" cy="19.5" r="3.1" fill="#b91c1c" />
    <circle cx="22.2" cy="14.5" r="0.9" fill="#ffffff" opacity="0.85" />
    <circle cx="19.4" cy="18.6" r="0.9" fill="#ffffff" opacity="0.85" />
    <circle cx="25" cy="18.6" r="0.9" fill="#ffffff" opacity="0.85" />
  </svg>
);

interface ChristmasFestiveGreetingProps {
  userName?: string;
  onDismiss?: () => void;
}

/**
 * Compact, refined Christmas celebration card for the Dashboard Home.
 */
export const ChristmasFestiveGreeting: React.FC<ChristmasFestiveGreetingProps> = ({
  userName,
  onDismiss,
}) => {
  const { isLight } = useTheme();
  const firstName = (userName || '').trim().split(/\s+/)[0] || 'Friend';

  return (
    <div
      className={`relative overflow-hidden rounded-2xl px-4 py-3 border transition-colors ${
        isLight
          ? 'bg-gradient-to-r from-red-50 via-amber-50/70 to-emerald-50 border-red-200/80 text-slate-900 shadow-sm'
          : 'bg-gradient-to-r from-[#241013] via-[#1a1514] to-[#0e1e18] border-red-500/25 text-white shadow-lg shadow-black/30'
      }`}
    >
      {/* Subtle festive shimmer dots */}
      <div
        aria-hidden="true"
        className="absolute -right-6 -top-6 w-24 h-24 rounded-full blur-2xl pointer-events-none bg-amber-400/20"
      />

      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {/* Custom SVG Festive Pine Tree */}
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              isLight
                ? 'bg-white/90 border-red-200/70 shadow-sm'
                : 'bg-red-950/60 border-amber-400/25'
            }`}
          >
            <svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-7 h-7">
              {/* Star */}
              <polygon
                points="18,3 19.4,6.4 23,6.7 20.2,9 21.1,12.5 18,10.6 14.9,12.5 15.8,9 13,6.7 16.6,6.4"
                fill="#fbbf24"
              />
              {/* Tree tiers */}
              <polygon points="18,9 10,18 26,18" fill="#16a34a" />
              <polygon points="18,14 8,24 28,24" fill="#15803d" />
              <polygon points="18,19 6.5,29 29.5,29" fill="#166534" />
              {/* Trunk */}
              <rect x="16" y="29" width="4" height="4" rx="1" fill="#92400e" />
              {/* Mini ornaments */}
              <circle cx="15" cy="16" r="1.4" fill="#ef4444" />
              <circle cx="21" cy="21" r="1.4" fill="#fbbf24" />
              <circle cx="13.5" cy="25.5" r="1.4" fill="#ef4444" />
              <circle cx="22.5" cy="26.5" r="1.4" fill="#fde047" />
            </svg>
          </div>

          <div className="min-w-0">
            <p
              className={`text-xs sm:text-[13px] font-extrabold tracking-tight truncate ${
                isLight ? 'text-red-800' : 'text-amber-300'
              }`}
            >
              Merry Christmas, {firstName}!
            </p>
            <p
              className={`text-[11px] leading-snug mt-0.5 ${
                isLight ? 'text-slate-600' : 'text-stone-300'
              }`}
            >
              Warm festive wishes and joyful rewards all season long.
            </p>
          </div>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss festive greeting"
            className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              isLight
                ? 'text-slate-400 hover:text-slate-700 hover:bg-black/5'
                : 'text-stone-400 hover:text-white hover:bg-white/10'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
