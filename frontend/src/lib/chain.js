import { BrowserProvider, Contract, JsonRpcProvider, toBeHex } from "ethers";
import deployment from "../contracts/DiplomaRegistry.json";

export const RPC_URL = import.meta.env.VITE_RPC_URL || "http://127.0.0.1:8545";
export const STORAGE_URL = import.meta.env.VITE_STORAGE_URL || "http://localhost:4000";
export const CONTRACT_ADDRESS = deployment.address;
export const CHAIN_ID = deployment.chainId;
export const DEPLOY_BLOCK = deployment.deployBlock || 0;
export const IS_LOCAL = CHAIN_ID === 31337;

export const STATUS = ["Inexistant", "Valide", "Révoqué"];
export const REASONS = ["—", "Erreur de saisie", "Fraude", "Plagiat", "Autre"];

// Fournisseur en LECTURE SEULE : aucun wallet nécessaire (vérificateur public).
export const readProvider = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true });

export function readContract() {
  if (!CONTRACT_ADDRESS) throw new Error("Contrat non déployé : lancez `npm run deploy:local`.");
  return new Contract(CONTRACT_ADDRESS, deployment.abi, readProvider);
}

export function writeContract(signer) {
  return new Contract(CONTRACT_ADDRESS, deployment.abi, signer);
}

/** Connexion MetaMask (ou autre wallet EIP-1193) + bascule sur le bon réseau. */
export async function connectMetaMask() {
  if (!window.ethereum) throw new Error("Aucun wallet détecté (installez MetaMask).");
  const provider = new BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== CHAIN_ID) {
    try {
      await provider.send("wallet_switchEthereumChain", [{ chainId: toBeHex(CHAIN_ID) }]);
    } catch (e) {
      if (IS_LOCAL && (e.code === 4902 || e?.error?.code === 4902)) {
        await provider.send("wallet_addEthereumChain", [
          {
            chainId: toBeHex(CHAIN_ID),
            chainName: "Hardhat Local",
            rpcUrls: [RPC_URL],
            nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
          },
        ]);
      } else throw e;
    }
  }
  const p = new BrowserProvider(window.ethereum);
  return p.getSigner();
}

/** Mode démo : comptes déverrouillés du nœud Hardhat local (pas de MetaMask). */
export async function localSigner(index) {
  return readProvider.getSigner(index);
}

export async function listLocalAccounts() {
  if (!IS_LOCAL) return [];
  try {
    return await readProvider.send("eth_accounts", []);
  } catch {
    return [];
  }
}

/** SHA-256 du fichier, calculé côté client (Web Crypto API) → bytes32 hexadécimal. */
export async function sha256File(file) {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return "0x" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Transforme une erreur ethers / revert personnalisé en message lisible. */
export function errMsg(e) {
  const name = e?.revert?.name;
  const map = {
    AccessControlUnauthorizedAccount: "Accès refusé : ce compte n'a pas le rôle requis.",
    HashAlreadyRegistered: "Ce PDF est déjà enregistré sur la blockchain.",
    ZeroAddress: "Adresse invalide (adresse zéro).",
    EmptyHash: "Empreinte vide.",
    DiplomaNotFound: "Diplôme introuvable.",
    AlreadyRevoked: "Ce diplôme est déjà révoqué.",
    InvalidReason: "Motif de révocation requis.",
    NotDiplomaIssuer: "Seule l'institution émettrice (ou l'admin) peut révoquer ce diplôme.",
    InvalidBatch: "Lot invalide.",
    InvalidTimestamp: "Date invalide (doit être passée et non nulle).",
    EnforcedPause: "Le contrat est en pause (arrêt d'urgence).",
  };
  if (name && map[name]) return map[name];
  if (e?.code === "ACTION_REJECTED") return "Transaction refusée dans le wallet.";
  return e?.shortMessage || e?.reason || e?.message || String(e);
}

export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const fmtDate = (ts) => (ts ? new Date(Number(ts) * 1000).toLocaleString("fr-FR") : "—");

/** Récupère l'URI de métadonnées d'un diplôme via son événement DiplomaIssued. */
export async function metadataURIOf(contract, id) {
  const logs = await contract.queryFilter(contract.filters.DiplomaIssued(id), DEPLOY_BLOCK);
  return logs[0]?.args?.metadataURI || "";
}

export async function fetchMetadata(uri) {
  if (!uri) return null;
  try {
    const r = await fetch(uri);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export function verifyLink(id, hash) {
  return `${window.location.origin}${window.location.pathname}#/verify?id=${id}&hash=${hash}`;
}
