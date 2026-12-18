/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Poppins"', '"Noto Sans Devanagari"', "system-ui", "sans-serif"],
        sans: ['"Inter"', '"Noto Sans Devanagari"', "system-ui", "sans-serif"],
        devanagari: ['"Noto Sans Devanagari"', '"Poppins"', '"Inter"', "sans-serif"],
      },
      colors: {
        brand: {
          primary: "#0F5E2E",
          secondary: "#2E8B57",
          bg: "#DFF2DB",
          accent: "#FEC84B",
          risk: "#E8503E",
          surface: "#FFF7EB",
          ink: "#0F2E1A",
        },
        risk: {
          safe: "#2E8B57",
          blight: "#FEC84B",
          frost: "#E8503E",
        },
      },
    },
  },
  plugins: [],
};
