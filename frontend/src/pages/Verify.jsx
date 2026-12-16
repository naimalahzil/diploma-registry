import { useEffect, useState } from "react";
import {
  REASONS, errMsg, fetchMetadata, fmtDate, metadataURIOf, readContract, sha256File, short,
} from "../lib/chain";

/**
 * Page PUBLIQUE de vérification : lecture seule via un nœud RPC,
 * aucun compte ni wallet requis, aucun frais (appel `view`).
 */
export default function Verify({ params }) {
  const [id, setId] = useState(params.id || "");
  const [hash, setHash] = useState(params.hash || "");
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run(theId, theHash) {
    setErr(""); setResult(null); setBusy(true);
    try {
      const c = readContract();
      let diplomaId, r;
      if (theId) {
        diplomaId = BigInt(theId);
        r = await c.verify(diplomaId, theHash);
      } else {
        [diplomaId, r] = await c.verifyByHash(theHash);
      }
      let meta = null;
      if (r.status !== 0n) meta = await fetchMetadata(await metadataURIOf(c, diplomaId));
      setResult({ diplomaId, r, meta });
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  // Arrivée via QR code : #/verify?id=..&hash=..
  useEffect(() => {
    if (params.hash) { setId(params.id || ""); setHash(params.hash); run(params.id, params.hash); }
  }, [params.id, params.hash]); // eslint-disable-line

  async function onFile(e) {
    const f = e.target.files[0];
    if (!f) return;
    setFileName(f.name);
    const h = await sha256File(f);
    setHash(h);
    run(id, h);
  }

  function onDrop(e) {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f) onFile({ target: { files: [f] } });
  }

  let verdict = null;
  if (result) {
    const { r } = result;
    if (r.valid) verdict = { cls: "ok", icon: "✅", title: "Diplôme VALIDE", sub: "Le document est authentique et n'a pas été révoqué." };
    else if (r.status === 2n && r.hashMatches) verdict = { cls: "warn", icon: "⚠️", title: "Diplôme RÉVOQUÉ", sub: `Motif : ${REASONS[r.reason]} — le ${fmtDate(r.revokedAt)}` };
    else if (r.issuerCompromised && r.hashMatches) verdict = { cls: "warn", icon: "⚠️", title: "Émetteur compromis", sub: "Ce diplôme a été émis après la compromission déclarée de la clé de l'institution." };
    else if (r.status === 1n && !r.hashMatches) verdict = { cls: "error", icon: "❌", title: "INVALIDE — document modifié", sub: "L'empreinte du PDF ne correspond pas à celle enregistrée pour ce diplôme." };
    else verdict = { cls: "error", icon: "❌", title: "INVALIDE", sub: "Aucun diplôme correspondant n'est enregistré sur la blockchain." };
  }

  return (
    <>
      <div className="card">
        <h2>Vérifier un diplôme</h2>
        <p className="muted">
          Déposez le PDF reçu : son empreinte SHA-256 est calculée localement (le fichier ne quitte pas votre
          navigateur) puis comparée au registre. Aucun compte ni wallet nécessaire.
        </p>
        <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          <input type="file" accept="application/pdf" onChange={onFile} hidden />
          <span>📄 {fileName || "Glissez le PDF ici ou cliquez pour choisir"}</span>
        </label>
        <details>
          <summary>Vérification avancée (identifiant + empreinte, ex. depuis un QR code)</summary>
          <div className="inline">
            <input style={{ maxWidth: 120 }} value={id} onChange={(e) => setId(e.target.value)} placeholder="ID (option.)" />
            <input value={hash} onChange={(e) => setHash(e.target.value)} placeholder="0x… empreinte SHA-256" />
            <button className="primary" disabled={!hash || busy} onClick={() => run(id, hash)}>Vérifier</button>
          </div>
        </details>
        {busy && <p className="muted">Interrogation de la blockchain…</p>}
        {err && <div className="alert error">{err}</div>}
      </div>

      {verdict && (
        <div className={`card verdict ${verdict.cls}`}>
          <div className="big">{verdict.icon}</div>
          <div>
            <h2>{verdict.title}</h2>
            <p>{verdict.sub}</p>
            {result.r.status !== 0n && (
              <table className="kv">
                <tbody>
                  <tr><th>Identifiant</th><td>#{result.diplomaId.toString()}</td></tr>
                  {result.meta && <>
                    <tr><th>Diplômé</th><td>{result.meta.studentName}</td></tr>
                    <tr><th>Diplôme</th><td>{result.meta.title} ({result.meta.year}){result.meta.honors && ` — ${result.meta.honors}`}</td></tr>
                  </>}
                  <tr><th>Émetteur</th><td><code>{result.r.issuer}</code></td></tr>
                  <tr><th>Date d'émission</th><td>{fmtDate(result.r.issuedAt)}</td></tr>
                  <tr><th>Titulaire (wallet)</th><td><code>{short(result.r.student)}</code></td></tr>
                  <tr><th>Empreinte vérifiée</th><td><code>{hash}</code></td></tr>
                </tbody>
              </table>
            )}
            {!fileName && result.r.valid && (
              <p className="muted small">
                Vérification par lien/QR : pour prouver que <i>le PDF que vous avez reçu</i> est bien celui-ci,
                déposez-le ci-dessus{result.meta?.pdf && <> ou comparez-le à <a href={result.meta.pdf} target="_blank" rel="noreferrer">l'original</a></>}.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
