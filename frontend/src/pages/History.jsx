import { useEffect, useState } from "react";
import { DEPLOY_BLOCK, REASONS, errMsg, fmtDate, readContract, short } from "../lib/chain";

/** F9 : historique reconstitué à partir des événements du contrat. */
export default function History() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("");

  async function load() {
    setErr("");
    try {
      const c = readContract();
      const [issued, revoked, compromised] = await Promise.all([
        c.queryFilter(c.filters.DiplomaIssued(), DEPLOY_BLOCK),
        c.queryFilter(c.filters.DiplomaRevoked(), DEPLOY_BLOCK),
        c.queryFilter(c.filters.IssuerCompromised(), DEPLOY_BLOCK),
      ]);
      const all = [
        ...issued.map((l) => ({ type: "Émission", id: l.args.diplomaId, who: l.args.issuer, ts: l.args.issuedAt,
          detail: `→ ${short(l.args.student)} · ${short(l.args.diplomaHash)}`, l })),
        ...revoked.map((l) => ({ type: "Révocation", id: l.args.diplomaId, who: l.args.revokedBy, ts: l.args.revokedAt,
          detail: REASONS[l.args.reason], l })),
        ...compromised.map((l) => ({ type: "Clé compromise", id: null, who: l.args.issuer, ts: l.args.since,
          detail: `depuis le ${fmtDate(l.args.since)}`, l })),
      ].sort((a, b) => b.l.blockNumber - a.l.blockNumber || b.l.index - a.l.index);
      setRows(all);
    } catch (e) { setErr(errMsg(e)); }
  }

  useEffect(() => { load(); }, []);

  const shown = rows?.filter((r) => !filter || r.type === filter) || [];

  return (
    <div className="card">
      <div className="row-between">
        <h2>Historique des opérations (événements on-chain)</h2>
        <div className="inline">
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">Tous</option><option>Émission</option><option>Révocation</option><option>Clé compromise</option>
          </select>
          <button onClick={load}>Actualiser</button>
        </div>
      </div>
      {err && <div className="alert error">{err}</div>}
      {rows && shown.length === 0 && <p className="muted">Aucun événement.</p>}
      {shown.length > 0 && (
        <table>
          <thead><tr><th>Bloc</th><th>Type</th><th>Diplôme</th><th>Par</th><th>Date</th><th>Détail</th><th>Tx</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.l.transactionHash + r.l.index}>
                <td>{r.l.blockNumber}</td>
                <td><span className={`tag t-${r.type[0]}`}>{r.type}</span></td>
                <td>{r.id != null ? <a href={`#/verify?id=${r.id}&hash=${r.l.args.diplomaHash || ""}`}>#{r.id.toString()}</a> : "—"}</td>
                <td><code>{short(r.who)}</code></td>
                <td>{fmtDate(r.ts)}</td>
                <td>{r.detail}</td>
                <td><code title={r.l.transactionHash}>{short(r.l.transactionHash)}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
