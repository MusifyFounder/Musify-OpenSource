/**
 * Musify UI Formatters & Utilities
 */

/**
 * Masks an email address for user privacy during screen sharing.
 * Strictly formats presentation by replacing the local part with exactly 10 asterisks (**********).
 * Underlying state/API must maintain the raw unmasked email.
 *
 * @example
 * maskEmail('example123@example.test') // '*********@example.test'
 * maskEmail('alex.rivera@musify.io') // '**********@musify.io'
 *
 * @param {string} email
 * @returns {string}
 */
export const maskEmail = (email) => {
  if (!email || typeof email !== 'string' || !email.includes('@')) return email;
  const [localPart, domain] = email.split('@');
  return `**********@${domain}`;
};

export default {
  maskEmail,
};
