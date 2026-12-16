/**
 * Test de bout en bout : serveur off-chain + contrat, sur le réseau Hardhat local.
 *
 * Prérequis (3 terminaux déjà lancés) :
 *   npm run node  |  npm run deploy:local  |  npm run server
 * Puis :
 *   npm run e2e
 *
 * Scénario : dépôt off-chain -> émission on-chain -> vérification (authentique,
 * falsifié, inconnu) -> contrôle d'accès -> révocation -> droit à l'effacement.
 * Le script ne modifie aucun fichier du projet ; il crée un PDF unique à chaque exécution.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ethers } = require("ethers");

const API = process.env.API_URL || "http://localhost:4000";
const RPC = process.env.RPC_URL || "http://127.0.0.1:8545";
const dep = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "frontend", "src", "contracts", "DiplomaRegistry.json"), "utf8")
);

// Clés de test Hardhat (publiques, utilisables UNIQUEMENT sur le réseau local)
const KEYS = {
  admin: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", // compte #0
  issuer: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", // compte #1
  student: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", // compte #2
};
const REASON_FRAUD = 2n; // RevocationReason.Fraud
const STATUS = { None: 0n, Valid: 1n, Revoked: 2n };

// cacheTimeout:-1 évite un bug de nonce avec le minage automatique de Hardhat
const provider = new ethers.JsonRpcProvider(RPC, undefined, { cacheTimeout: -1 });
const wallet = (k) => new ethers.Wallet(k, provider);
const [issuer, student] = [wallet(KEYS.issuer), wallet(KEYS.student)];
const registry = (runner) => new ethers.Contract(dep.address, dep.abi, runner);
const reader = registry(provider); // lecture seule : aucun wallet, comme la page publique

let failures = 0;
function check(condition, message) {
  console.log(`  ${condition ? "✔" : "✘"} ${message}`);
  if (!condition) failures++;
}
const sha256 = (buf) => "0x" + crypto.createHash("sha256").update(buf).digest("hex");

const iface = new ethers.Interface(dep.abi);

/** Renvoie le nom de l'erreur personnalisée du contrat (ex. "AlreadyRevoked"), ou null si aucun revert. */
async function revertName(promise) {
  try {
    await promise;
    return null;
  } catch (e) {
    try {
      return iface.parseError(e.data)?.name ?? "erreur inconnue";
    } catch {
      return e.shortMessage || String(e.message).slice(0, 80);
    }
  }
}

function formFor(pdfBuffer, fields) {
  const fd = new FormData();
  fd.append("pdf", new Blob([pdfBuffer], { type: "application/pdf" }), "diplome.pdf");
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}

