# DiplomaChain — Émission et vérification de diplômes sur blockchain
# Réalisé par Naima LAHZIL -3IACN Sara HAMIDI -3IACN Fatima EL OUAZZANI THAMI -3IACN Ikram BOUKHABZA -3IACN Imane GOUROU -GSCSN

Projet de fin de module « Technologie Blockchain » — ENSA Fès.

Plateforme permettant à une institution d'**ancrer l'empreinte SHA-256** d'un diplôme PDF sur
Ethereum, à l'étudiant de **partager un QR code** de vérification, et à n'importe quel tiers de
**vérifier l'authenticité** d'un diplôme en quelques secondes, **sans compte ni wallet**, et sans
qu'aucune donnée nominative (nom, mention, PDF) ne soit écrite sur la blockchain.

## Architecture

```
            SHA-256 (navigateur)                 issueDiploma(student, hash, uri)
 PDF  ─────────────────────────────▶  hash  ─────────────────────────────────────▶  DiplomaRegistry (Solidity)
  │                                                                                  hash · émetteur · date · statut
  │ envoi (PDF + nom, intitulé, année, mention)                                           ▲
  ▼                                                                                       │ lecture (view, gratuit)
 Serveur off-chain (Express) ◀────────── métadonnées ────────── dApp React + ethers.js ───┘
 storage/<hash>.pdf / .json                                      Institution · Étudiant · Vérificateur · Historique · Admin
```

| Dossier | Contenu |
|---|---|
| `contracts/DiplomaRegistry.sol` | Smart contract (OpenZeppelin AccessControl + Pausable) |
| `test/DiplomaRegistry.test.js` | 44 tests unitaires — couverture 100 % (instructions, branches, fonctions, lignes) |
| `scripts/deploy.js` | Déploiement + export de l'adresse/ABI vers la dApp |
| `scripts/make-sample-pdfs.js` | Génère des PDF de démo (dont un **falsifié**) dans `samples/` |
| `server/index.js` | Stockage off-chain des PDF et métadonnées personnelles |
| `frontend/` | dApp React (Vite) + ethers.js v6 + QR code |
| `docs/RAPPORT.md` | Rapport technique |

## Prérequis

- Node.js ≥ 18 (testé avec Node 24) et npm
- (Optionnel) MetaMask — la dApp propose aussi un **mode démo** utilisant les comptes du nœud Hardhat local

## Installation

```bash
npm install
npm install --prefix frontend
```

## Lancer la démo en local (4 terminaux)

```bash
# 1. Blockchain locale (laisser tourner)
npm run node

# 2. Déployer le contrat (+ autorise le compte #1 comme institution)
npm run deploy:local

# 3. Serveur de stockage off-chain (port 4000)
npm run server

# 4. dApp (http://localhost:5173)
npm run frontend
```

Puis générer les PDF de démo : `npm run samples` (fichiers dans `samples/`).

### Comptes de démo (nœud Hardhat)

| Compte | Rôle | Adresse |
|---|---|---|
| #0 | Administrateur | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` |
| #1 | Institution (ISSUER_ROLE) | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` |
| #2 | Étudiant | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` |

Dans la dApp, choisir le compte dans la liste « Compte démo Hardhat… » en haut à droite
(ou connecter MetaMask au réseau `http://127.0.0.1:8545`, chainId `31337`, en important la clé
privée de test du compte, affichée par `npm run node`).

### Scénario de démonstration (vidéo)

1. **Institution** (compte #1) : saisir l'adresse de l'étudiant (#2), le nom, l'intitulé, l'année et la mention,
   choisir `samples/diplome_alice.pdf` → *Émettre sur la blockchain*.
2. **Étudiant** (compte #2) : le diplôme apparaît avec son QR code et son lien de vérification.
3. **Vérifier** (aucun compte) : déposer `diplome_alice.pdf` → ✅ **valide** ;
   déposer `diplome_alice_FALSIFIE.pdf` (mention modifiée) → ❌ **invalide**.
4. **Institution** : révoquer le diplôme (motif « Fraude »).
5. **Vérifier** : redéposer `diplome_alice.pdf` → ⚠️ **révoqué** (motif + date).
6. **Historique** : consulter tous les événements `DiplomaIssued` / `DiplomaRevoked`.
7. **Admin** (compte #0) : ajout/retrait d'institution, déclaration de clé compromise, pause d'urgence.

## Tests et couverture

```bash
npm test          # 44 tests
npm run coverage  # rapport dans coverage/index.html
npm run gas       # coût en gas de chaque fonction
npm run e2e       # test de bout en bout (nécessaire npm run node, deploy:local et server)
```

Résultat : **100 %** de couverture (instructions, branches, fonctions, lignes).

## Déploiement sur Sepolia

1. Copier `.env.example` en `.env` et remplir `SEPOLIA_RPC_URL`, `PRIVATE_KEY` (compte de **test**
   alimenté via un faucet Sepolia) et éventuellement `INITIAL_ISSUER`.
2. Exécuter `npm run deploy:sepolia`.
3. Dans `frontend/`, créer un fichier `.env` avec `VITE_RPC_URL=<url RPC Sepolia>`, puis lancer `npm run frontend`.
   Le mode démo est désactivé hors réseau local : utiliser MetaMask.

## Dépannage

- **`HH502: Couldn't download compiler version list`** (Node ≥ 22 sous Windows) : forcer l'IPv4 avec
  `set NODE_OPTIONS=--dns-result-order=ipv4first` (CMD) ou
  `$env:NODE_OPTIONS="--dns-result-order=ipv4first"` (PowerShell).
- **MetaMask « nonce too high »** après redémarrage du nœud : MetaMask → Paramètres → Avancé →
  *Effacer les données d'activité*.
- Après chaque redémarrage de `npm run node`, relancer `npm run deploy:local`.
