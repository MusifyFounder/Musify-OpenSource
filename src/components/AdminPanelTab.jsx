import { platformBridge } from '../platform/platformBridge';
import React, { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldAlert,
  Users,
  UserCheck,
  Search,
  RefreshCw,
  Ban,
  CheckCircle,
  AlertTriangle,
  Lock,
  Mail,
  User as UserIcon,
  ChevronRight,
  Shield,
  ArrowRight,
  Trash2,
  Loader2,
} from 'lucide-react';
import PlanBadge from './PlanBadge';
import SurfaceCard from './SurfaceCard';
import { useAuthStore } from '../store/useAuthStore';

const AVAILABLE_PLANS = [
  { id: 'free', currentPlan: 'Free', name: 'Free Plan' },
  { id: 'budget', currentPlan: 'Budget', name: 'Budget Plan' },
  { id: 'pro', currentPlan: 'Pro', name: 'Pro Plan' },
  { id: 'musify', currentPlan: 'Musify', name: 'Musify Plan' },
];

export const AdminPanelTab = memo(function AdminPanelTab({ onNavigateToTab }) {
  const user = useAuthStore((state) => state.user);
  const [activeSubTab, setActiveSubTab] = useState('directory'); // 'directory' | 'management'
  const [usersList, setUsersList] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedPlanToAssign, setSelectedPlanToAssign] = useState('Free');
  const [feedback, setFeedback] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  const adminEmail = user?.email;
  const isSuper = user?.isSuperAdmin === true;
  const requestRevision = useRef(0);

  // Task 2: Strict Security Check - Redirect to home if unauthorized
  useEffect(() => {
    if (!isSuper) {
      if (onNavigateToTab) {
        onNavigateToTab('home');
      }
    }
  }, [isSuper, onNavigateToTab]);

  // Fetch all users from backend
  const fetchUsers = useCallback(async () => {
    const revision = ++requestRevision.current;
    setIsLoading(true);
    try {
      const result = await platformBridge.adminGetUsers();
      if (!Array.isArray(result.users)) throw new Error(result.error || 'Invalid users directory response.');
      if (revision !== requestRevision.current) return;
      setUsersList(result.users);
      setSelectedUser(previous => previous ? result.users.find(row => row.email === previous.email) || null : null);
      setFeedback(previous => previous?.type === 'error' ? null : previous);
    } catch (error) {
      if (revision === requestRevision.current) setFeedback({ type: 'error', text: error.message });
    } finally { if (revision === requestRevision.current) setIsLoading(false); }
  }, [adminEmail]);

  useEffect(() => {
    if (!isSuper) return;
    void fetchUsers();
    const poll = setInterval(fetchUsers, 15000);
    return () => { clearInterval(poll); ++requestRevision.current; };
  }, [isSuper, fetchUsers]);
  // Filtered users directory list based on search
  const filteredUsers = useMemo(() => {
    if (!searchQuery.trim()) return usersList;
    const query = searchQuery.toLowerCase().trim();
    return usersList.filter(
      (u) =>
        (u.email && u.email.toLowerCase().includes(query)) ||
        (u.username && u.username.toLowerCase().includes(query)) ||
        (u.customDisplayName && u.customDisplayName.toLowerCase().includes(query)) ||
        (u.customUsername && u.customUsername.toLowerCase().includes(query)) ||
        (u.currentPlan && u.currentPlan.toLowerCase().includes(query))
    );
  }, [usersList, searchQuery]);

  const handleSelectUserForManagement = (target) => {
    setSelectedUser(target);
    setSelectedPlanToAssign(target.currentPlan || 'Free');
    setActiveSubTab('management');
  };

  // Task 3.2: Overwrite user plan
  const handleUpdatePlan = async () => {
    if (!selectedUser) return;
    setActionLoading(true);
    setFeedback(null);

    const planObj = AVAILABLE_PLANS.find(
      (p) => p.currentPlan.toLowerCase() === selectedPlanToAssign.toLowerCase()
    ) || AVAILABLE_PLANS[0];

    try {
      const res = await platformBridge.adminUpdatePlan({ targetEmail: selectedUser.email, tier: planObj.id });

      if (res?.success) {
        await fetchUsers();
        setFeedback({
          type: 'success',
          text: `Plan updated to ${planObj.currentPlan}`,
        });
      } else {
        setFeedback({ type: 'error', text: res?.error || 'Failed to update plan' });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Network error updating plan' });
    } finally {
      setActionLoading(false);
    }
  };

  // Task 3.2: Ban / Unban user action
  const handleToggleBan = async () => {
    if (!selectedUser) return;
    if ((selectedUser?.isSuperAdmin === true)) {
      setFeedback({ type: 'error', text: 'Security constraint: Cannot ban the Super Admin account' });
      return;
    }

    const nextBanStatus = !Boolean(selectedUser.isBanned);
    setActionLoading(true);
    setFeedback(null);

    try {
      const res = await platformBridge.adminToggleBan({ targetEmail: selectedUser.email, isBanned: nextBanStatus });

      if (res?.success) {
        await fetchUsers();
        const actionLabel = nextBanStatus ? 'Banned' : 'Unbanned';
        setFeedback({
          type: 'success',
          text: `User ${actionLabel.toLowerCase()}`,
        });
      } else {
        setFeedback({ type: 'error', text: res?.error || 'Failed to update ban status' });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Error communicating ban request' });
    } finally {
      setActionLoading(false);
    }
  };

  // Task 1 & Task 3: Hard Delete / Remove Account Permanently
  const handleConfirmDelete = async () => {
    if (!selectedUser) return;
    if ((selectedUser?.isSuperAdmin === true)) {
      setFeedback({ type: 'error', text: 'Security constraint: Cannot delete the Super Admin / Developer account' });
      setShowDeleteModal(false);
      return;
    }

    setActionLoading(true);
    setFeedback(null);

    try {
      const res = await platformBridge.adminRemoveUser({ targetEmail: selectedUser.email });

      if (res?.success) {
        // Task 3.4: Show success toast ("User removed permanently")
        setFeedback({
          type: 'success',
          text: 'User removed permanently',
        });
        // Dynamically remove that user's row from the Admin Panel's Users Directory table without requiring a page refresh
        const deletedId = selectedUser._id;
        const deletedEmail = selectedUser.email;
        setUsersList((prev) => prev.filter((u) => (deletedId ? String(u._id) !== String(deletedId) : true) && u.email !== deletedEmail));
        setSelectedUser(null);
        setShowDeleteModal(false);
      } else {
        setFeedback({ type: 'error', text: res?.error || 'Failed to remove user' });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Error communicating deletion request' });
    } finally {
      setActionLoading(false);
    }
  };

  if (!isSuper) {
    return (
      <div className="flex h-full w-full items-center justify-center p-8 text-center select-none">
        <div className="max-w-md p-6 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-4">
          <Lock className="h-10 w-10 text-rose-500 mx-auto" />
          <h2 className="text-lg font-semibold text-white">403 Forbidden</h2>
          <p className="text-xs text-neutral-400">
            Access to the Admin Panel is restricted exclusively to the system administrator.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto p-6 sm:p-8 space-y-6 scrollbar-thin select-none">
      {/* Top Header & Security Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-800">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-transparent text-[11px] font-normal text-neutral-400 mb-2">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
            Administrator access
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-white flex items-center gap-2">
            Admin Panel
          </h1>
          <p className="text-xs text-neutral-400 mt-1">
            Users, plans, and account access
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchUsers}
            disabled={isLoading}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700 transition-colors"
            title="Refresh Directory from MongoDB"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin text-amber-400' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Sub-Navigation Menu: [Users Directory] vs [User Management] */}
      <div className="flex items-center gap-2 border-b border-neutral-800/80 pb-3">
        <button
          type="button"
          onClick={() => setActiveSubTab('directory')}
          className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold transition ${
            activeSubTab === 'directory'
              ? 'bg-neutral-200 text-neutral-950'
              : 'bg-neutral-900 text-neutral-400 hover:text-white hover:bg-neutral-800 border border-neutral-800'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>Users Directory</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] tabular-nums font-semibold ${
              activeSubTab === 'directory'
                ? 'bg-neutral-950/20 text-neutral-950'
                : 'bg-neutral-800 text-neutral-400'
            }`}
          >
            {usersList.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('management')}
          className={`flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold transition ${
            activeSubTab === 'management'
              ? 'bg-neutral-200 text-neutral-950'
              : 'bg-neutral-900 text-neutral-400 hover:text-white hover:bg-neutral-800 border border-neutral-800'
          }`}
        >
          <UserCheck className="h-4 w-4" />
          <span>User Management</span>
          {selectedUser && (
            <span className="hidden sm:inline-block text-[10px] text-neutral-300 tabular-nums">
              (@{selectedUser.customUsername || selectedUser.username})
            </span>
          )}
        </button>
      </div>

      {/* Toast Feedback Alert */}
      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 animate-fade-in ${
            feedback.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
              : 'bg-rose-950/60 border-rose-500/50 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-neutral-400 hover:text-white text-xs px-2"
          >
            ✕
          </button>
        </div>
      )}

      {/* =========================================================================
          SUB-TAB 1: USERS DIRECTORY
          ========================================================================= */}
      {activeSubTab === 'directory' && (
        <div className="space-y-4">
          {/* Search bar inside directory */}
          <div className="relative max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search directory by email, username, or plan..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-600 transition-colors"
            />
          </div>

          {/* Directory Table */}
          <div className="rounded-xl border border-neutral-800 bg-theme-panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-theme-bg text-neutral-400 text-[11px] font-medium border-b border-neutral-800">
                  <tr>
                    <th className="px-4 py-3.5">User & Identity</th>
                    <th className="px-4 py-3.5">Email Address</th>
                    <th className="px-4 py-3.5">Current Plan</th>
                    <th className="px-4 py-3.5">Account Status</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/80 text-neutral-300">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-neutral-500">
                        {isLoading ? (
                          <div className="flex items-center justify-center gap-2">
                            <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />
                            <span>Loading users from database...</span>
                          </div>
                        ) : (
                          'No users found matching query'
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const isTargetSuper = (u?.isSuperAdmin === true);
                      return (
                        <tr
                          key={u._id || u.email}
                          className="hover:bg-neutral-850/60 transition-colors group"
                        >
                          {/* User Column */}
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              {u.picture ? (
                                <img
                                  src={u.picture}
                                  alt={u.username || 'User'}
                                  className="h-8 w-8 rounded-full object-cover border border-neutral-700 shrink-0"
                                />
                              ) : (
                                <div className="h-8 w-8 rounded-full bg-neutral-800 border border-neutral-700 flex items-center justify-center text-neutral-400 shrink-0 font-semibold text-[11px]">
                                  {(u.customDisplayName || u.username || u.name || 'U')[0]}
                                </div>
                              )}
                              <div className="space-y-0.5">
                                <div className="font-semibold text-white flex items-center gap-1.5">
                                  <span>{u.customDisplayName || u.name || 'Musify User'}</span>
                                  {isTargetSuper && (
                                    <span className="px-1.5 py-0.2 rounded text-[8px] tabular-nums bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                      Dev
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] tabular-nums text-sky-400">
                                  @{u.customUsername || u.username || 'user'}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Email Column */}
                          <td className="px-4 py-3 tabular-nums text-neutral-400">
                            <span className="blur-sm hover:blur-none focus:blur-none transition duration-200 cursor-crosshair select-none" tabIndex={0} title="Hover or focus to reveal email">
                              {u.email}
                            </span>
                          </td>

                          {/* Dynamically Rendered Plan Badge */}
                          <td className="px-4 py-3">
                            <PlanBadge user={u} plan={u.currentPlan || u.subscriptionTier} />
                          </td>

                          {/* Status Badge */}
                          <td className="px-4 py-3">
                            {u.isBanned ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] tabular-nums font-semibold bg-rose-950/70 text-rose-400 border border-rose-800">
                                <Ban className="h-3 w-3" />
                                Banned
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] tabular-nums font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-800/60">
                                <CheckCircle className="h-3 w-3" />
                                Active
                              </span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleSelectUserForManagement(u)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-neutral-800 hover:bg-amber-500 hover:text-neutral-950 text-neutral-200 border border-neutral-700 transition-colors inline-flex items-center gap-1"
                            >
                              <span>Manage</span>
                              <ChevronRight className="h-3 w-3" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          SUB-TAB 2: USER MANAGEMENT (ACTION CENTER)
          ========================================================================= */}
      {activeSubTab === 'management' && (
        <div className="space-y-6 max-w-4xl">
          {/* Quick User Picker / Search */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-neutral-300">
              Select or Search User to Manage
            </label>
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search user by username, display name, or email..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-neutral-600 transition-colors"
              />
            </div>

            {/* Live Search Quick Results List */}
            {searchQuery.trim() && (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-neutral-800 bg-theme-panel p-2 space-y-1">
                {filteredUsers.slice(0, 6).map((u) => (
                  <button
                    key={u._id || u.email}
                    type="button"
                    onClick={() => {
                      setSelectedUser(u);
                      setSelectedPlanToAssign(u.currentPlan || 'Free');
                      setSearchQuery('');
                    }}
                    className="w-full flex items-center justify-between p-2 rounded-lg text-left hover:bg-neutral-850 transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="h-6 w-6 rounded-full bg-neutral-800 flex items-center justify-center text-xs font-semibold text-neutral-300">
                        {(u.customDisplayName || u.username || 'U')[0]}
                      </div>
                      <span className="text-xs font-semibold text-white">
                        {u.customDisplayName || u.name}
                      </span>
                      <span className="text-[11px] tabular-nums text-sky-400">
                        @{u.customUsername || u.username}
                      </span>
                    </div>
                    <PlanBadge user={u} plan={u.currentPlan} />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Action Center Workstation */}
          {selectedUser ? (
            <SurfaceCard
              className="p-6 rounded-2xl bg-theme-panel border border-neutral-800 space-y-6"
            >
              {/* Target User Info Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-800 pb-5">
                <div className="flex items-center gap-4">
                  {selectedUser.picture ? (
                    <img
                      src={selectedUser.picture}
                      alt={selectedUser.username}
                      className="h-14 w-14 rounded-full object-cover border-2 border-neutral-700"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-full bg-neutral-800 border-2 border-neutral-700 flex items-center justify-center text-lg font-semibold text-white">
                      {(selectedUser.customDisplayName || selectedUser.username || 'U')[0]}
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-semibold text-white">
                        {selectedUser.customDisplayName || selectedUser.name || 'User'}
                      </h3>
                      <PlanBadge user={selectedUser} plan={selectedUser.currentPlan} />
                      {selectedUser.isBanned && (
                        <span className="px-2 py-0.5 rounded-full text-[9px] tabular-nums font-semibold bg-rose-950 text-rose-400 border border-rose-800">
                          BANNED
                        </span>
                      )}
                    </div>
                    <p className="text-xs tabular-nums text-sky-400">
                      @{selectedUser.customUsername || selectedUser.username || 'user'}
                    </p>
                    <p className="text-xs text-neutral-400 tabular-nums flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-neutral-500" />
                      <span className="blur-sm hover:blur-none focus:blur-none transition duration-200 cursor-crosshair select-none" tabIndex={0} title="Hover or focus to reveal email">
                        {selectedUser.email}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="text-right text-[11px] tabular-nums text-neutral-500">
                  <div>Account ID: {String(selectedUser._id || '').slice(-8)}</div>
                  <div>Plan Tier: <strong className="text-neutral-300">{selectedUser.currentPlan || 'Free'}</strong></div>
                </div>
              </div>

              {/* Action 1: Overwrite Current Plan */}
              <div className="space-y-3">
                <label className="text-xs font-medium text-neutral-300 flex items-center gap-2">
                  Overwrite Subscription Plan (Instant RBAC Sync)
                </label>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <select
                    value={selectedPlanToAssign}
                    onChange={(e) => setSelectedPlanToAssign(e.target.value)}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-neutral-900 border border-neutral-700 text-xs text-white font-medium focus:outline-none focus:border-neutral-500"
                  >
                    {AVAILABLE_PLANS.map((p) => (
                      <option key={p.id} value={p.currentPlan}>
                        {p.name} ({p.currentPlan})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={handleUpdatePlan}
                    disabled={actionLoading}
                    className="px-5 py-2.5 rounded-md text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-neutral-950 transition-colors flex items-center justify-center gap-2 shrink-0"
                  >
                    <CheckCircle className="h-4 w-4" />
                    <span>Apply Plan Overwrite</span>
                  </button>
                </div>
                <p className="text-[11px] text-neutral-500">
                  Updates permissions in MongoDB Atlas. Authenticated clients receive the change on refresh.
                </p>
              </div>

              {/* Action 2: Critical Ban / Unban Toggle */}
              <div className="pt-4 border-t border-neutral-800 space-y-3">
                <label className="text-xs font-medium text-neutral-300 flex items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                  Critical Security Actions: Ban / Suspend Account
                </label>

                <div className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-white flex items-center gap-2">
                      <span>Status:</span>
                      {selectedUser.isBanned ? (
                        <span className="text-rose-400 font-semibold">Suspended (Banned from Musify)</span>
                      ) : (
                        <span className="text-emerald-400 font-semibold">Good Standing (Active)</span>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-400">
                      Banned users are rejected immediately by the Socket.io signaling server and login endpoints.
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
                    {/* Ban / Unban Toggle Button */}
                    <button
                      type="button"
                      onClick={handleToggleBan}
                      disabled={actionLoading || (selectedUser?.isSuperAdmin === true)}
                      className={`px-4 py-2.5 rounded-md text-xs font-semibold transition-colors flex items-center justify-center gap-2 shrink-0 ${
                        (selectedUser?.isSuperAdmin === true)
                          ? 'bg-neutral-800 text-neutral-500 cursor-not-allowed border border-neutral-700'
                          : selectedUser.isBanned
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700'
                      }`}
                    >
                      <Ban className="h-4 w-4" />
                      <span>{selectedUser.isBanned ? 'Unban User' : 'Ban User'}</span>
                    </button>

                    {/* Task 2: Solid Red "Delete User" / "Remove Account" Button */}
                    <button
                      type="button"
                      onClick={() => setShowDeleteModal(true)}
                      disabled={actionLoading || (selectedUser?.isSuperAdmin === true)}
                      title={(selectedUser?.isSuperAdmin === true) ? 'Super Admin cannot be deleted' : 'Permanently remove user account'}
                      className={`px-4 py-2.5 rounded-md text-xs font-semibold transition-colors flex items-center justify-center gap-2 shrink-0 ${
                        (selectedUser?.isSuperAdmin === true)
                          ? 'bg-neutral-800 text-neutral-500 cursor-not-allowed border border-neutral-700'
                          : 'bg-red-600 hover:bg-red-700 text-white'
                      }`}
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Delete User</span>
                    </button>
                  </div>
                </div>
              </div>
            </SurfaceCard>
          ) : (
            <div className="py-12 text-center rounded-2xl border border-dashed border-neutral-800 bg-theme-panel p-6 space-y-2">
              <UserIcon className="h-8 w-8 text-neutral-500 mx-auto" />
              <h4 className="text-sm font-semibold text-neutral-300">No User Selected</h4>
              <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                Search for a user in the box above or pick any user from the Users Directory tab to manage their plan or ban status.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Task 3: Safety Confirmation Modal for Permanent Hard Deletion */}
      {showDeleteModal && selectedUser && createPortal(
        <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/80 animate-fade-in select-none">
          <div role="dialog" aria-modal="true" aria-label="Confirm permanent removal" className="relative w-full max-w-md rounded-2xl bg-theme-panel border border-neutral-800 p-6 space-y-5">
            {/* Warning Icon & Header */}
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-400 border border-red-500/30">
                <AlertTriangle className="h-6 w-6 text-red-500" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-white">
                  Confirm Permanent Removal
                </h3>
                <p className="text-xs text-neutral-400 leading-relaxed font-normal">
                  Are you sure you want to PERMANENTLY remove <strong className="text-white font-medium">{selectedUser.customDisplayName || selectedUser.username || 'this user'}</strong>? This action cannot be undone.
                </p>
              </div>
            </div>

            {/* Target Details Summary Box */}
            <div className="p-3.5 rounded-xl bg-neutral-900/90 border border-neutral-800 space-y-1.5 text-xs tabular-nums">
              <div className="flex items-center justify-between text-neutral-400">
                <span>Account Email:</span>
                <span className="text-neutral-200 blur-sm hover:blur-none focus:blur-none transition duration-200 cursor-crosshair select-none" tabIndex={0} title="Hover or focus to reveal email">
                  {selectedUser.email}
                </span>
              </div>
              <div className="flex items-center justify-between text-neutral-400">
                <span>Username:</span>
                <span className="text-sky-400">@{selectedUser.customUsername || selectedUser.username || 'user'}</span>
              </div>
              <div className="flex items-center justify-between text-neutral-400">
                <span>Subscription:</span>
                <span className="text-amber-400">{selectedUser.currentPlan || 'Free'}</span>
              </div>
              <div className="text-[10px] text-red-400/80 pt-1 border-t border-neutral-800/80">
                * All friends, groups, and database records will be permanently wiped.
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                disabled={actionLoading}
                className="px-4 py-2.5 rounded-md text-xs font-semibold text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors border border-neutral-700/60"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={actionLoading}
                className="px-5 py-2.5 rounded-md text-xs font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors flex items-center gap-2 disabled:opacity-60"
              >
                {actionLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Removing...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    <span>Confirm Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
});

export default AdminPanelTab;
