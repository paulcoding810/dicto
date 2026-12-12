const token = (name) => `rgb(var(--${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{js,ts,jsx,tsx}', './options.html'],
  darkMode: 'media',
  theme: {
    extend: {
      colors: Object.fromEntries(
        [
          'bg',
          'surface',
          'surface-2',
          'ink',
          'muted',
          'line',
          'accent',
          'accent-soft',
          'again',
          'hard',
          'good',
          'easy',
        ].map((name) => [name, token(name)]),
      ),
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        pop: '0 12px 32px -8px rgb(15 23 42 / 0.25), 0 2px 6px rgb(15 23 42 / 0.08)',
      },
    },
  },
  plugins: [],
}
