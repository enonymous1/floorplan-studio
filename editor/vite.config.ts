import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base: the built editor works under a GitHub Pages
// project subpath (/floorplan-studio/) and at a domain root,
// and Load sample fetches sample-plan.json relative to the page.
// Vite content-hashes every JS/CSS asset, so returning browsers
// never run a stale module graph.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
