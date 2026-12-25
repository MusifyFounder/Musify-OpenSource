import { TIER_PERMISSIONS, useAuthStore } from '../store/useAuthStore';

const levels = {
  free: ['Browse and search', 'Play music and organize your library'],
  budget: ['Everything in Free', 'Profile and avatar customization'],
  pro: ['Everything in Budget', 'Audio Remixer and equalizer', 'Custom colors'],
  musify: ['Everything in Pro', 'Voice Agent', 'Friends, groups and voice calls'],
};

export default function PremiumTab() {
  const tier = useAuthStore(state => state.subscriptionTier);
  return (
    <section aria-labelledby="plans-title" className="h-full overflow-y-auto p-6 sm:p-8">
      <h1 id="plans-title" className="text-3xl font-semibold">Musify plans</h1>
      <p className="mt-3 max-w-2xl text-sm text-neutral-400">
        The administrator of your Musify server manages access. This build does
        not collect payments. Some features need a configured service or a
        compatible audio source.
      </p>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {Object.entries(levels).map(([id, features]) => (
          <article key={id} className="rounded-xl border border-neutral-800 bg-theme-panel p-5">
            <h2 className="text-lg font-semibold">
              {TIER_PERMISSIONS[id].name}
              {tier === id && <span className="ml-3 text-xs text-theme-accent">Current plan</span>}
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-neutral-300">
              {features.map(text => <li key={text}>{text}</li>)}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
