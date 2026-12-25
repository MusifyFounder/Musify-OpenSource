import React, { useRef, useEffect, useCallback, memo } from 'react';

/**
 * High-Performance Isolated FX Slider Micro-Component
 * - Uncontrolled input with direct Web Audio API Node mutability
 * - Zero parent React re-renders during continuous dragging
 * - Eliminates Virtual DOM reconciliation collisions and 'insertBefore' DOMExceptions
 */
const FXSlider = memo(function FXSlider({
  label,
  sublabel,
  min,
  max,
  step = 0.5,
  unit = 'dB',
  externalValue,
  onChange,
  targetNodeRef,
  paramName = 'gain',
  transform,
  companionNodeRef,
  companionTransform,
  accentColor = 'var(--theme-accent)',
}) {
  const inputRef = useRef(null);
  const displayValRef = useRef(null);
  const lastValRef = useRef(externalValue ?? 0);

  // Helper to format display text
  const formatDisplay = useCallback((val) => {
    const num = Number(val) || 0;
    if (unit === 'dB') {
      return `${num > 0 ? '+' : ''}${num.toFixed(1)} dB`;
    }
    if (unit === '%') {
      return `${Math.round(num)}%`;
    }
    if (unit === 'x') {
      return `${num.toFixed(2)}x`;
    }
    return `${num.toFixed(1)} ${unit}`;
  }, [unit]);

  // Sync when preset or external value updates (e.g., preset button click)
  useEffect(() => {
    if (externalValue !== undefined && externalValue !== null) {
      lastValRef.current = externalValue;
      if (inputRef.current) {
        inputRef.current.value = externalValue;
      }
      if (displayValRef.current) {
        displayValRef.current.textContent = formatDisplay(externalValue);
      }
    }
  }, [externalValue, formatDisplay]);

  // Handle continuous input drag - strictly direct Web Audio API mutation
  const handleInput = (e) => {
    const rawVal = parseFloat(e.target.value);
    if (!Number.isFinite(rawVal)) return;

    lastValRef.current = rawVal;
    onChange?.(rawVal);

    // 1. Direct Web Audio API node mutability without calling parent setState
    if (targetNodeRef && targetNodeRef.current) {
      try {
        const audioVal = transform ? transform(rawVal) : rawVal;
        const node = targetNodeRef.current;

        if (paramName === 'gain' && node.gain) {
          node.gain.value = audioVal;
        } else if (paramName === 'frequency' && node.frequency) {
          node.frequency.value = audioVal;
        }
      } catch (err) {
        console.warn('Direct node gain mutation notice:', err);
      }
    }

    // 2. Companion node mutation (e.g. dryGain paired with wetGain)
    if (companionNodeRef && companionNodeRef.current && companionTransform) {
      try {
        const compVal = companionTransform(rawVal);
        if (companionNodeRef.current.gain) {
          companionNodeRef.current.gain.value = compVal;
        }
      } catch (err) {}
    }

    // 3. Direct DOM text update - zero React reconciliation
    if (displayValRef.current) {
      displayValRef.current.textContent = formatDisplay(rawVal);
    }
  };

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="flex flex-col space-y-1.5 p-3 rounded-lg bg-neutral-900 border border-neutral-800 hover:border-neutral-700 transition-colors"
    >
      <div className="flex items-center justify-between text-xs">
        <div>
          <span className="font-semibold text-neutral-200">{label}</span>
          {sublabel && (
            <span className="block text-[10px] text-neutral-500 tabular-nums">{sublabel}</span>
          )}
        </div>
        <span
          ref={displayValRef}
          className="tabular-nums text-[11px] font-semibold text-neutral-300 bg-neutral-800 px-2 py-0.5 rounded"
        >
          {formatDisplay(externalValue ?? 0)}
        </span>
      </div>

      <input
        ref={inputRef}
        type="range"
        min={min}
        max={max}
        step={step}
        defaultValue={externalValue ?? 0}
        onChange={handleInput}
        aria-label={label}
        className="w-full h-1.5 bg-neutral-700 rounded-lg appearance-none cursor-pointer focus:outline-none"
        style={{ accentColor }}
      />

      <div className="flex justify-between text-[9px] tabular-nums text-slate-500 select-none">
        <span>
          {min} {unit}
        </span>
        <span>
          0 {unit}
        </span>
        <span>
          {max > 0 ? `+${max}` : max} {unit}
        </span>
      </div>
    </div>
  );
});

export default FXSlider;
