import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        arena: {
          bg: '#0c0d10',
          surface: '#13151a',
          elevated: '#1a1d24',
          border: '#262a34',
          accent: '#6366f1',
          accentHover: '#818cf8',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'IBM Plex Sans Arabic',
          'Noto Sans Arabic',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
        mono: ['JetBrains Mono', 'Fira Code', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
