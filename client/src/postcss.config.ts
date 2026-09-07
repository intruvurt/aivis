// Tailwind CSS v4 moved the PostCSS plugin to @tailwindcss/postcss.
// v3 still uses the legacy tailwindcss package. Support both.
let tailwindPlugin: unknown;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  tailwindPlugin = require('@tailwindcss/postcss');
} catch {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  tailwindPlugin = require('tailwindcss');
}

const plugins = [
  tailwindPlugin as { handler?: unknown },
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('autoprefixer'),
];

export default {
  plugins,
};
