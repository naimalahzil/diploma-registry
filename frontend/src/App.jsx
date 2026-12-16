import { useEffect, useState } from "react";
import {
  CONTRACT_ADDRESS, IS_LOCAL, connectMetaMask, listLocalAccounts, localSigner, readContract, short,
} from "./lib/chain";
import Institution from "./pages/Institution";
import Student from "./pages/Student";
import Verify from "./pages/Verify";
import History from "./pages/History";
import Admin from "./pages/Admin";

const PAGES = [
  { key: "verify", label: "🔍 Vérifier", needsWallet: false },
  { key: "institution", label: "🏛️ Institution", needsWallet: true },
  { key: "student", label: "🎓 Étudiant", needsWallet: false },
  { key: "history", label: "📜 Historique", needsWallet: false },
  { key: "admin", label: "⚙️ Admin", needsWallet: true },
];

function parseHash() {
  const [path, query = ""] = window.location.hash.replace(/^#\/?/, "").split("?");
  return { page: path || "verify", params: Object.fromEntries(new URLSearchParams(query)) };
}

export default function App() {
  const [route, setRoute] = useState(parseHash());
  const [signer, setSigner] = useState(null);
  const [account, setAccount] = useState("");
  const [roles, setRoles] = useState({ admin: false, issuer: false });
  const [localAccounts, setLocalAccounts] = useState([]);
  const [walletErr, setWalletErr] = useState("");

  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener("hashchange", on);
    listLocalAccounts().then(setLocalAccounts);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  useEffect(() => {
    if (!window.ethereum) return;
    const onChange = () => { setSigner(null); setAccount(""); };
    window.ethereum.on?.("accountsChanged", onChange);
    window.ethereum.on?.("chainChanged", onChange);
    return () => {
      window.ethereum.removeListener?.("accountsChanged", onChange);
      window.ethereum.removeListener?.("chainChanged", onChange);
    };
  }, []);

  async function refreshRoles(addr) {
    if (!addr || !CONTRACT_ADDRESS) return setRoles({ admin: false, issuer: false });
    const c = readContract();
    const [admin, issuer] = await Promise.all([
      c.hasRole(await c.DEFAULT_ADMIN_ROLE(), addr),
      c.isIssuer(addr),
    ]);
    setRoles({ admin, issuer });
  }

  async function applySigner(s) {
    const addr = await s.getAddress();
    setSigner(s);
    setAccount(addr);
    setWalletErr("");
    await refreshRoles(addr);
  }

  async function onMetaMask() {
    try { await applySigner(await connectMetaMask()); } catch (e) { setWalletErr(e.message); }
  }

  async function onLocal(e) {
    const i = e.target.value;
    if (i === "") { setSigner(null); setAccount(""); return; }
    try { await applySigner(await localSigner(Number(i))); } catch (err) { setWalletErr(err.message); }
  }

  const wallet = { signer, account, roles, refreshRoles: () => refreshRoles(account) };
  const page = PAGES.find((p) => p.key === route.page) ? route.page : "verify";

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo">⛓️🎓</span>
          <div>
            <h1>DiplomaChain</h1>
            <small>Émission & vérification de diplômes sur blockchain</small>
          </div>
        </div>
        <div className="wallet">
          {account ? (
            <span className="account">
              {short(account)}
              {roles.admin && <span className="badge admin">Admin</span>}
              {roles.issuer && <span className="badge issuer">Institution</span>}
            </span>
          ) : (
            <button onClick={onMetaMask}>Connecter MetaMask</button>
          )}
          {IS_LOCAL && localAccounts.length > 0 && (
            <select onChange={onLocal} defaultValue="" title="Mode démo : comptes du nœud Hardhat local">
              <option value="">Compte démo Hardhat…</option>
              {localAccounts.slice(0, 6).map((a, i) => (
                <option key={a} value={i}>
                  #{i} {short(a)} {i === 0 ? "(admin)" : i === 1 ? "(institution)" : "(étudiant)"}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>
      {walletErr && <div className="alert error">{walletErr}</div>}
      {!CONTRACT_ADDRESS && (
        <div className="alert warn">
          Contrat non déployé. Lancez <code>npm run node</code> puis <code>npm run deploy:local</code>.
        </div>
      )}

      <nav>
        {PAGES.map((p) => (
          <a key={p.key} href={`#/${p.key}`} className={page === p.key ? "active" : ""}>{p.label}</a>
        ))}
      </nav>

      <main>
        {page === "verify" && <Verify params={route.params} />}
        {page === "institution" && <Institution wallet={wallet} />}
        {page === "student" && <Student wallet={wallet} />}
        {page === "history" && <History />}
        {page === "admin" && <Admin wallet={wallet} />}
      </main>
      <footer>
        Contrat : <code>{CONTRACT_ADDRESS || "—"}</code> · Aucune donnée personnelle n'est stockée on-chain (RGPD)
      </footer>
    </div>
  );
}