async function main() {
  // PDF unique par exécution (sinon le hash serait déjà enregistré au 2e lancement)
  const pdf = Buffer.from(`%PDF-1.4\n% diplome de test e2e ${Date.now()}-${Math.random()}\n%%EOF\n`);
  const hash = sha256(pdf);
  const meta = { studentName: "Alice Test", title: "Ingénieur", year: "2027", honors: "Bien", studentAddress: student.address };

  console.log("1. Serveur off-chain");
  const health = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
  check(health?.ok === true, "le serveur répond (GET /health)");

  let r = await fetch(`${API}/diplomas`, { method: "POST", body: new FormData() });
  check(r.status === 400, "dépôt sans PDF refusé (400)");

  r = await fetch(`${API}/diplomas`, { method: "POST", body: formFor(pdf, { ...meta, hash: sha256(Buffer.from("autre")) }) });
  check(r.status === 400, "empreinte annoncée incohérente refusée (400)");

  r = await fetch(`${API}/diplomas`, { method: "POST", body: formFor(pdf, { title: "x", year: "2027" }) });
  check(r.status === 400, "champs obligatoires manquants refusés (400)");

  r = await fetch(`${API}/diplomas`, { method: "POST", body: formFor(pdf, { ...meta, hash }) });
  const up = await r.json();
  check(r.status === 201 && up.hash === hash, "dépôt valide accepté (201), hash recalculé par le serveur");

  const stored = await fetch(`${API}/diplomas/${hash}`).then((x) => x.json());
  check(stored.studentName === "Alice Test", "métadonnées relues (nom stocké off-chain)");
  const pdfBack = Buffer.from(await (await fetch(`${API}/diplomas/${hash}/pdf`)).arrayBuffer());
  check(sha256(pdfBack) === hash, "le PDF téléchargé a le même SHA-256 (intégrité)");

  console.log("2. Émission on-chain");
  const err = await revertName(registry(student).issueDiploma(student.address, hash, up.metadataURI));
  check(err === "AccessControlUnauthorizedAccount", `un étudiant ne peut pas émettre (${err})`);

  await (await registry(issuer).issueDiploma(student.address, hash, up.metadataURI)).wait();
  const id = await reader.diplomaIdByHash(hash);
  check(id > 0n, `diplôme ancré, identifiant = ${id}`);

  const dup = await revertName(registry(issuer).issueDiploma(student.address, hash, up.metadataURI));
  check(dup === "HashAlreadyRegistered", `doublon refusé (${dup})`);

  console.log("3. Vérification publique (lecture seule, sans wallet)");
  let v = await reader.verify(id, hash);
  check(v.valid === true && v.issuer === issuer.address && v.student === student.address, "PDF authentique : ✅ valide, émetteur et étudiant corrects");

  const forged = sha256(Buffer.concat([pdf, Buffer.from(" ")])); // un octet de plus
  v = await reader.verify(id, forged);
  check(v.valid === false && v.hashMatches === false, "PDF modifié d'un octet : ❌ invalide");

  const byHash = await reader.verifyByHash(hash);
  check(byHash.diplomaId === id && byHash.r.valid === true, "verifyByHash retrouve le diplôme à partir du seul PDF");

  const unknown = await reader.verifyByHash(sha256(Buffer.from("jamais émis")));
  check(unknown.diplomaId === 0n && unknown.r.valid === false, "hash inconnu : ❌ invalide");

  const list = await reader.getStudentDiplomas(student.address);
  check(list.includes(id), "le diplôme figure dans l'espace de l'étudiant");

  console.log("4. Révocation");
  const stranger = await revertName(registry(student).revokeDiploma(id, REASON_FRAUD));
  check(stranger === "NotDiplomaIssuer", `un tiers ne peut pas révoquer (${stranger})`);
  const noReason = await revertName(registry(issuer).revokeDiploma(id, 0));
  check(noReason === "InvalidReason", `motif « None » refusé (${noReason})`);

  await (await registry(issuer).revokeDiploma(id, REASON_FRAUD)).wait();
  v = await reader.verify(id, hash);
  check(v.valid === false && v.status === STATUS.Revoked && v.reason === REASON_FRAUD, "après révocation : ⚠️ révoqué, motif = Fraude");
  const twice = await revertName(registry(issuer).revokeDiploma(id, REASON_FRAUD));
  check(twice === "AlreadyRevoked", `double révocation refusée (${twice})`);

  console.log("5. Droit à l'effacement (RGPD)");
  r = await fetch(`${API}/diplomas/${hash}`, { method: "DELETE" });
  check(r.status === 200, "suppression des données off-chain");
  r = await fetch(`${API}/diplomas/${hash}`);
  check(r.status === 404, "les données personnelles ont disparu (404)");
  v = await reader.verify(id, hash);
  check(v.status === STATUS.Revoked, "le hash et le statut restent on-chain (immuabilité)");

  console.log(failures ? `\n${failures} échec(s)` : "\nScénario de bout en bout : OK");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error("\nErreur :", e.message);
  console.error("Vérifiez que 'npm run node', 'npm run deploy:local' et 'npm run server' sont lancés.");
  process.exit(1);
});
