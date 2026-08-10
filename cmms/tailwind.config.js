/** @type {import('tailwindcss').Config} */
export default {
    // Enable class-based dark mode (Requirement 14.3)
    darkMode: 'class',

    content: [
        './public/index.html',
        './public/**/*.html',
        './public/js/**/*.js',
        './resources/views/**/*.blade.php',
    ],

    theme: {
        extend: {
            colors: {
                // Industrial colour palette — primary: slate/steel blues
                primary: {
                    50:  '#eff6ff',
                    100: '#dbeafe',
                    200: '#bfdbfe',
                    300: '#93c5fd',
                    400: '#60a5fa',
                    500: '#3b82f6',
                    600: '#2563eb',  // main interactive blue
                    700: '#1d4ed8',
                    800: '#1e40af',
                    900: '#1e3a8a',
                    950: '#1e3a5f',  // deep steel blue
                },
                // Warning: amber/orange
                warning: {
                    50:  '#fffbeb',
                    100: '#fef3c7',
                    200: '#fde68a',
                    300: '#fcd34d',
                    400: '#fbbf24',
                    500: '#f59e0b',  // main amber
                    600: '#d97706',
                    700: '#b45309',
                    800: '#92400e',
                    900: '#78350f',
                },
                // Danger: red
                danger: {
                    50:  '#fef2f2',
                    100: '#fee2e2',
                    200: '#fecaca',
                    300: '#fca5a5',
                    400: '#f87171',
                    500: '#ef4444',
                    600: '#dc2626',  // main danger red
                    700: '#b91c1c',
                    800: '#991b1b',
                    900: '#7f1d1d',
                },
                // Success: green
                success: {
                    50:  '#f0fdf4',
                    100: '#dcfce7',
                    200: '#bbf7d0',
                    300: '#86efac',
                    400: '#4ade80',
                    500: '#22c55e',
                    600: '#16a34a',  // main success green
                    700: '#15803d',
                    800: '#166534',
                    900: '#14532d',
                },
                // Neutral: grays for backgrounds and text
                neutral: {
                    50:  '#f8fafc',
                    100: '#f1f5f9',
                    200: '#e2e8f0',
                    300: '#cbd5e1',
                    400: '#94a3b8',
                    500: '#64748b',
                    600: '#475569',
                    700: '#334155',
                    800: '#1e293b',
                    900: '#0f172a',
                    950: '#020617',
                },
                // Surface: dark backgrounds for dark mode
                surface: {
                    DEFAULT: '#0f172a',  // deepest dark background
                    raised:  '#1e293b',  // card/panel background
                    overlay: '#334155',  // modal/dropdown background
                    border:  '#475569',  // border in dark mode
                },
            },
            fontFamily: {
                // System-ui stack — no external font dependency
                sans: [
                    'system-ui',
                    '-apple-system',
                    'BlinkMacSystemFont',
                    '"Segoe UI"',
                    'Roboto',
                    '"Helvetica Neue"',
                    'Arial',
                    '"Noto Sans"',
                    'sans-serif',
                ],
                mono: [
                    'ui-monospace',
                    'SFMono-Regular',
                    'Menlo',
                    'Monaco',
                    'Consolas',
                    '"Liberation Mono"',
                    '"Courier New"',
                    'monospace',
                ],
            },
        },
    },

    plugins: [],
};
