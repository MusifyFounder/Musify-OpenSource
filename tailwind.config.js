/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        neutral: { 950: '#09090b', 900: '#121216', 800: '#222228', 700: '#34343b', 600: '#52525b', 500: '#71717a', 400: '#a1a1aa' },
        theme: {
          accent: 'rgb(var(--theme-accent-rgb) / <alpha-value>)',
          'accent-hover': 'var(--theme-accent-hover)',
          bg: 'var(--bg-app)',
          panel: 'var(--bg-panel)',
        },
      },
      fontFamily: {
        sans: ['"Segoe UI Variable Text"', 'Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
      },
      transitionDuration: { DEFAULT: '200ms' },
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(0, 0, 0.2, 1)' },
      animation: {
        'fade-in': 'fade-in 160ms ease-out both',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
      },
    },
  },
  plugins: [],
};
