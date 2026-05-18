/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './pages/**/*.{js,jsx}',
    './components/**/*.{js,jsx}',
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          green: '#2d9e4e',
          blue: '#2E87AC',
        },
      },
    },
  },
  plugins: [],
}
