import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "rgb(var(--brand-primary-rgb) / <alpha-value>)",
          hover: "var(--brand-primary-hover)",
          deep: "var(--brand-primary-deep)",
          soft: "var(--brand-surface-soft)",
          "soft-hover": "var(--brand-surface-soft-hover)",
          border: "var(--brand-border-soft)",
          accent: "rgb(var(--brand-accent-rgb) / <alpha-value>)",
          "accent-hover": "var(--brand-accent-hover)",
          "accent-text": "var(--brand-accent-text)",
          "accent-bg": "var(--brand-accent-bg)",
          "accent-on-fill": "var(--brand-accent-on-fill)",
          "accent-soft": "var(--brand-accent-soft)",
        },
        border: "hsl(214.3 31.8% 91.4%)",
        input: "hsl(214.3 31.8% 91.4%)",
        ring: "#1B56C6",
        background: "#F4F7FC",
        foreground: "#0F172A",
        primary: {
          DEFAULT: "#1B56C6",
          foreground: "#FFFFFF",
        },
        secondary: {
          DEFAULT: "#EAF1FF",
          foreground: "#1B56C6",
        },
        muted: {
          DEFAULT: "#EAF1FF",
          foreground: "#475569",
        },
        destructive: {
          DEFAULT: "hsl(0 84.2% 60.2%)",
          foreground: "#FFFFFF",
        },
      },
      borderRadius: {
        lg: "0.75rem",
        md: "0.5rem",
        sm: "0.375rem",
      },
    },
  },
  plugins: [],
};

export default config;
