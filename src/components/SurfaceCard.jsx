import { useTrackLongPress } from '../hooks/useTrackLongPress';
import { memo } from 'react';

const SurfaceCard = memo(function SurfaceCard({ children, className = '', onClick, onContextMenu, onLongPress, style }) {
  const press = useTrackLongPress(onLongPress);
  return (
    <div
      onClick={onClick}
      {...(onLongPress ? press : { onContextMenu })}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? event => { if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) { event.preventDefault(); onClick(event); } } : undefined}
      className={`relative overflow-hidden rounded-lg surface-panel transition-colors ${className}`}
      style={style}
    >
      <div className="relative z-10 h-full w-full">{children}</div>
    </div>
  );
});

export default SurfaceCard;
