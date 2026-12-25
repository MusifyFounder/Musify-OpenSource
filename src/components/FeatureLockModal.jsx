import React, { memo } from 'react';
import { Lock, X, User, ArrowRight } from 'lucide-react';

export const FeatureLockModal = memo(function FeatureLockModal({
  isOpen,
  featureName = 'This feature',
  onClose,
  onOpenLogin,
}) {
  if (!isOpen) return null;

  return (
      <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/75 animate-fade-in">
        <div
          className="relative w-full max-w-md overflow-hidden rounded-xl border border-neutral-800 bg-theme-panel p-6"
        >
          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 rounded-lg p-1.5 text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex flex-col items-center text-center space-y-4 pt-2">
            {/* Lock Icon */}
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-neutral-900 border border-neutral-700 text-amber-400">
              <Lock className="h-6 w-6" />
            </div>

            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] tabular-nums font-medium bg-amber-950/60 text-amber-400 border border-amber-800/60">
                Pro & Member Feature
              </span>
              <h3 className="text-xl font-semibold text-white">
                Login to Access {featureName}
              </h3>
              <p className="text-xs text-neutral-400 leading-relaxed font-normal max-w-sm">
                <span className="font-semibold text-white">{featureName}</span> requires a free Musify or Google account to synchronize your personal collection, playlists, and AI voice preferences.
              </p>
            </div>

            {/* Feature Perks */}
            <div className="w-full rounded-lg bg-neutral-900 border border-neutral-800 p-3.5 text-left space-y-2 text-xs text-neutral-300">
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>Unlimited Liked Songs & Custom Playlists</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                <span>Ad-Free Hi-Fi Audio Streaming</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                <span>Hands-Free Push-to-Talk Voice Agent</span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex w-full items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="w-1/3 rounded-lg py-2.5 text-xs font-semibold text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
              >
                Continue Free
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onOpenLogin) onOpenLogin();
                }}
                className="flex-1 flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold text-neutral-950 hover:brightness-110 active:brightness-95 transition-colors"
                style={{ backgroundColor: 'var(--theme-accent)' }}
              >
                <User className="h-4 w-4" />
                <span>Sign In with Google</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
  );
});

export default FeatureLockModal;
