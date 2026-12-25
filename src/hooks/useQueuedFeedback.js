import { useEffect, useRef, useState } from 'react';

export function useQueuedFeedback() {
  const [queued, setQueued] = useState({});
  const timers = useRef(new Map());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);

  function markQueued(id) {
    clearTimeout(timers.current.get(id));
    setQueued((previous) => ({ ...previous, [id]: true }));
    timers.current.set(id, setTimeout(() => {
      timers.current.delete(id);
      setQueued((previous) => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
    }, 1500));
  }

  return [queued, markQueued];
}
