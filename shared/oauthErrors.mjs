export function oauthErrorMessage(value, fallback = 'Sign-in failed.') {
  const code = typeof value?.error === 'string' ? value.error : '';
  const description = typeof value?.error_description === 'string' ? value.error_description : '';
  return [code, description].filter(Boolean).join(': ') || fallback;
}
