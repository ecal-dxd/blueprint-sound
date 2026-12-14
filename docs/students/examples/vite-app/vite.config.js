// Vite's settings: https://vite.dev/config/
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // Phones on the same Wi-Fi can open the page: npm run dev prints a
    // "Network" address for them.
    host: true,
    proxy: {
      // A phone gets SimData's live data through this laptop, the same way
      // as with npx blueprint-sound serve. connect() finds it by itself.
      '/simdata': { target: 'ws://127.0.0.1:8081', ws: true, rewrite: () => '/' },
    },
  },
});
