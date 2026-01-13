/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0B0D10",
        chalk: "#F5F2EC",
        ember: "#FF6A3D",
        ocean: "#1E6B88",
        sky: "#9FD3C7",
        emberlite: "#FFD2C2"
      },
      boxShadow: {
        soft: "0 10px 30px rgba(11, 13, 16, 0.12)",
        glow: "0 0 0 1px rgba(11, 13, 16, 0.04), 0 10px 40px rgba(30, 107, 136, 0.18)"
      }
    }
  },
  plugins: []
}
