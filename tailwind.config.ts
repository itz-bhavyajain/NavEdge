import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cockpit: {
          bg: '#0B111A',
          card: '#131C2B',
          border: '#1F2D42',
          cyan: '#06B6D4',
          emerald: '#10B981',
          amber: '#F59E0B',
          coral: '#EF4444',
          text: '#E6EDF7',
          muted: '#8A9BB5',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: {
        card: '14px',
      },
      boxShadow: {
        'cyan-glow': 'inset 0 0 18px rgba(6, 182, 212, 0.14), 0 0 12px rgba(6, 182, 212, 0.12)',
        'urgent-glow': 'inset 0 0 28px rgba(239, 68, 68, 0.45)',
      },
    },
  },
  plugins: [],
} satisfies Config;
