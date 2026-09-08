const plugins = [
  // This project uses Tailwind v3 directives and tailwind.config.ts.
  // Do not load the v4 PostCSS adapter: it ignores the v3 config/content contract.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('tailwindcss'),
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('autoprefixer'),
];

export default {
  plugins,
};
