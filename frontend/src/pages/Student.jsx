import { useEffect, useState } from "react";
import { isAddress } from "ethers";
import { QRCodeSVG } from "qrcode.react";
import {
  REASONS, STATUS, errMsg, fetchMetadata, fmtDate, metadataURIOf, readContract, short, verifyLink,
} from "../lib/chain";

export default function Student({ wallet }) {
  const [addr, setAddr] = useState(wallet.account || "");
  const [items, setItems] = useState(null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(null);

  useEffect(() => { if (wallet.account) setAddr(wallet.account); }, [wallet.account]);

  async function load(e, target = addr) {
    e?.preventDefault();
    setErr(""); setItems(null);
    if (!isAddress(target)) return setErr("Adresse invalide.");
    try {
      const c = readContract();
      const ids = await c.getStudentDiplomas(target);
      const rows = await Promise.all(ids.map(async (id) => {
        const d = await c.getDiploma(id);
        const uri = await metadataURIOf(c, id);
        const meta = await fetchMetadata(uri);
        const v = await c.verify(id, d.diplomaHash);
        return { id, d, meta, valid: v.valid, compromised: v.issuerCompromised };
      }));
      setItems(rows.reverse());
    } catch (e2) { setErr(errMsg(e2)); }
  }

  useEffect(() => { if (wallet.account) load(null, wallet.account); }, [wallet.account]); // eslint-disable-line

  async function copy(link, id) {
    await navigator.clipboard.writeText(link);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <>
      <div className="card">
        <h2>Mes diplômes</h2>
        <p className="muted">Connectez votre wallet, ou saisissez l'adresse de l'étudiant.</p>
        <form onSubmit={load} className="inline">
          <input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="0x… adresse étudiant" />
          <button className="primary">Afficher</button>
        </form>
        {err && <div className="alert error">{err}</div>}
      </div>

      {items && items.length === 0 && <div className="card muted">Aucun diplôme pour {short(addr)}.</div>}
      {items?.map(({ id, d, meta, valid, compromised }) => {
        const link = verifyLink(id, d.diplomaHash);
        return (
          <div className="card diploma" key={id}>
            <div className="diploma-body">
              <h3>{meta?.title || `Diplôme #${id}`}</h3>
              {meta ? (
                <p>{meta.studentName} — {meta.year}{meta.honors && ` — Mention ${meta.honors}`}</p>
              ) : <p className="muted">Métadonnées off-chain indisponibles (effacées ou serveur arrêté).</p>}
              <p>
                <span className={`status s${valid ? 1 : 2}`}>{valid ? "Valide" : compromised ? "Émetteur compromis" : STATUS[d.status]}</span>
                {d.status === 2n && <small> — {REASONS[d.reason]} le {fmtDate(d.revokedAt)}</small>}
              </p>
              <p className="muted small">
                ID #{id.toString()} · Émis le {fmtDate(d.issuedAt)} par <code>{short(d.issuer)}</code><br />
                SHA-256 : <code>{d.diplomaHash}</code>
              </p>
              <div className="inline">
                <button onClick={() => copy(link, id)}>{copied === id ? "Copié ✔" : "Copier le lien de vérification"}</button>
                {meta?.pdf && <a className="btn" href={meta.pdf} target="_blank" rel="noreferrer">Télécharger le PDF</a>}
              </div>
            </div>
            <div className="qr">
              <QRCodeSVG value={link} size={150} includeMargin />
              <small>Scanner pour vérifier</small>
            </div>
          </div>
        );
      })}
    </>
  );
}
