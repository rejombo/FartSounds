/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        spotify: {
          black: '#000000',
          base: '#121212',
          surface: '#181818',
          elevated: '#242424',
          highlight: '#2a2a2a',
          green: '#1ed760',
          'green-dark': '#144024',
          muted: '#b3b3b3',
          subtle: '#6a6a6a',
        },
        accent: {
          DEFAULT: '#1ed760',
          soft: 'rgba(30, 215, 96, 0.16)',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Helvetica Neue"',
          'sans-serif',
        ],
        display: [
          'Manrope',
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
