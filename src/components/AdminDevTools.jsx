import { useState, useRef, useEffect, memo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Shield, Check } from 'lucide-react';
import { useAuthStore, SUBSCRIPTION_TIERS, TIER_PERMISSIONS } from '../store/useAuthStore';

const PLANS = [
  { id: SUBSCRIPTION_TIERS.FREE, label: 'Free', price: '₹0' },
  { id: SUBSCRIPTION_TIERS.BUDGET, label: 'Budget', price: '₹49' },
  { id: SUBSCRIPTION_TIERS.PRO, label: 'Pro', price: '₹89' },
  { id: SUBSCRIPTION_TIERS.MUSIFY, label: 'Musify', price: '₹129' },
];

export const AdminDevTools = memo(function AdminDevTools({ className = '' }) {
  const { user, subscriptionTier, setSubscriptionTier } = useAuthStore(useShallow(state => ({
    user: state.user, subscriptionTier: state.subscriptionTier, setSubscriptionTier: state.setSubscriptionTier,
  })));
  const [feedback, setFeedback] = useState('');
  const [isSwitching, setIsSwitching] = useState(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  if (!(user?.isSuperAdmin === true)) return null;
  const currentTier = subscriptionTier || user?.subscriptionTier || 'free';
  const switchPlan = async tier => {
    if (isSwitching) return;
    setIsSwitching(true); setFeedback('');
    try {
      const saved = await setSubscriptionTier(tier, 99999);
      if (active.current) setFeedback(saved ? `Plan updated to ${TIER_PERMISSIONS[tier]?.name || tier}.` : 'Could not update the plan.');
    } catch (error) {
      if (active.current) setFeedback(error.message || 'Could not update the plan.');
    } finally { if (active.current) setIsSwitching(false); }
  };
  return <section aria-label="Administrator plan tools" className={`audio-module ${className}`}>
    <div className="section-heading"><h2 className="flex items-center gap-2"><Shield size={16} />Plan testing</h2><span>Administrator only</span></div>
    <p className="mb-4 text-xs text-neutral-400">Switch your account plan to check its available features.</p>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {PLANS.map(plan => <button key={plan.id} type="button" disabled={isSwitching} aria-pressed={currentTier === plan.id} onClick={() => switchPlan(plan.id)} className="quiet-button justify-between">
        <span className="flex items-center gap-2">{currentTier === plan.id && <Check size={14} />}{plan.label}</span><span className="text-xs tabular-nums text-neutral-400">{plan.price}</span>
      </button>)}
    </div>
    {feedback && <p role="status" className="mt-3 text-xs text-neutral-300">{feedback}</p>}
  </section>;
});
export default AdminDevTools;
