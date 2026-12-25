import React, { memo } from 'react';
import { StandardVerifiedTick } from './VerifiedTick';
import { useAuthStore } from '../store/useAuthStore';

/**
 * Normalizes any plan string/tier into standard plan keys: 'Free', 'Budget', 'Pro', 'Musify'
 */
export function normalizePlanKey(rawPlan) {
  if (!rawPlan) return 'Free';
  const str = String(rawPlan).trim().toLowerCase();
  if (str.includes('musify')) return 'Musify';
  if (str.includes('pro')) return 'Pro';
  if (str.includes('budget')) return 'Budget';
  return 'Free';
}

/**
 * Dynamic Subscription PlanBadge component
 * Aesthetic: Pill-shape with thin colored border, tier-specific colors.
 *
 * - Administrator badge: Regardless of plan, renders "Founder" (Amber/Gold theme)
 * - 'Free': "Free User" (Gray theme)
 * - 'Budget': "Budget User" (Bronze/Orange theme)
 * - 'Pro': "Pro" (Green/Gold theme, matching visual reference)
 * - 'Musify': "Musify" (Premium theme, tick removed)
 */
export const PlanBadge = memo(function PlanBadge({ plan, user, ignoreFounder = false, className = '' }) {
  const storeUser = useAuthStore((state) => state.user);
  const storeTier = useAuthStore((state) => state.subscriptionTier);

  const targetUser = user || storeUser;
  const isFounder = !ignoreFounder && ((targetUser?.isSuperAdmin === true));

  // The server determines the account role.
  if (isFounder) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium   border border-amber-500/50 bg-amber-950/50 text-amber-300 select-none ${className}`}
        title="Musify administrator"
      >
        <span>Founder</span>
        <StandardVerifiedTick
          className="h-3 w-3 shrink-0 inline-block align-middle"
          circleColor="#ffffff"
          checkColor="#09090b"
          title="Verified Founder"
        />
      </span>
    );
  }

  const activePlan = plan !== undefined ? plan : (targetUser?.currentPlan || targetUser?.subscriptionTier || (!user && storeTier) || 'Free');
  const normalizedKey = normalizePlanKey(activePlan);

  switch (normalizedKey) {
    case 'Budget':
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium   border border-amber-500/40 bg-amber-950/40 text-amber-400 select-none ${className}`}
          title="Musify Budget Plan Subscriber"
        >
          Budget User
        </span>
      );

    case 'Pro':
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium   border border-emerald-500/40 bg-emerald-950/40 text-emerald-400 select-none ${className}`}
          title="Musify Pro Plan Subscriber"
        >
          Pro
        </span>
      );

    case 'Musify':
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium   border border-purple-500/40 bg-purple-950/40 text-purple-300 select-none ${className}`}
          title="Musify Ultimate All-Access Subscriber"
        >
          Musify
        </span>
      );

    case 'Free':
    default:
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium   border border-neutral-700 bg-neutral-800 text-neutral-300 select-none ${className}`}
          title="Musify Free Plan Listener"
        >
          Free User
        </span>
      );
  }
});

export default PlanBadge;
