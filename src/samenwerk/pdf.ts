/**
 * De tekst van een pdf met pdf.js, pas geladen als er een pdf is (pdf.js is
 * groot). Tot 50 pagina's, zoals de verkenner (pdftotext -l 50); een lege
 * regel tussen alinea's, zodat de html-weergave alinea's krijgt.
 */
export async function pdfTekst(data: Uint8Array): Promise<string> {
  const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // Een kopie: pdf.js neemt de buffer over, en die hoort bij de werkkopie.
  const taak = pdfjs.getDocument({ data: data.slice() });
  const doc = await taak.promise;
  try {
    const uit: string[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, 50); n++) {
      const p = await doc.getPage(n);
      const inhoud = await p.getTextContent();
      let regel = "";
      let vorigeY: number | null = null;
      const regels: string[] = [];
      for (const item of inhoud.items) {
        if (!("str" in item)) continue;
        const y = item.transform[5] as number;
        if (vorigeY !== null && Math.abs(y - vorigeY) > (item.height || 10) * 1.6) {
          regels.push(regel, "");
          regel = "";
        } else if (vorigeY !== null && Math.abs(y - vorigeY) > 1) {
          regels.push(regel);
          regel = "";
        }
        regel += item.str;
        if (item.hasEOL) {
          regels.push(regel);
          regel = "";
        }
        vorigeY = y;
      }
      regels.push(regel);
      uit.push(regels.join("\n").replace(/\n{3,}/g, "\n\n"));
    }
    return uit.join("\n\n");
  } finally {
    void taak.destroy();
  }
}
