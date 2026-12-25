export const titleKey = value => String(value || '').normalize('NFKD').toLowerCase()
  .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
