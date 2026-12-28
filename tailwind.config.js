/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: {
          950: '#090b10',
          900: '#0f131c',
          800: '#161c29',
          700: '#1f2738',
        },
      },
    },
  },
  plugins: [],
};
