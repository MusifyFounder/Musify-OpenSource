import { platform } from './platform/platformBridge';
import { lazy, Suspense, useEffect, useState } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import ErrorBoundary from './components/ErrorBoundary';
import FloatingNotchApp from './components/FloatingNotchApp';

const MusifyApp = lazy(() => import('./MusifyApp'));

function FloatingNotchWindow() {
  useEffect(() => {
    document.documentElement.dataset.window = 'notch';
    return () => delete document.documentElement.dataset.window;
  }, []);

  return (
    <ThemeProvider>
      <ErrorBoundary title="Desktop player">
        <FloatingNotchApp />
      </ErrorBoundary>
    </ThemeProvider>
  );
}

export default function App() {
  const [resetting, setResetting] = useState(false);
  useEffect(() => {
    const reset = () => setResetting(true);
    window.addEventListener('musify:account-reset', reset);
    return () => window.removeEventListener('musify:account-reset', reset);
  }, []);
  const isNotch = window.location.hash === '#notch' || window.location.search.includes('window=notch');
  if (platform.isElectron && isNotch) return <FloatingNotchWindow />;
  if (resetting) return null;

  return (
    <ErrorBoundary title="Musify">
      <Suspense fallback={null}>
        <MusifyApp />
      </Suspense>
    </ErrorBoundary>
  );
}
