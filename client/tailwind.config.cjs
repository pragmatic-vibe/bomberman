/** @type {import('tailwindcss').Config} */
module.exports = {
  content: {
    relative: true,
    files: ['./index.html', './src/**/*.{ts,tsx}'],
  },
  theme: {
    extend: {
      fontFamily: {
        display: ['"Arial Black"', '"Avenir Next Heavy"', 'Impact', 'Haettenschweiler', 'sans-serif'],
        body: ['"Avenir Next"', '"Segoe UI"', 'Helvetica', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 40px rgba(255, 138, 61, 0.25)',
        panel: '0 24px 60px -18px rgba(0, 0, 0, 0.65)',
      },
      keyframes: {
        floaty: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-8px)' },
        },
        'pulse-ring': {
          '0%': { boxShadow: '0 0 0 0 rgba(255, 122, 61, 0.55)' },
          '100%': { boxShadow: '0 0 0 14px rgba(255, 122, 61, 0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '200% 50%' },
          '100%': { backgroundPosition: '-200% 50%' },
        },
        'slide-up': {
          '0%': { opacity: '0', transform: 'translateY(14px) scale(.98)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
      },
      animation: {
        floaty: 'floaty 3.4s ease-in-out infinite',
        'pulse-ring': 'pulse-ring 1.6s ease-out infinite',
        shimmer: 'shimmer 2.8s linear infinite',
        'slide-up': 'slide-up .35s ease-out both',
        'fade-in': 'fade-in .25s ease-out both',
      },
    },
  },
  plugins: [],
};
