// Génère des PDF de diplômes d'exemple pour la démo (dont une version falsifiée).
const fs = require("fs");
const path = require("path");

function pdf(lines) {
  const esc = (s) => s.replace(/[\\()]/g, (c) => "\\" + c);
  let y = 700;
  const content = lines
    .map(([size, text]) => { const t = `BT /F1 ${size} Tf 72 ${y} Td (${esc(text)}) Tj ET`; y -= size + 18; return t; })
    .join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out, "latin1")); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const diploma = (name, title, honors, serial) => pdf([
  [22, "ECOLE NATIONALE DES SCIENCES APPLIQUEES DE FES"],
  [16, "Universite Sidi Mohamed Ben Abdellah"],
  [28, "DIPLOME D'INGENIEUR D'ETAT"],
  [14, "Le Directeur certifie que"],
  [20, name],
  [14, `a obtenu le diplome de : ${title}`],
  [14, `Annee universitaire 2025-2026 - Mention : ${honors}`],
  [11, `Numero de serie : ${serial}`],
]);

const dir = path.join(__dirname, "..", "samples");
fs.mkdirSync(dir, { recursive: true });
const files = {
  "diplome_alice.pdf": diploma("Alice EL AMRANI", "Ingenieur en Intelligence Artificielle", "Bien", "ENSAF-2026-0001"),
  "diplome_alice_FALSIFIE.pdf": diploma("Alice EL AMRANI", "Ingenieur en Intelligence Artificielle", "Tres bien", "ENSAF-2026-0001"),
  "diplome_bob.pdf": diploma("Bob BENNANI", "Ingenieur en Cybersecurite", "Assez bien", "ENSAF-2026-0002"),
};
for (const [f, buf] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), buf);
console.log("PDF d'exemple générés dans samples/ :", Object.keys(files).join(", "));
