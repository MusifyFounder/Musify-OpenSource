import { useSyncExternalStore } from 'react';
const query = window.matchMedia('(max-width: 767px)');
export function usePhone() { return useSyncExternalStore(fn => { query.addEventListener('change', fn); return () => query.removeEventListener('change', fn); }, () => query.matches); }
const touchQuery = window.matchMedia('(max-width: 1023px), (pointer: coarse)');
export function useIslandViewport() { return useSyncExternalStore(fn => { touchQuery.addEventListener('change', fn); return () => touchQuery.removeEventListener('change', fn); }, () => touchQuery.matches); }
