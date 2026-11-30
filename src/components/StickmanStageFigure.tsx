import React from 'react';
import type { StageCharacterProfile } from '../game/lobbyState';

interface StickmanStageFigureProps {
  profile: StageCharacterProfile;
  selected: boolean;
  isMine: boolean;
}

export const StickmanStageFigure: React.FC<StickmanStageFigureProps> = ({
  profile,
  selected,
  isMine,
}) => {
  const { id, color, headStyle } = profile;
  const isHollow = headStyle === 'hollow';
  const beamGradId = `spotlight-beam-${id}`;
  const floorGradId = `spotlight-floor-${id}`;

  return (
    <div className="relative flex h-44 sm:h-52 w-full items-end justify-center overflow-visible">
      {/* Top Spotlight Fixture (always mounted at ceiling, illuminates when selected) */}
      <div
        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 flex flex-col items-center z-0"
        aria-hidden="true"
      >
        <div className="h-2 w-8 rounded-b-md border border-slate-600/80 bg-slate-900 shadow-md flex items-center justify-center">
          <div
            className="h-1 w-5 rounded-full transition-all duration-300"
            style={{
              backgroundColor: selected ? '#FFFBEB' : '#1E293B',
              boxShadow: selected ? `0 0 12px 3px ${color}` : 'none',
            }}
          />
        </div>
      </div>

      {/* Overhead Volumetric Top Spotlight Cone (light from above) */}
      <svg
        viewBox="0 0 120 200"
        className={`pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-300 ${
          selected ? 'opacity-100' : 'opacity-0'
        }`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={beamGradId} x1="0.5" y1="0" x2="0.5" y2="1">
            <stop offset="0%" stopColor="#FFFBEB" stopOpacity="0.52" />
            <stop offset="32%" stopColor={color} stopOpacity="0.24" />
            <stop offset="82%" stopColor={color} stopOpacity="0.11" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
          <radialGradient id={floorGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
            <stop offset="45%" stopColor={color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* Top-down spotlight beam */}
        <polygon points="48,6 72,6 112,188 8,188" fill={`url(#${beamGradId})`} />
        {/* Illuminated floor pool under stepped-forward character */}
        <ellipse cx="60" cy="184" rx="46" ry="12" fill={`url(#${floorGradId})`} />
      </svg>

      {/* Dimmed rear-stage shadow when unselected */}
      <div
        className={`pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 h-2.5 w-12 rounded-full transition-all duration-300 ${
          selected ? 'opacity-0 scale-125' : 'opacity-50 scale-100'
        }`}
        style={{ backgroundColor: 'rgba(2, 6, 23, 0.7)' }}
        aria-hidden="true"
      />

      {/* Stickman Character Body: steps forward toward viewer & lights up when selected, steps back & dims when unselected */}
      <div
        className="relative z-10 mb-6 sm:mb-5 transition-all duration-300 ease-out"
        style={{
          transform: selected
            ? 'translateY(14px) scale(1.16)'
            : 'translateY(-14px) scale(0.84)',
          opacity: selected ? 1 : 0.28,
        }}
      >
        <svg
          viewBox="0 0 96 128"
          className="h-28 w-22 sm:h-32 sm:w-24 overflow-visible"
          aria-hidden="true"
        >
          {/* Subtle crisp spotlight aura behind selected figure */}
          {selected && (
            <ellipse
              cx="48"
              cy="64"
              rx="26"
              ry="44"
              fill={color}
              opacity="0.14"
            />
          )}

          {/* Head */}
          <circle
            cx="48"
            cy="24"
            r="12"
            fill={isHollow ? '#09111E' : color}
            stroke={color}
            strokeWidth={isHollow ? '5.2' : '2'}
          />

          {/* Spine & Torso */}
          <path
            d="M48 36 L48 72"
            stroke={color}
            strokeWidth="6.2"
            strokeLinecap="round"
            fill="none"
          />

          {/* Arms: confident ready stance when stepped forward vs. relaxed back pose when dimmed */}
          {selected ? (
            <>
              <path
                d="M48 44 L31 58 L25 71"
                stroke={color}
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              <path
                d="M48 44 L66 56 L73 66"
                stroke={color}
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              {/* Stepped-forward stance legs */}
              <path
                d="M48 72 L36 96 L32 117"
                stroke={color}
                strokeWidth="5.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              <path
                d="M48 72 L60 95 L66 119"
                stroke={color}
                strokeWidth="5.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </>
          ) : (
            <>
              <path
                d="M48 44 L36 60 L34 75"
                stroke={color}
                strokeWidth="5.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              <path
                d="M48 44 L60 60 L62 75"
                stroke={color}
                strokeWidth="5.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              {/* Relaxed rear standing legs */}
              <path
                d="M48 72 L41 96 L39 116"
                stroke={color}
                strokeWidth="5.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              <path
                d="M48 72 L55 96 L57 116"
                stroke={color}
                strokeWidth="5.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </>
          )}

          {/* Subtle crown/arrow indicator above player's own active selection */}
          {isMine && selected && (
            <path
              d="M42 4 L48 10 L54 4"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          )}
        </svg>
      </div>
    </div>
  );
};
