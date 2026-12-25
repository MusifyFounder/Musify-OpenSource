import { useEffect, useRef } from 'react';

export function useTrackLongPress(open) {
  const press = useRef(null);
  const fired = useRef(false);
  const timer = useRef();
  const clear = () => { clearTimeout(timer.current); press.current = null; };
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    onPointerDown(event) {
      fired.current = false;
      clear();
      if (!open || event.pointerType !== 'touch' || !event.isPrimary) return;
      const { clientX, clientY, pointerId } = event;
      press.current = { clientX, clientY, pointerId };
      timer.current = setTimeout(() => {
        fired.current = true;
        open({ clientX, clientY });
      }, 520);
    },
    onPointerMove(event) {
      const point = press.current;
      if (point && (point.pointerId !== event.pointerId || Math.hypot(point.clientX - event.clientX, point.clientY - event.clientY) > 10)) clear();
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onContextMenu(event) {
      clear();
      if (fired.current) { event.preventDefault(); return; }
      open?.(event);
    },
    onClickCapture(event) {
      if (!fired.current) return;
      fired.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
