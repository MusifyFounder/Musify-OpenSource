import React, { useEffect, useRef, memo } from 'react';
import { useSpotify } from '../context/SpotifyContext';

const Visualizer = memo(function Visualizer({
  bars = 28,
  height = 48,
  className = '',
}) {
  const { isPlaying, isWindowVisible, analyserRef, audioCtxRef } = useSpotify();
  const barRefs = useRef([]);
  const rafIdRef = useRef(null);

  useEffect(() => {
    const totalBars = bars;

    if (!isPlaying) {
      for (let i = 0; i < totalBars; i++) {
        const el = barRefs.current[i];
        if (el) el.style.transform = 'scaleY(0.08)';
      }
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      return;
    }

    if (!isWindowVisible || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      return;
    }

    // Ensure AudioContext is active
    if (audioCtxRef?.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }

    const analyser = analyserRef?.current;
    if (!analyser) return;
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const updateBars = () => {
      if (!isPlaying) return;

      const currentAnalyser = analyserRef?.current;
      if (currentAnalyser) {
        // Read live frequency data (bass, mids, highs)
        currentAnalyser.getByteFrequencyData(dataArray);

        for (let i = 0; i < totalBars; i++) {
          const el = barRefs.current[i];
          if (!el) continue;

          // Map index to frequency bins across the spectrum (bass at low index, mids, highs at top index)
          const binIndex = Math.min(
            bufferLength - 1,
            Math.floor((i / totalBars) * bufferLength)
          );

          const val = dataArray[binIndex] || 0;
          el.style.transform = `scaleY(${Math.max(0.08, val / 255)})`;
        }
      }

      rafIdRef.current = requestAnimationFrame(updateBars);
    };

    rafIdRef.current = requestAnimationFrame(updateBars);

    return () => {
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [bars, isPlaying, isWindowVisible, analyserRef, audioCtxRef]);

  return (
    <div
      className={`flex items-end justify-center gap-1 overflow-hidden px-2 ${className}`}
      style={{
        height: `${height}px`,
      }}
    >
      {Array.from({ length: bars }).map((_, idx) => (
        <div
          key={idx}
          ref={(el) => { barRefs.current[idx] = el; }}
          className="h-full w-1.5 origin-bottom rounded-full"
          style={{
            backgroundColor: 'var(--album-accent)',
            opacity: isPlaying ? 0.95 : 0.3,
            transform: 'scaleY(0.08)',
          }}
        />
      ))}
    </div>
  );
});

export default Visualizer;
