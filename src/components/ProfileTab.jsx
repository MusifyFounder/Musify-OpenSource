import React, { memo } from 'react';
import ProfileDashboard from './ProfileDashboard';

export const ProfileTab = memo(function ProfileTab({ onOpenLoginModal }) {
  return <ProfileDashboard onOpenLoginModal={onOpenLoginModal} />;
});

export { ProfileDashboard };
export default ProfileTab;
