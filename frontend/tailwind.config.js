/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '"Noto Sans Devanagari"', "system-ui", "sans-serif"],
        devanagari: ['"Noto Sans Devanagari"', '"Inter"', "sans-serif"],
      },
      colors: {
        risk: {
          safe: "#16A34A",
          blight: "#D97706",
          frost: "#DC2626",
        },
      },
    },
  },
  plugins: [],
};
