import { resolve } from "node:path";
import { defineConfig } from "vite";

// Bouwt de pagina's van de werkomgevingen. De integratielaag levert ze uit
// op haar eigen adres, zodat paneel en API hetzelfde adres delen:
//   /werkomgeving/     demo-tekstverwerker
//   /word/             takenvenster en aanmeldvenster van de Word-invoegtoepassing
//   /collabora/        Collabora Online met het paneel ernaast
//   /libreoffice/      het paneel naast LibreOffice op de eigen computer
//   /collabora-proef/  proef: Collabora Online met de assistent als extensie erin
//   /collabora-extensie/ proef: het paneel in die extensie (collabora-extensie/pakket)
//   /eurooffice-extensie/ proef: het paneel in de plugin voor Euro-Office (eurooffice-plugin/pakket)
//   /spikes/rtc/word/  spike W1 samen bewerken, in het takenvenster van Word
const pagina = (p: string) => resolve(__dirname, p);

export default defineConfig({
  root: __dirname,
  base: "/",
  publicDir: "statisch",
  build: {
    outDir: "dist/web",
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        werkomgeving: pagina("werkomgeving/index.html"),
        taskpane: pagina("word/taskpane.html"),
        aanmelden: pagina("word/aanmelden.html"),
        collabora: pagina("collabora/index.html"),
        libreoffice: pagina("libreoffice/index.html"),
        verkenner: pagina("verkenner/index.html"),
        verkennerKoppel: pagina("verkenner/koppel.html"),
        collaboraProef: pagina("collabora-proef/index.html"),
        collaboraExtensie: pagina("collabora-extensie/index.html"),
        euroofficeExtensie: pagina("eurooffice-extensie/index.html"),
        // Spike W1 RTC (alleen op de tak spike/rtc-w1)
        rtcSpikeWord: pagina("spikes/rtc/word/index.html"),
      },
    },
  },
  server: { proxy: { "/api": "http://localhost:3000" } },
});
