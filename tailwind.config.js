/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        base: {
          950: "#050510",
          900: "#0d0d1a",
          850: "#111125",
          800: "#1a1a2e",
          750: "#1e1e35",
          700: "#24243e",
          600: "#2a2a4a",
          500: "#3a3a5c",
          400: "#585880",
          300: "#8888aa",
          200: "#a8a8c0",
          100: "#cdd6f4",
          50: "#e8e8f0",
        },
        accent: {
          blue: "#89b4fa",
          cyan: "#00e5ff",
          magenta: "#e040fb",
          amber: "#ffab00",
          lime: "#76ff03",
          rose: "#ff5252",
          purple: "#b388ff",
          teal: "#64ffda",
        },
        neuron: {
          glow: "rgba(0, 229, 255, 0.3)",
          fire: "rgba(255, 171, 0, 0.6)",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "Fira Code", "monospace"],
      },
      animation: {
        "pulse-slow": "pulse 3s ease-in-out infinite",
        "glow": "glow 2s ease-in-out infinite alternate",
      },
      keyframes: {
        glow: {
          "0%": { boxShadow: "0 0 5px rgba(0, 229, 255, 0.2)" },
          "100%": { boxShadow: "0 0 20px rgba(0, 229, 255, 0.4)" },
        },
      },
    },
  },
  plugins: [],
};
