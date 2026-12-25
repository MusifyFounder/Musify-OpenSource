import React, { memo } from 'react';

/**
 * Dynamic Verified Checkmark Icon (verified account style)
 * Fills/strokes with var(--album-accent) to smoothly react to extracted album art colors
 */
const VerifiedTick = memo(function VerifiedTick({
  className = 'h-3.5 w-3.5',
  title = 'Verified Musify Agent',
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`inline-block select-none transition duration-200 ease-out ${className}`}
      title={title}
    >
      {/* Scalloped Verified Badge Geometry */}
      <path
        fill="var(--album-accent, var(--theme-accent))"
        className="transition-colors duration-200"
        d="M22.5 12.5c0-1.58-.875-2.95-2.148-3.6.154-.435.238-.905.238-1.4 0-2.21-1.79-4-4-4-.495 0-.965.084-1.4.238C14.55 2.475 13.18 1.6 11.6 1.6c-1.58 0-2.95.875-3.6 2.148-.435-.154-.905-.238-1.4-.238-2.21 0-4 1.79-4 4 0 .495.084.965.238 1.4C1.575 9.55.7 10.92.7 12.5c0 1.58.875 2.95 2.148 3.6-.154.435-.238.905-.238 1.4 0 2.21 1.79 4 4 4 .495 0 .965-.084 1.4-.238.65 1.273 2.02 2.148 3.6 2.148 1.58 0 2.95-.875 3.6-2.148.435.154.905.238 1.4.238 2.21 0 4-1.79 4-4 0-.495-.084-.965-.238-1.4 1.273-.65 2.148-2.02 2.148-3.6z"
      />
      {/* Checkmark in Center */}
      <path
        fill="#070a13"
        d="M10.2 16.2l-3.5-3.5 1.414-1.414 2.086 2.086 5.6-5.6 1.414 1.414-7.014 7.014z"
      />
    </svg>
  );
});

/**
 * Standard Verified Tick for Musify Plan Subscribers
 * Strictly defined as a perfect small circle with a crisp white checkmark inside.
 */
export const StandardVerifiedTick = memo(function StandardVerifiedTick({
  className = 'h-3.5 w-3.5',
  title = 'Verified Musify Subscriber',
  circleColor,
  checkColor,
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`inline-block select-none shrink-0 ${className}`}
      title={title}
    >
      {/* Perfect Circle Background */}
      <circle
        cx="12"
        cy="12"
        r="10"
        fill={circleColor || 'var(--theme-accent, #38bdf8)'}
        className="transition-colors duration-200"
      />
      {/* Clean Checkmark */}
      <path
        d="M8 12.2l2.6 2.6L16 9"
        stroke={checkColor || '#ffffff'}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
});

export default VerifiedTick;
