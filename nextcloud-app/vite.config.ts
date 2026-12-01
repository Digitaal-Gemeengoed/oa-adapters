import { defineConfig } from "vite";

// De bundels voor Nextcloud in officeassistent/js/: officeassistent-init.mjs
// (Util::addInitScript, vóór Bestanden) en officeassistent-main.mjs
// (Util::addScript), met wat ze delen in een eigen stuk.
export default defineConfig({
  build: {
    outDir: "officeassistent/js",
    emptyOutDir: true,
    sourcemap: false,
    minify: true,
    lib: { entry: { main: "src/main.ts", init: "src/init.ts" }, formats: ["es"], fileName: (_f, naam) => `officeassistent-${naam}.mjs` },
    rollupOptions: { output: { chunkFileNames: "officeassistent-[name]-[hash].mjs" } },
  },
});
