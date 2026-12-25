import { accountStorage } from '../utils/accountStorage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { adjustBrightness, getContrastTextColor, hexToRgbString } from '../utils/colorExtractor';
import { usePlayerStore } from '../store/usePlayerStore';

export const THEME_PRESETS = [
  { id: 'obsidian', name: 'Obsidian', hex: '#d4d4d8' },
  { id: 'emerald', name: 'Emerald', hex: '#10b981' },
  { id: 'indigo', name: 'Indigo', hex: '#6366f1' },
  { id: 'cyan', name: 'Cyan', hex: '#06b6d4' },
  { id: 'pink', name: 'Rose', hex: '#ec4899' },
  { id: 'amber', name: 'Amber', hex: '#f59e0b' },
  { id: 'violet', name: 'Amethyst', hex: '#8b5cf6' },
  { id: 'crimson', name: 'Crimson', hex: '#ef4444' },
];

const ThemeContext = createContext(null);
const isHex = (value) => /^#[0-9a-f]{6}$/i.test(value);

export function ThemeProvider({ children }) {
  const [accentColor, setAccentColor] = useState(() => {
    const stored = accountStorage.getItem('musify_accent_color');
    return isHex(stored) ? stored : THEME_PRESETS[0].hex;
  });
  const [activePresetId, setActivePresetId] = useState(
    () => accountStorage.getItem('musify_preset_id') || THEME_PRESETS[0].id
  );

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--theme-accent', accentColor);
    root.style.setProperty('--theme-accent-rgb', hexToRgbString(accentColor).replaceAll(',', ''));
    root.style.setProperty('--theme-accent-text', getContrastTextColor(accentColor));
    root.style.setProperty('--theme-accent-hover', adjustBrightness(accentColor, -12));
    accountStorage.setItem('musify_accent_color', accentColor);
    usePlayerStore.getState().setActiveThemeColor(accentColor);
  }, [accentColor]);

  useEffect(() => {
    accountStorage.setItem('musify_preset_id', activePresetId);
  }, [activePresetId]);

  useEffect(() => {
    const syncTheme = (event) => {
      if (event.key === accountStorage.storageKey('musify_accent_color') && isHex(event.newValue)) setAccentColor(event.newValue);
      if (event.key === accountStorage.storageKey('musify_preset_id') && event.newValue) setActivePresetId(event.newValue);
    };
    window.addEventListener('storage', syncTheme);
    return () => window.removeEventListener('storage', syncTheme);
  }, []);

  const selectPreset = useCallback(({ id, hex }) => {
    setActivePresetId(id);
    setAccentColor(hex);
  }, []);

  const setCustomColor = useCallback((hex) => {
    if (!isHex(hex)) return;
    setActivePresetId('custom');
    setAccentColor(hex);
  }, []);

  const theme = useMemo(() => ({
    accentColor, activePresetId, selectPreset, setCustomColor, presets: THEME_PRESETS,
  }), [accentColor, activePresetId, selectPreset, setCustomColor]);

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within a ThemeProvider');
  return context;
}
