import { useEffect, useState } from "react";
import { isAddress } from "ethers";
import { DEPLOY_BLOCK, errMsg, readContract, short, writeContract } from "../lib/chain";

export default function Admin({ wallet }) {
  const { signer, roles, account } = wallet;
  const [addr, setAddr] = useState("");
  const [compAddr, setCompAddr] = useState("");
  const [since, setSince] = useState("");
  const [issuers, setIssuers] = useState([]);
  const [paused, setPaused] = useState(false);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const c = readContract();
    const role = await c.ISSUER_ROLE();
    const granted = await c.queryFilter(c.filters.RoleGranted(role), DEPLOY_BLOCK);
    const unique = [...new Set(granted.map((l) => l.args.account))];
    const active = [];
    for (const a of unique) if (await c.isIssuer(a)) active.push(a);
    setIssuers(active);
    setPaused(await c.paused());
  }
  useEffect(() => { load().catch(() => {}); }, []);

  async function send(label, fn) {
    setMsg(null); setBusy(true);
    try {
      const tx = await fn(writeContract(signer));
      await tx.wait();
      setMsg({ type: "ok", text: `${label} : OK` });
      await load();
      wallet.refreshRoles();
    } catch (e) { setMsg({ type: "error", text: errMsg(e) }); }
    finally { setBusy(false); }
  }

  if (!signer) return <div className="card">Connectez le wallet administrateur (compte démo #0).</div>;
  if (!roles.admin) return <div className="card"><div className="alert warn">{short(account)} n'est pas administrateur.</div></div>;

  const valid = isAddress(addr);
  return (
    <>
      <div className="card">
        <h2>Institutions autorisées (ISSUER_ROLE)</h2>
        <ul>{issuers.map((a) => <li key={a}><code>{a}</code></li>)}{issuers.length === 0 && <li className="muted">Aucune</li>}</ul>
        <div className="inline">
          <input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="0x… adresse de l'institution" />
          <button className="primary" disabled={!valid || busy} onClick={() => send("Ajout émetteur", (c) => c.addIssuer(addr))}>Ajouter</button>
          <button className="danger" disabled={!valid || busy} onClick={() => send("Retrait émetteur", (c) => c.removeIssuer(addr))}>Retirer</button>
        </div>
      </div>

      <div className="card">
        <h2>Clé d'institution compromise</h2>
        <p className="muted">
          Retire le rôle et invalide tous les diplômes émis par cette clé <b>à partir de</b> la date indiquée.
          Les diplômes antérieurs restent valides. Ajoutez ensuite la nouvelle clé de l'institution (rotation).
        </p>
        <div className="inline">
          <input value={compAddr} onChange={(e) => setCompAddr(e.target.value)} placeholder="0x… clé compromise" />
          <input type="datetime-local" value={since} onChange={(e) => setSince(e.target.value)} />
          <button className="danger" disabled={!isAddress(compAddr) || !since || busy}
            onClick={() => {
              if (!confirm("Déclarer cette clé compromise ? Opération irréversible.")) return;
              send("Déclaration de compromission", (c) => c.reportCompromisedIssuer(compAddr, Math.floor(new Date(since).getTime() / 1000)));
            }}>Déclarer compromise</button>
        </div>
      </div>

      <div className="card">
        <h2>Arrêt d'urgence</h2>
        <p>État : {paused ? <span className="status s2">En pause</span> : <span className="status s1">Actif</span>}
          <span className="muted"> — la vérification publique reste toujours disponible.</span></p>
        {paused
          ? <button disabled={busy} onClick={() => send("Reprise", (c) => c.unpause())}>Reprendre</button>
          : <button className="danger" disabled={busy} onClick={() => send("Pause", (c) => c.pause())}>Mettre en pause</button>}
      </div>
      {msg && <div className={`alert ${msg.type}`}>{msg.text}</div>}
    </>
  );
}
