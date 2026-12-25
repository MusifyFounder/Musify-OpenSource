// Node processes only. Browsers consume the verified profile returned by /me.
export const SUPER_ADMIN_EMAIL = process.env.MUSIFY_ADMIN_EMAIL?.trim().toLowerCase() || '';

export function isSuperAdminEmail(email) {
  return Boolean(SUPER_ADMIN_EMAIL) && typeof email === 'string' &&
    email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}
