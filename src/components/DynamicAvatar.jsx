import React, { useState, memo } from 'react';

// Solid avatar colors
const AVATAR_PALETTES = [
  'bg-cyan-900',
  'bg-emerald-900',
  'bg-indigo-900',
  'bg-purple-900',
  'bg-rose-900',
  'bg-amber-900',
  'bg-blue-900',
  'bg-teal-900',
];

/**
 * Deterministically pick a solid color based on username string
 */
export function getAvatarPalette(identifier = '') {
  const str = String(identifier || '').trim();
  if (!str) {
    return AVATAR_PALETTES[0];
  }
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % AVATAR_PALETTES.length;
  return AVATAR_PALETTES[index];
}

/**
 * Dynamic Avatar Component
 * - If user has an avatar URL: renders a circular image.
 * - If user has no uploaded picture: renders a perfect circle containing the first letter
 *   of their customUsername (uppercase) with an aesthetically pleasing background.
 */
export const DynamicAvatar = memo(function DynamicAvatar({
  src = '',
  customUsername = '',
  name = '',
  size = 'h-8 w-8',
  textSize = 'text-xs',
  className = '',
  alt = 'User Avatar',
  style = {},
}) {
  const [failedSrc, setFailedSrc] = useState(null);
  const letter = (customUsername || name || 'U')
    .replace(/^@/, '')
    .trim()
    .charAt(0)
    .toUpperCase() || 'U';

  const palette = getAvatarPalette(customUsername || name || letter);

  if (src && src !== failedSrc) {
    return (
      <div
        className={`relative shrink-0 rounded-full overflow-hidden border border-white/10 ${size} ${className}`}
        style={style}
      >
        <img
          src={src}
          alt={alt}
          onError={() => setFailedSrc(src)}
          className="h-full w-full object-cover rounded-full"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 rounded-full flex items-center justify-center font-semibold text-white select-none  ${palette} ${size} ${textSize} ${className}`}
      style={style}
      title={`@${customUsername || 'user'}`}
    >
      <span>{letter}</span>
    </div>
  );
});

export default DynamicAvatar;
