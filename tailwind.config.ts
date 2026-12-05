import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f4f8f4",
          100: "#e4ede3",
          200: "#c6dcc4",
          300: "#9ec498",
          400: "#71a768",
          500: "#4f8a47",
          600: "#3c6f37",
          700: "#31592d",
          800: "#294a26",
          900: "#233e21",
        },
      },
    },
  },
  plugins: [],
};

export default config;
