import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#f3eee6',
        card: '#fffdfb',
        ink: '#241912',
        muted: '#6e6056',
        line: '#e4d8cb',
        espresso: '#2a1c14',
        copper: '#8d4b32',
        moss: '#2f6b4f',
      },
      fontFamily: {
        display: ['var(--font-display)', 'Georgia', 'serif'],
        sans: ['var(--font-sans)', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 0 rgba(36, 25, 18, 0.04)',
      },
    },
  },
  plugins: [],
} satisfies Config;
