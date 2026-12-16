import { useEffect, useState } from "react";
import { isAddress } from "ethers";
import {
  REASONS, STATUS, STORAGE_URL, DEPLOY_BLOCK, errMsg, fmtDate, readContract, sha256File, short, writeContract,
} from "../lib/chain";

const empty = { student: "", studentName: "", title: "", year: new Date().getFullYear().toString(), honors: "" };

export default function Institution({ wallet }) {
  const { signer, account, roles } = wallet;
  const [form, setForm] = useState(empty);
  const [file, setFile] = useState(null);
  const [hash, setHash] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [issued, setIssued] = useState([]);
  const [reasons, setReasons] = useState({});

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function onFile(e) {
    const f = e.target.files[0];
    setFile(f || null);
    setHash(f ? await sha256File(f) : "");
  }

  async function loadIssued() {
    if (!account) return;
    const c = readContract();
    const logs = await c.queryFilter(c.filters.DiplomaIssued(null, null, account), DEPLOY_BLOCK);
    const rows = await Promise.all(
      logs.map(async (l) => {
        const d = await c.getDiploma(l.args.diplomaId);
        return { id: l.args.diplomaId, student: l.args.student, hash: l.args.diplomaHash, uri: l.args.metadataURI, d };
      })
    );
    setIssued(rows.reverse());
  }

  useEffect(() => { loadIssued().catch(() => {}); }, [account]); // eslint-disable-line

  async function issue(e) {
    e.preventDefault();
    setMsg(null);
    if (!isAddress(form.student)) return setMsg({ type: "error", text: "Adresse étudiant invalide." });
    if (!file) return setMsg({ type: "error", text: "Sélectionnez le PDF du diplôme." });
    setBusy(true);
    try {
      // 1) Le PDF est-il déjà enregistré ?
      const c = readContract();
      const existing = await c.diplomaIdByHash(hash);
      if (existing !== 0n) throw new Error(`Ce PDF est déjà enregistré (diplôme #${existing}).`);

      // 2) Stockage OFF-CHAIN du PDF + métadonnées personnelles
      const fd = new FormData();
      fd.append("pdf", file);
      fd.append("hash", hash);
      fd.append("studentAddress", form.student);
      fd.append("studentName", form.studentName);
      fd.append("title", form.title);
      fd.append("year", form.year);
      fd.append("honors", form.honors);
      const res = await fetch(`${STORAGE_URL}/diplomas`, { method: "POST", body: fd });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Erreur du serveur de stockage");

      // 3) Ancrage ON-CHAIN du hash (transaction signée par l'institution)
      setMsg({ type: "info", text: "Signature de la transaction…" });
      const tx = await writeContract(signer).issueDiploma(form.student, hash, body.metadataURI);
      setMsg({ type: "info", text: `Transaction envoyée : ${tx.hash}. Attente de confirmation…` });
      const receipt = await tx.wait();
      const ev = receipt.logs.map((l) => { try { return c.interface.parseLog(l); } catch { return null; } })
        .find((l) => l?.name === "DiplomaIssued");
      setMsg({
        type: "ok",
        text: `✅ Diplôme #${ev?.args.diplomaId} émis (bloc ${receipt.blockNumber}, gas ${receipt.gasUsed}).`,
      });
      setForm(empty); setFile(null); setHash(""); e.target.reset();
      loadIssued();
    } catch (err) {
      setMsg({ type: "error", text: errMsg(err) });
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id) {
    const reason = Number(reasons[id] || 0);
    if (!reason) return setMsg({ type: "error", text: "Choisissez un motif de révocation." });
    if (!confirm(`Révoquer définitivement le diplôme #${id} (${REASONS[reason]}) ?`)) return;
    setBusy(true);
    try {
      const tx = await writeContract(signer).revokeDiploma(id, reason);
      await tx.wait();
      setMsg({ type: "ok", text: `Diplôme #${id} révoqué (${REASONS[reason]}).` });
      loadIssued();
    } catch (err) {
      setMsg({ type: "error", text: errMsg(err) });
    } finally {
      setBusy(false);
    }
  }

  if (!signer) return <div className="card">Connectez le wallet de l'institution (MetaMask ou compte démo #1).</div>;
  if (!roles.issuer)
    return (
      <div className="card">
        <div className="alert warn">Le compte {short(account)} n'est pas une institution autorisée (ISSUER_ROLE).</div>
      </div>
    );

  return (
    <>
      <div className="card">
        <h2>Émettre un diplôme</h2>
        <p className="muted">
          Le PDF est haché <b>dans votre navigateur</b> (SHA-256). Le PDF et les informations personnelles sont
          stockés hors chaîne ; seule l'empreinte est ancrée sur la blockchain.
        </p>
        <form onSubmit={issue} className="grid">
          <label>Adresse (wallet) de l'étudiant<input value={form.student} onChange={set("student")} placeholder="0x…" required /></label>
          <label>Nom complet du diplômé<input value={form.studentName} onChange={set("studentName")} required /></label>
          <label>Intitulé du diplôme<input value={form.title} onChange={set("title")} placeholder="Ingénieur d'État en …" required /></label>
          <label>Année<input value={form.year} onChange={set("year")} required /></label>
          <label>Mention<select value={form.honors} onChange={set("honors")}>
            <option value="">—</option><option>Passable</option><option>Assez bien</option><option>Bien</option><option>Très bien</option>
          </select></label>
          <label>PDF du diplôme<input type="file" accept="application/pdf" onChange={onFile} required /></label>
          {hash && <div className="full hash">SHA-256 : <code>{hash}</code></div>}
          <button className="full primary" disabled={busy}>{busy ? "En cours…" : "Émettre sur la blockchain"}</button>
        </form>
        {msg && <div className={`alert ${msg.type}`}>{msg.text}</div>}
      </div>

      <div className="card">
        <h2>Diplômes émis par cette institution</h2>
        {issued.length === 0 ? <p className="muted">Aucun diplôme émis.</p> : (
          <table>
            <thead><tr><th>#</th><th>Étudiant</th><th>Empreinte</th><th>Émis le</th><th>Statut</th><th>Révocation</th></tr></thead>
            <tbody>
              {issued.map((r) => (
                <tr key={r.id}>
                  <td>{r.id.toString()}</td>
                  <td><code>{short(r.student)}</code></td>
                  <td><code title={r.hash}>{short(r.hash)}</code></td>
                  <td>{fmtDate(r.d.issuedAt)}</td>
                  <td><span className={`status s${r.d.status}`}>{STATUS[r.d.status]}</span>
                    {r.d.status === 2n && <small> ({REASONS[r.d.reason]})</small>}</td>
                  <td>
                    {r.d.status === 1n && (
                      <span className="inline">
                        <select onChange={(e) => setReasons({ ...reasons, [r.id]: e.target.value })} defaultValue="">
                          <option value="">Motif…</option>
                          {REASONS.slice(1).map((t, i) => <option key={i} value={i + 1}>{t}</option>)}
                        </select>
                        <button className="danger" disabled={busy} onClick={() => revoke(r.id)}>Révoquer</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
