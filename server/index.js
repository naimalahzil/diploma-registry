/**
 * Serveur de stockage OFF-CHAIN (minimum exigé par le cahier des charges).
 *
 * Stocke, pour chaque diplôme, sous la clé = empreinte SHA-256 du PDF :
 *   - le PDF lui-même               -> storage/<hash>.pdf
 *   - les métadonnées personnelles  -> storage/<hash>.json (nom, intitulé, année, mention)
 *
 * Aucune de ces données ne va sur la blockchain : seul le hash et l'URL des
 * métadonnées (metadataURI) y sont référencés.
 *
 * Le serveur recalcule lui-même le SHA-256 du PDF reçu et refuse l'upload si
 * l'empreinte ne correspond pas à celle annoncée par le client.
 */
const express = require("express");
const multer = require("multer");
const cors = require("cors");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 4000;
const STORAGE = path.join(__dirname, "storage");
fs.mkdirSync(STORAGE, { recursive: true });

const app = express();
app.use(cors());
app.use(express.json());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 Mo
  fileFilter: (_req, file, cb) => cb(null, file.mimetype === "application/pdf"),
});

const HASH_RE = /^0x[0-9a-f]{64}$/;
const sha256Hex = (buf) => "0x" + crypto.createHash("sha256").update(buf).digest("hex");
const baseUrl = (req) => `${req.protocol}://${req.get("host")}`;

app.get("/health", (_req, res) => res.json({ ok: true }));

// Upload du PDF + métadonnées (appelé par l'espace institution AVANT la transaction)
app.post("/diplomas", upload.single("pdf"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "PDF manquant ou format invalide" });

  const hash = sha256Hex(req.file.buffer);
  const claimed = (req.body.hash || "").toLowerCase();
  if (claimed && claimed !== hash) {
    return res.status(400).json({ error: "L'empreinte annoncée ne correspond pas au PDF", hash });
  }

  const { studentName, title, year, honors, studentAddress } = req.body;
  if (!studentName || !title || !year) {
    return res.status(400).json({ error: "Champs requis : studentName, title, year" });
  }

  const metadata = {
    diplomaHash: hash,
    studentName,
    title,
    year,
    honors: honors || "",
    studentAddress: studentAddress || "",
    pdf: `${baseUrl(req)}/diplomas/${hash}/pdf`,
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(STORAGE, `${hash}.pdf`), req.file.buffer);
  fs.writeFileSync(path.join(STORAGE, `${hash}.json`), JSON.stringify(metadata, null, 2));

  res.status(201).json({ hash, metadataURI: `${baseUrl(req)}/diplomas/${hash}` });
});

// Lecture des métadonnées
app.get("/diplomas/:hash", (req, res) => {
  const hash = req.params.hash.toLowerCase();
  if (!HASH_RE.test(hash)) return res.status(400).json({ error: "hash invalide" });
  const file = path.join(STORAGE, `${hash}.json`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: "introuvable (ou effacé - RGPD)" });
  res.type("json").send(fs.readFileSync(file));
});

// Téléchargement du PDF
app.get("/diplomas/:hash/pdf", (req, res) => {
  const hash = req.params.hash.toLowerCase();
  if (!HASH_RE.test(hash)) return res.status(400).json({ error: "hash invalide" });
  const file = path.join(STORAGE, `${hash}.pdf`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: "introuvable" });
  res.type("application/pdf").send(fs.readFileSync(file));
});

// Droit à l'effacement (RGPD, art. 17) : on supprime les données personnelles
// OFF-CHAIN. Le hash on-chain devient alors une valeur opaque non reliable à une personne.
// NB : en production, cette route doit être authentifiée (signature de l'institution).
app.delete("/diplomas/:hash", (req, res) => {
  const hash = req.params.hash.toLowerCase();
  if (!HASH_RE.test(hash)) return res.status(400).json({ error: "hash invalide" });
  let removed = 0;
  for (const ext of ["json", "pdf"]) {
    const f = path.join(STORAGE, `${hash}.${ext}`);
    if (fs.existsSync(f)) {
      fs.unlinkSync(f);
      removed++;
    }
  }
  res.json({ removed });
});

app.listen(PORT, () => console.log(`Serveur off-chain : http://localhost:${PORT}`));
