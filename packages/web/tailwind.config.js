/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Status colours are used in badges, borders and chart marks, so they
        // live here rather than being spelled out at each call site.
        pass: '#15803d',
        fail: '#b91c1c',
        warn: '#b45309',
        info: '#1d4ed8',
      },
    },
  },
  plugins: [],
};
