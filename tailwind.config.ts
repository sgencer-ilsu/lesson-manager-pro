import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        bg: "#f6f7fb",
        panel: "#ffffff",
        panel2: "#f8fafc",
        line: "#e6e9ef",
        accent: "#4f46e5",
        muted: "#64748b",
        ink: "#0f172a",
      },
    },
  },
  plugins: [],
};
export default config;
