# Rapport technique — DiplomaChain

## Plateforme d'émission et de vérification de diplômes basée sur la blockchain

**Module :** Technologie Blockchain — 3ᵉ année, ENSA Fès
**Encadrant :** Prof Said HRAOUI
**Groupe :** Naima LAHZIL (3IACN), Imane GOUROU (GSCSN), Fatima ELOUZZANI THAMI(3IACN), Sara HAMIDI (3IACN), Ikram BOUKHABZA (3IACN)
**Date :** Décembre 2026

---

## 1. Contexte et problématique

La falsification de diplômes est un phénomène répandu : faux diplômes achetés en ligne,
diplômes authentiques dont la mention ou l'intitulé a été retouché, attestations inventées.
Elle pénalise trois catégories d'acteurs :

- **les institutions**, dont la réputation est atteinte ;
- **les employeurs et administrations**, qui recrutent sur la base d'informations fausses ;
- **les diplômés honnêtes**, dont le titre perd de sa valeur.

Aujourd'hui, la vérification d'un diplôme est **lente** (courrier ou e-mail au service de
scolarité, plusieurs jours voire semaines), **manuelle** et **dépendante de l'institution
émettrice** : si celle-ci ferme, change de système d'information ou ne répond pas, la
vérification devient impossible.

La blockchain apporte une réponse naturelle à ce problème car elle fournit un registre :

- **immuable** : une fois écrite, une inscription ne peut être ni modifiée ni supprimée ;
- **horodaté** : chaque inscription est datée par le bloc qui la contient ;
- **vérifiable publiquement** : n'importe qui peut lire le registre, gratuitement, sans
  demander d'autorisation ;
- **décentralisé** : il ne dépend pas de la disponibilité du serveur de l'institution.

L'enjeu du projet est d'exploiter ces propriétés **sans exposer de données personnelles**,
puisqu'une blockchain publique est lisible par tous et ne permet pas l'effacement.

## 2. Objectifs et périmètre

Le projet réalise l'ensemble des fonctionnalités obligatoires du cahier des charges :

| Réf. | Fonctionnalité | Réalisation |
|---|---|---|
| F1 | `issueDiploma(student, diplomaHash, metadataURI)` | ✔ + émission par lot `issueDiplomaBatch` |
| F2 | `revokeDiploma(diplomaId, reason)` avec motif | ✔ motifs : erreur, fraude, plagiat, autre |
| F3 | `verify(diplomaId, diplomaHash)` | ✔ + `verifyByHash(hash)` (vérification par le PDF seul) |
| F4 | Contrôle d'accès, limitation par batch | ✔ `AccessControl` (OpenZeppelin), lots ≤ 50 |
| F5 | Événements `Issued`, `Revoked` | ✔ `DiplomaIssued`, `DiplomaRevoked`, `IssuerCompromised` |
| F6 | Interface institution (PDF → SHA-256 client → transaction) | ✔ |
| F7 | Espace étudiant + QR code | ✔ |
| F8 | Vérificateur public (PDF ou QR) → ✅ / ❌ / ⚠️ | ✔ sans wallet |
| F9 | Historique consultable (événements) | ✔ |

Fonctionnalités supplémentaires (au-delà du minimum) :

- **procédure de clé compromise** (`reportCompromisedIssuer`) qui invalide les diplômes émis
  après la date de compromission tout en préservant les diplômes antérieurs ;
- **arrêt d'urgence** (`pause` / `unpause`, OpenZeppelin `Pausable`) ;
- **anti-doublon** : un même PDF ne peut être enregistré deux fois ;
- **mode démo** de la dApp utilisant les comptes du nœud Hardhat, pour une démonstration
  reproductible sans MetaMask ;
- **droit à l'effacement** off-chain (route `DELETE` du serveur).

## 3. Acteurs et cas d'utilisation

| Acteur | Identification | Capacités |
|---|---|---|
| **Administrateur** | Adresse détenant `DEFAULT_ADMIN_ROLE` | Ajouter / retirer des institutions, déclarer une clé compromise, mettre en pause, révoquer en dernier recours |
| **Institution** | Adresse détenant `ISSUER_ROLE` | Émettre des diplômes (unitairement ou par lot), révoquer **ses** diplômes |
| **Étudiant** | Adresse Ethereum (pseudonyme) | Consulter ses diplômes, obtenir un lien et un QR code de vérification |
| **Vérificateur** | Aucun (anonyme) | Vérifier un diplôme à partir du PDF ou du QR code, sans compte ni wallet ni frais |

**Scénario nominal :**

1. L'école sélectionne le PDF du diplôme ; le navigateur calcule son empreinte SHA-256.
2. Le PDF et les informations personnelles sont envoyés au serveur off-chain, qui renvoie une
   URI de métadonnées.
3. L'école signe la transaction `issueDiploma(adresseÉtudiant, empreinte, uri)`.
4. L'étudiant retrouve son diplôme dans son espace et partage son QR code / lien.
5. Un employeur dépose le PDF reçu sur la page publique ; son empreinte est recalculée
   localement et comparée au registre : **✅ valide**, **❌ invalide** (document modifié ou
   inconnu) ou **⚠️ révoqué**.

## 4. Architecture générale

```
               SHA-256 (côté client)                    écriture (transaction signée)
  PDF du diplôme ───────────────────────▶  empreinte ─────────────────────────────▶ Smart contract
        │                                                                           DiplomaRegistry
        │ stockage off-chain                                                        (hash, émetteur,
        ▼                                                                            date, statut)
  Serveur de l'école (Express)                                                           ▲
  storage/<hash>.pdf                                                                      │ lecture / écriture
  storage/<hash>.json (nom, intitulé, année, mention)                                     │ (ethers.js v6)
        ▲                                                                                 │
        └──────────────── métadonnées ─────────────── dApp React ──────────────────────────┘
                                                      1. Espace institution (wallet)
                                                      2. Espace étudiant (QR code)
                                                      3. Vérification publique (lecture seule)
                                                      4. Historique (événements)
                                                      5. Administration
```

**Pile technique :**

| Couche | Technologie | Justification |
|---|---|---|
| Smart contract | Solidity 0.8.24 | Vérifications de débordement intégrées (≥ 0.8), erreurs personnalisées |
| Bibliothèque | OpenZeppelin Contracts 5 | `AccessControl`, `Pausable` audités et standards |
| Framework | Hardhat 2 + Toolbox | Tests (Mocha/Chai), couverture (`solidity-coverage`), gas reporter, déploiement |
| Frontend | React 19 + Vite | Développement rapide, rechargement à chaud |
| Accès blockchain | ethers.js v6 | `BrowserProvider` (MetaMask) et `JsonRpcProvider` (lecture seule) |
| QR code | `qrcode.react` | Génération SVG côté client |
| Hachage | Web Crypto API (`crypto.subtle.digest`) | SHA-256 natif du navigateur, le fichier ne quitte pas le poste du vérificateur |
| Stockage off-chain | Node.js / Express / Multer | Minimum exigé ; remplaçable par IPFS |
| Réseau | Hardhat local (31337) / Sepolia | Démo reproductible / testnet publique |

## 5. Choix de conception : on-chain vs off-chain

C'est le choix central du projet. Le principe imposé est : **aucune donnée personnelle en
clair on-chain**.

### 5.1 Ce qui est stocké on-chain

| Donnée | Type | Pourquoi on-chain |
|---|---|---|
| Empreinte SHA-256 du PDF | `bytes32` | C'est la **preuve d'intégrité** ; elle doit être immuable et publique |
| Adresse de l'institution émettrice | `address` | Prouve **qui** a émis (authenticité) ; c'est `msg.sender`, donc infalsifiable |
| Adresse de l'étudiant | `address` | Permet à l'étudiant de lister ses diplômes ; c'est un **pseudonyme**, pas une identité |
| Date d'émission | `uint64` | **Horodatage** fourni par le bloc |
| Statut, motif et date de révocation | `enum`, `uint64` | La révocation doit être aussi publique et infalsifiable que l'émission |
| URI des métadonnées | `string` (dans l'**événement** uniquement) | Lien vers les données off-chain ; non stocké en état pour économiser du gas |

### 5.2 Ce qui reste off-chain

| Donnée | Emplacement | Pourquoi off-chain |
|---|---|---|
| Le PDF lui-même | `server/storage/<hash>.pdf` | Volumineux (stockage on-chain ≈ 20 000 gas / 32 octets) et contient des données personnelles |
| Nom, prénom, intitulé, année, mention | `server/storage/<hash>.json` | Données personnelles (RGPD) : doivent pouvoir être **effacées** |

### 5.3 Pourquoi ne pas stocker un hash du nom on-chain ?

Le cahier des charges autorise « hachés ou off-chain ». Nous avons choisi **off-chain** car
un hash d'une donnée à faible entropie (un nom, une année, une mention) est vulnérable à une
**attaque par dictionnaire** : il suffit de hacher tous les noms d'une promotion pour
retrouver la correspondance. Le hash du PDF complet, lui, porte sur un document de plusieurs
kilo-octets incluant un numéro de série : il est impossible à « deviner ».

### 5.4 Deux modes de vérification

- **Par le PDF** (`verifyByHash`) : le vérificateur dépose le document reçu ; c'est le mode
  le plus fort, car il prouve que **ce fichier précis** est authentique.
- **Par le QR code** (`verify(id, hash)`) : le lien encode l'identifiant et l'empreinte ; il
  prouve que le diplôme n°*id* existe et est valide. Pour s'assurer que le PDF reçu est bien
  celui-ci, la page invite à le déposer ou à le comparer à l'original.

## 6. Le smart contract `DiplomaRegistry`

### 6.1 Structure de données

```solidity
enum Status { None, Valid, Revoked }
enum RevocationReason { None, Error, Fraud, Plagiarism, Other }

struct Diploma {
    bytes32 diplomaHash;      // slot 0
    address issuer;           // slot 1 (20 o)
    uint64  issuedAt;         //        (8 o)
    Status  status;           //        (1 o)
    RevocationReason reason;  //        (1 o)
    address student;          // slot 2 (20 o)
    uint64  revokedAt;        //        (8 o)
}

mapping(uint256 => Diploma) private _diplomas;           // id -> diplôme
mapping(bytes32 => uint256) public diplomaIdByHash;      // hash -> id (anti-doublon)
mapping(address => uint256[]) private _studentDiplomas;  // étudiant -> ids
mapping(address => uint64) public compromisedSince;      // clé compromise -> date
```

L'ordre des champs a été choisi pour que la structure tienne en **3 emplacements de
stockage** (*storage slots*) au lieu de 7 sans empaquetage.

Les identifiants commencent à **1** : la valeur 0 signifie « inexistant », ce qui permet
d'utiliser directement `diplomaIdByHash[hash] != 0` comme test d'existence.

### 6.2 Fonctions

| Fonction | Accès | Description |
|---|---|---|
| `constructor(admin)` | — | Attribue `DEFAULT_ADMIN_ROLE` ; refuse l'adresse zéro |
| `addIssuer(a)` / `removeIssuer(a)` | Admin | Gestion des institutions |
| `reportCompromisedIssuer(a, since)` | Admin | Retire le rôle et invalide les émissions faites depuis `since` |
| `pause()` / `unpause()` | Admin | Arrêt d'urgence des écritures |
| `issueDiploma(student, hash, uri)` | Institution, hors pause | F1 |
| `issueDiplomaBatch(students[], hashes[], uris[])` | Institution, hors pause | Émission atomique d'un lot (≤ 50) |
| `revokeDiploma(id, reason)` | Institution émettrice ou admin, hors pause | F2 |
| `verify(id, hash)` | Public (`view`) | F3 |
| `verifyByHash(hash)` | Public (`view`) | Vérification à partir du PDF seul |
| `getDiploma`, `getStudentDiplomas`, `totalDiplomas`, `isIssuer` | Public (`view`) | Lectures |

### 6.3 Résultat de vérification

`verify` renvoie une structure complète plutôt qu'un simple booléen, ce qui permet à la dApp
de distinguer précisément les cas :

```solidity
struct VerificationResult {
    bool valid;              // existe && hash identique && non révoqué && émetteur non compromis
    bool hashMatches;
    Status status;
    address issuer;
    address student;
    uint64 issuedAt;
    uint64 revokedAt;
    RevocationReason reason;
    bool issuerCompromised;
}
```

| Situation | `status` | `hashMatches` | `valid` | Affichage |
|---|---|---|---|---|
| Diplôme authentique | Valid | true | **true** | ✅ Valide |
| PDF modifié (avec id du QR) | Valid | false | false | ❌ Document modifié |
| PDF inconnu | None | false | false | ❌ Invalide |
| Diplôme révoqué | Revoked | true | false | ⚠️ Révoqué + motif + date |
| Émis après compromission de la clé | Valid | true | false | ⚠️ Émetteur compromis |

### 6.4 Événements

```solidity
event DiplomaIssued(uint256 indexed diplomaId, address indexed student,
                    address indexed issuer, bytes32 diplomaHash,
                    string metadataURI, uint64 issuedAt);
event DiplomaRevoked(uint256 indexed diplomaId, address indexed revokedBy,
                     RevocationReason reason, uint64 revokedAt);
event IssuerCompromised(address indexed issuer, uint64 since);
```

Les trois paramètres `indexed` de `DiplomaIssued` permettent de filtrer efficacement par
diplôme, par étudiant ou par institution (utilisé par l'espace institution :
`filters.DiplomaIssued(null, null, monAdresse)`). Les événements de rôles
(`RoleGranted`, `RoleRevoked`) sont émis par OpenZeppelin et servent à lister les
institutions dans l'interface d'administration.

### 6.5 Erreurs personnalisées

Le contrat utilise des **erreurs personnalisées** (`error HashAlreadyRegistered(bytes32, uint256)`,
`NotDiplomaIssuer(uint256, address)`, etc.) plutôt que des chaînes `require(..., "message")` :
elles sont moins coûteuses en gas (déploiement et exécution) et portent des paramètres
exploitables par la dApp, qui les traduit en messages en français.

## 7. La dApp

La dApp est une application React monopage à cinq onglets (routage par fragment `#/…`, ce
qui permet aux liens des QR codes de fonctionner même sur un hébergement statique).

### 7.1 Connexion

- **MetaMask** via `BrowserProvider` ; la dApp demande automatiquement le changement (ou
  l'ajout) du bon réseau.
- **Mode démo** (réseau local uniquement) : sélection d'un des comptes déverrouillés du nœud
  Hardhat. Cela rend la démonstration reproductible sans configuration de wallet.
- Toutes les **lectures** passent par un `JsonRpcProvider` indépendant du wallet : la page de
  vérification fonctionne sans aucune extension installée.

### 7.2 Espace institution (F6)

1. Saisie de l'adresse de l'étudiant, du nom, de l'intitulé, de l'année, de la mention.
2. Choix du PDF → calcul immédiat du **SHA-256 dans le navigateur** (affiché à l'écran).
3. Vérification préalable que l'empreinte n'est pas déjà enregistrée (évite une transaction
   vouée à l'échec et des frais inutiles).
4. Envoi du PDF et des métadonnées au serveur off-chain (qui recalcule l'empreinte).
5. Signature de `issueDiploma` ; affichage de l'identifiant, du bloc et du gas consommé.
6. Tableau des diplômes émis par l'institution, avec révocation (choix du motif + confirmation).

L'onglet n'est utilisable que si le compte connecté possède `ISSUER_ROLE` (vérifié on-chain).

### 7.3 Espace étudiant (F7)

Liste des diplômes de l'adresse connectée (ou saisie) : intitulé, nom, année, mention (lus
off-chain), statut (lu on-chain), lien de téléchargement du PDF, et **QR code** encodant
l'URL `…/#/verify?id=<id>&hash=<empreinte>`, avec bouton de copie du lien.

### 7.4 Vérification publique (F8)

- Zone de dépôt (glisser-déposer ou sélection) : le PDF est haché **localement**, il n'est
  jamais envoyé sur le réseau.
- Arrivée par QR code : la vérification est lancée automatiquement à l'ouverture.
- Résultat : ✅ valide / ❌ invalide / ⚠️ révoqué ou émetteur compromis, avec émetteur, date
  d'émission, identité du diplômé (si les métadonnées off-chain sont disponibles).
- Aucun compte, aucun wallet, **aucun frais** (appels `view`).

### 7.5 Historique (F9)

Reconstitution chronologique de toutes les opérations à partir des événements
`DiplomaIssued`, `DiplomaRevoked` et `IssuerCompromised` (bloc, type, diplôme, auteur, date,
détail, transaction), avec filtre par type. La blockchain sert ici de **journal d'audit**.

### 7.6 Administration

Liste des institutions actives, ajout / retrait, déclaration de clé compromise (adresse + date
estimée de compromission), mise en pause / reprise.

### 7.7 Captures d'écran

![Espace institution : formulaire d'émission et liste des diplômes émis](img/5-espace-institution.jpg)

![Espace étudiant : diplôme et QR code de vérification](img/4-espace-etudiant-qr.jpg)

![Vérification publique : diplôme valide](img/1-verification-valide.jpg)

![Vérification publique : diplôme révoqué (motif et date)](img/2-verification-revoque.jpg)

![Vérification publique : PDF falsifié (mention modifiée) — invalide](img/3-verification-invalide.jpg)

![Historique reconstitué à partir des événements on-chain](img/6-historique.jpg)

## 8. Le serveur de stockage off-chain

Serveur Express minimal (`server/index.js`) :

| Route | Rôle |
|---|---|
| `POST /diplomas` | Reçoit le PDF (≤ 10 Mo, type `application/pdf`) et les métadonnées ; **recalcule le SHA-256** et refuse si l'empreinte annoncée diffère ; stocke `<hash>.pdf` et `<hash>.json` ; renvoie `metadataURI` |
| `GET /diplomas/:hash` | Métadonnées JSON |
| `GET /diplomas/:hash/pdf` | PDF original |
| `DELETE /diplomas/:hash` | Effacement (droit à l'oubli) |

Le fichier est indexé par son empreinte (**adressage par contenu**, comme IPFS) : la
migration vers IPFS ne changerait que l'URI.

## 9. Tests et couverture

### 9.1 Stratégie

Les tests (`test/DiplomaRegistry.test.js`, Mocha + Chai + Hardhat Chai Matchers) utilisent des
*fixtures* (`loadFixture`) pour repartir d'un état propre à chaque test. Ils couvrent les cas
nominaux **et surtout les cas d'erreur** : chaque `revert` du contrat est déclenché au moins
une fois, avec vérification de l'erreur personnalisée et de ses arguments.

### 9.2 Liste des tests (44)

| Groupe | Tests |
|---|---|
| Déploiement (2) | rôle admin attribué ; refus de l'admin zéro |
| Gestion des émetteurs (4) | ajout/retrait par l'admin ; refus de l'adresse zéro ; refus d'un non-admin ; un émetteur ne peut pas s'auto-promouvoir via `grantRole` |
| Émission (8) | émission + événement + stockage ; incrément des ids ; refus non autorisé ; l'admin seul ne peut pas émettre ; refus étudiant zéro ; refus hash vide ; refus doublon (même par une autre institution) ; émetteur retiré bloqué |
| Lot (6) | émission + premier id ; lot vide ; tableaux incohérents ; dépassement de `MAX_BATCH_SIZE` ; **atomicité** (un doublon annule tout le lot) ; non-émetteur |
| Révocation (9) | révocation par l'émetteur + événement ; par l'admin ; refus d'une autre institution ; refus d'un inconnu ; émetteur retiré bloqué ; motif vide ; motif hors énumération ; diplôme inexistant ; double révocation |
| Vérification (8) | authentique ; PDF modifié ; id inexistant ; `verifyByHash` ; PDF inconnu ; sans wallet ; validité conservée après retrait simple de l'émetteur ; `getDiploma` sur id inexistant |
| Clé compromise (4) | diplômes postérieurs invalidés et antérieurs conservés ; rotation vers une nouvelle clé ; validation des paramètres ; réservé à l'admin |
| Pause (2) | bloque émission/lot/révocation mais pas la vérification ; réservé à l'admin |
| RGPD (1) | la structure on-chain ne contient que des champs techniques |

### 9.3 Résultats

```
44 passing

File                  |  % Stmts | % Branch |  % Funcs |  % Lines |
DiplomaRegistry.sol   |      100 |      100 |      100 |      100 |
```

La couverture dépasse largement l'exigence de 80 % des fonctions : **100 % des instructions,
branches, fonctions et lignes**.

### 9.4 Tests de bout en bout

Le scénario complet a été exécuté dans la dApp sur le nœud local : émission du diplôme
d'Alice → vérification du PDF authentique (✅) → vérification d'une copie dont seule la
mention a été modifiée (❌) → affichage dans l'espace étudiant avec QR code → ouverture du
lien du QR (✅) → révocation pour fraude → nouvelle vérification (⚠️ révoqué, motif et date)
→ historique (2 événements) → pause / reprise par l'administrateur.

## 10. Analyse de sécurité

### 10.1 Confidentialité et RGPD

**On-chain** : uniquement des empreintes, des adresses (pseudonymes), des dates et des
statuts. Aucun nom, aucune note, aucune mention. **Off-chain** : PDF et métadonnées
personnelles, sur le serveur de l'institution.

**Droit à l'effacement vs immuabilité.** Le RGPD (art. 17) accorde un droit à l'effacement,
alors qu'une blockchain est par construction immuable. Notre architecture résout cette
tension ainsi :

- les données personnelles n'étant **jamais** écrites on-chain, il n'y a rien à effacer sur
  la blockchain ;
- l'effacement s'exerce **off-chain** (route `DELETE`) : une fois le PDF et le JSON
  supprimés, l'empreinte on-chain devient une valeur de 32 octets **sans lien** avec une
  personne — elle ne peut pas être inversée (résistance à la pré-image de SHA-256) ;
- le diplômé conserve son PDF : s'il le présente, la vérification fonctionne toujours, car
  elle ne nécessite que le hash on-chain. L'effacement côté école ne détruit donc pas la
  valeur du diplôme.

**Points de vigilance** discutés :

- une empreinte reste juridiquement une **donnée pseudonymisée** tant que l'institution
  détient le document original : c'est pourquoi l'effacement off-chain est essentiel ;
- l'**adresse de l'étudiant** est un pseudonyme ; si elle est réutilisée ailleurs (DeFi,
  NFT…), elle peut être reliée à une identité. Recommandation : une adresse dédiée aux
  diplômes ;
- la page de vérification **ne transmet pas** le PDF : le hachage est local.

### 10.2 Intégrité : pourquoi le SHA-256 du PDF garantit l'infalsifiabilité

SHA-256 est une fonction de hachage cryptographique qui produit une empreinte de 256 bits et
offre trois propriétés :

1. **Résistance à la pré-image** : à partir d'une empreinte, il est impossible en pratique
   de retrouver le document (≈ 2²⁵⁶ essais).
2. **Résistance à la seconde pré-image** : étant donné le PDF authentique, il est
   impossible de fabriquer un **autre** PDF (par exemple avec une mention modifiée) ayant
   la même empreinte (≈ 2²⁵⁶ essais).
3. **Résistance aux collisions** : il est impossible de trouver deux documents quelconques
   ayant la même empreinte (≈ 2¹²⁸ essais).
4. **Effet avalanche** : la modification d'un seul bit change environ la moitié des bits de
   l'empreinte.

Démonstration dans le projet : `diplome_alice.pdf` et `diplome_alice_FALSIFIE.pdf` ne
diffèrent que par la mention (« Bien » → « Très bien ») :

```
diplome_alice.pdf           1ff8a4745b25ef771beb78b2c16c2f089e65ee4897b4317354b550aae42a2ccf
diplome_alice_FALSIFIE.pdf  73a28fdeb8a63c17b78c4bd77756947ebb40b0cef6270c249c258d4ffa105199
```

Le faussaire ne peut pas non plus enregistrer son faux : l'écriture est réservée aux adresses
`ISSUER_ROLE`, et l'adresse de l'émetteur stockée est `msg.sender`, garantie par la
signature ECDSA de la transaction.

**Limite** : l'empreinte porte sur **les octets** du fichier. Un PDF ré-enregistré ou
ré-imprimé (même visuellement identique) aura une empreinte différente ; le diplômé doit
donc partager le fichier original. Une signature numérique du contenu (perspectives) lèverait
cette limite.

### 10.3 Contrôle d'accès

Nous utilisons `AccessControl` d'OpenZeppelin plutôt que `Ownable` car le système comporte
**plusieurs rôles** et **plusieurs institutions** :

| Fonction | Contrôle |
|---|---|
| `addIssuer`, `removeIssuer`, `reportCompromisedIssuer`, `pause`, `unpause` | `onlyRole(DEFAULT_ADMIN_ROLE)` |
| `issueDiploma`, `issueDiplomaBatch` | `onlyRole(ISSUER_ROLE)` + `whenNotPaused` |
| `revokeDiploma` | émetteur **du diplôme** encore autorisé, **ou** admin (vérification explicite) |
| `grantRole`, `revokeRole` (hérités) | admin du rôle (= `DEFAULT_ADMIN_ROLE`) |
| lectures | publiques |

Choix notables :

- **Séparation des privilèges** : l'administrateur ne possède pas `ISSUER_ROLE` par défaut ;
  il ne peut donc pas émettre de diplôme (testé). Une compromission de la clé admin ne
  permet pas directement de créer des faux diplômes sans s'attribuer d'abord le rôle, ce
  qui laisse une trace (`RoleGranted`).
- **Cloisonnement entre institutions** : une école ne peut pas révoquer le diplôme d'une
  autre (`NotDiplomaIssuer`, testé).
- Un émetteur **retiré** ne peut plus ni émettre ni révoquer (testé).

**Risque d'un émetteur compromis.** Si la clé d'une école est volée, l'attaquant peut émettre
de « vrais faux » diplômes (signés par une adresse légitime) et révoquer des diplômes
authentiques de cette école. Les contre-mesures sont décrites en 10.5.

**Risque de la clé admin** : c'est le point de centralisation du système. Recommandations
pour la production : admin détenu par un **multisig** (Safe 2-sur-3 par exemple), et
transfert d'admin en deux étapes avec délai (`AccessControlDefaultAdminRules`
d'OpenZeppelin).

### 10.4 Patterns de sécurité

**Checks-Effects-Interactions.** Toutes les fonctions d'écriture suivent ce schéma : d'abord
les vérifications (`if (...) revert ...`), ensuite les modifications d'état, enfin
l'émission de l'événement. Le contrat ne réalise **aucune interaction externe** : aucun
appel à un autre contrat, aucun transfert d'ether, aucune fonction `payable`, pas de
`receive`/`fallback`.

**Réentrance.** La réentrance exige qu'un contrat appelé reprenne la main pendant
l'exécution (via un appel externe). Comme il n'y en a aucun, la réentrance est
**structurellement impossible** ; ajouter `ReentrancyGuard` coûterait quelques milliers de gas
par appel sans bénéfice. Ce choix est documenté : si une fonctionnalité future introduisait
un appel externe (trésorerie, paiement des frais), il faudrait ajouter `nonReentrant`.

**Validation des entrées.**

| Entrée | Validation |
|---|---|
| Adresse étudiant / émetteur / admin | ≠ adresse zéro (`ZeroAddress`) |
| Empreinte | ≠ `bytes32(0)` (`EmptyHash`) ; unique (`HashAlreadyRegistered`) |
| Lot | non vide, ≤ 50, tableaux de même longueur (`InvalidBatch`) |
| Motif de révocation | ≠ `None` (`InvalidReason`) ; hors énumération → revert automatique de Solidity |
| Date de compromission | non nulle et non future (`InvalidTimestamp`) |
| Identifiant de diplôme | doit exister (`DiplomaNotFound`) ; non déjà révoqué (`AlreadyRevoked`) |

**Autres points :**

- **Débordements** : Solidity ≥ 0.8 vérifie automatiquement les dépassements ; le seul bloc
  `unchecked` est l'incrément de boucle `++i`, borné par `MAX_BATCH_SIZE`.
- **Déni de service par gas** : la boucle de lot est bornée (50) ; aucune fonction ne
  parcourt un tableau de taille non bornée en écriture. `getStudentDiplomas` renvoie un
  tableau qui croît avec le nombre de diplômes d'un étudiant, mais c'est une fonction `view`
  (pas de limite de gas en lecture hors chaîne) et ce nombre reste faible.
- **Front-running** : un attaquant observant le mempool pourrait recopier l'empreinte d'une
  transaction en attente, mais il ne peut pas l'émettre sans `ISSUER_ROLE`. Aucun risque.
- **Horodatage** : `block.timestamp` peut être légèrement influencé par le validateur
  (quelques secondes) ; c'est sans conséquence pour des dates d'émission de diplômes.
- **Pause** : en cas d'incident, l'admin bloque toutes les écritures, **la vérification
  restant disponible**.
- **Côté dApp** : le serveur recalcule l'empreinte au lieu de faire confiance au client ;
  la dApp vérifie l'existence de l'empreinte avant d'envoyer la transaction ; les actions
  irréversibles (révocation, compromission) demandent une confirmation.

**Revue de vulnérabilités critiques du barème.** Contrôle d'accès manquant : toutes les
fonctions d'écriture sont protégées et chaque protection est testée par un test d'appel non
autorisé. Réentrance exploitable : impossible (aucun appel externe). Aucune vulnérabilité
critique identifiée.

### 10.5 Cycle de vie des clés : que se passe-t-il si la clé de l'institution est volée ?

**Procédure de rotation mise en œuvre :**

1. **Détection** : l'école constate des émissions qu'elle n'a pas faites (surveillance de
   l'historique `DiplomaIssued` filtré par son adresse) ou la perte de la clé.
2. **Confinement immédiat** : l'administrateur appelle
   `reportCompromisedIssuer(ancienneClé, dateEstimée)`, qui en une seule transaction :
   - retire `ISSUER_ROLE` à l'ancienne clé (le voleur ne peut plus émettre ni révoquer) ;
   - enregistre `compromisedSince[ancienneClé] = dateEstimée` ;
   - émet `IssuerCompromised` (traçabilité).
   En cas d'attaque massive, `pause()` peut être appelée en premier.
3. **Effet sur les diplômes** : tous les diplômes émis par l'ancienne clé **à partir de**
   `dateEstimée` deviennent **invalides** (`issuerCompromised = true`), sans avoir à les
   révoquer un par un. Les diplômes émis **avant** restent valides : les diplômés honnêtes
   ne sont pas pénalisés.
4. **Rotation** : l'école génère une nouvelle clé (idéalement sur un portefeuille matériel
   ou un multisig) et l'admin l'autorise via `addIssuer(nouvelleClé)`.
5. **Remédiation** : les diplômes légitimes émis pendant la fenêtre suspecte sont réémis
   avec la nouvelle clé (après correction, une modification du PDF — par exemple sa date
   d'édition — produit une nouvelle empreinte).

Pourquoi ne pas simplement retirer le rôle ? Un simple `removeIssuer` (départ d'une école,
fin de partenariat) **conserve** la validité de tous ses diplômes passés, ce qui est le
comportement souhaité dans ce cas (testé). La compromission, elle, nécessite d'invalider
rétroactivement une période : d'où une fonction distincte.

**Si la clé admin est volée** : c'est le scénario le plus grave (l'attaquant peut
s'attribuer `ISSUER_ROLE`). D'où la recommandation d'un multisig pour l'admin, et le fait que
toute attribution de rôle soit publique (`RoleGranted`) et donc détectable.

### 10.6 Révocation : sémantique et impact

| Motif | Sens | Impact |
|---|---|---|
| **Erreur** (1) | Erreur de saisie (nom mal orthographié, mauvaise mention) | Le diplôme est invalidé et l'institution **réémet** un diplôme corrigé (nouvelle empreinte). Aucune faute du diplômé : la dApp affiche le motif pour éviter toute stigmatisation |
| **Fraude** (2) | Diplôme obtenu frauduleusement | Invalidation définitive |
| **Plagiat** (3) | Plagiat avéré (mémoire, PFE) | Invalidation définitive |
| **Autre** (4) | Décision administrative, juridique | Invalidation définitive |

Choix de conception :

- la révocation est **définitive** : il n'existe pas de « dé-révocation », afin qu'un
  attaquant ayant volé une clé ne puisse pas réhabiliter un diplôme révoqué ; une erreur de
  révocation se corrige par une réémission ;
- elle ne **supprime pas** l'enregistrement : l'historique (date d'émission, date et motif
  de révocation) reste consultable, ce qui est essentiel pour l'audit ;
- un vérificateur qui a consulté le diplôme **avant** la révocation ne sera pas prévenu
  automatiquement : la vérification doit être faite au moment de la décision (embauche).

## 11. Optimisation du gas

Mesures (Hardhat Gas Reporter, optimiseur activé, 200 runs) :

| Opération | Gas moyen |
|---|---|
| Déploiement du contrat | 1 410 397 |
| `addIssuer` | 48 899 |
| `issueDiploma` | 162 791 |
| `issueDiplomaBatch` (2 diplômes) | 311 935 (≈ 156 000 / diplôme) |
| `revokeDiploma` | 40 742 |
| `reportCompromisedIssuer` | 50 935 |
| `verify`, `verifyByHash` | 0 (appel `view`, gratuit) |

Optimisations appliquées :

1. **Empaquetage de la structure** en 3 slots (au lieu de 7) : deux écritures de slots
   non nuls en moins à chaque émission, soit ~40 000 gas économisés (une écriture dans un
   slot vierge coûte 20 000 gas).
2. **`metadataURI` uniquement dans l'événement** : une chaîne de ~60 caractères stockée
   coûterait 2 à 3 slots supplémentaires (≈ 40 000–60 000 gas) ; dans un log, elle coûte
   8 gas par octet.
3. **Erreurs personnalisées** au lieu de chaînes `require`.
4. **`calldata`** pour les paramètres de type tableau/chaîne (pas de copie en mémoire).
5. **Pointeur `storage`** dans `revokeDiploma` (une seule lecture de la structure).
6. **Incrément `unchecked`** dans la boucle de lot.
7. **Types `uint64`** pour les dates (suffisants jusqu'à l'an 584 milliards).
8. **Émission par lot** : le coût fixe de la transaction (21 000 gas) est partagé.

## 12. Déploiement et cycle de vie du contrat

- **Local** : `npm run node` puis `npm run deploy:local`. Le script déploie le contrat,
  autorise le compte #1 comme institution et **exporte l'adresse, le bloc de déploiement et
  l'ABI** dans `frontend/src/contracts/DiplomaRegistry.json` : la dApp est automatiquement
  configurée.
- **Sepolia** : variables `SEPOLIA_RPC_URL`, `PRIVATE_KEY` et `INITIAL_ISSUER` dans `.env`
  (jamais commité, cf. `.gitignore`), puis `npm run deploy:sepolia`. Vérification possible
  du code source sur Etherscan (`npx hardhat verify --network sepolia <adresse> <admin>`).
- **Évolution** : le contrat n'est pas *upgradable* (pas de proxy), choix volontaire : la
  confiance des vérificateurs repose sur l'immuabilité des règles. En cas de nouvelle
  version, un nouveau contrat est déployé ; l'ancien reste consultable en lecture (la dApp
  peut interroger plusieurs registres) et l'ancien est mis en pause pour les écritures.

## 13. Répartition du travail

| Membre | Responsabilités principales |
|---|---|
| Naima LAHZIL (3IACN) | Smart contract, analyse de sécurité, coordination |
| Imane GOUROU (GSCSN) | Tests unitaires, couverture, mesures de gas |
| Fatima ELOUZZANI (3IACN) | dApp : espaces institution et administration, intégration ethers.js |
| Sara HAMIDI (3IACN) | dApp : vérification publique, espace étudiant, QR code ; serveur off-chain |
| Ikram BOUKHABZA (3IACN) | Scripts de déploiement, rapport, présentation et vidéo |

Chaque membre a relu l'ensemble du code afin de pouvoir répondre sur toutes les parties lors
de la soutenance.

## 14. Limites et perspectives

**Limites actuelles :**

- le serveur off-chain est **centralisé** et ses routes d'écriture ne sont pas authentifiées
  (acceptable pour une démo, pas pour la production) ;
- la vérification repose sur les **octets exacts** du PDF ;
- l'identité réelle derrière une adresse `ISSUER_ROLE` est attestée uniquement par
  l'administrateur (pas d'annuaire décentralisé des institutions) ;
- l'administrateur est une clé unique ;
- l'historique est reconstruit par lecture des événements, ce qui devient lent sur un grand
  volume (sur Sepolia, les nœuds RPC publics limitent la plage de blocs interrogeable).

**Perspectives :**

- **Authentification du serveur** par signature : l'institution signe un message
  (EIP-191/EIP-712) que le serveur vérifie, en contrôlant `isIssuer` on-chain ;
- **IPFS** (ou Filecoin) pour le stockage des PDF, éventuellement chiffrés ;
- **signature numérique** du diplôme par l'institution (EIP-712), permettant une
  vérification hors ligne et indépendante des octets du PDF ;
- **Verifiable Credentials W3C** : émission d'une attestation JSON-LD signée, détenue par
  l'étudiant dans un portefeuille d'identité, avec divulgation sélective ;
- **meta-transactions** (EIP-2771) pour que l'institution n'ait pas à détenir d'ether ;
- **multisig** et `AccessControlDefaultAdminRules` pour l'administration ;
- **indexeur** (The Graph) pour l'historique ;
- lecture du QR code par la caméra directement dans la page de vérification.

## 15. Conclusion

DiplomaChain répond au problème de la falsification des diplômes en combinant une
blockchain — pour l'**intégrité**, l'**horodatage** et la **vérifiabilité publique** — et un
stockage off-chain — pour la **confidentialité** et le respect du RGPD. Le smart contract,
construit sur les composants audités d'OpenZeppelin, applique un contrôle d'accès strict,
suit le schéma checks-effects-interactions, ne présente aucune surface de réentrance, et est
couvert à 100 % par 44 tests incluant tous les cas d'erreur. La procédure de clé compromise
et la sémantique de révocation traitent les scénarios réalistes d'incident. Enfin, la dApp
permet un parcours complet émission → vérification → révocation, la vérification ne
nécessitant ni compte, ni wallet, ni frais.

---

## Annexe A — Arborescence

```
diploma-registry/
├── contracts/DiplomaRegistry.sol
├── test/DiplomaRegistry.test.js
├── scripts/deploy.js
├── scripts/make-sample-pdfs.js
├── server/index.js
├── frontend/
│   └── src/
│       ├── App.jsx
│       ├── lib/chain.js
│       ├── contracts/DiplomaRegistry.json   (généré au déploiement)
│       └── pages/{Institution,Student,Verify,History,Admin}.jsx
├── samples/          (PDF de démonstration)
├── docs/RAPPORT.md
├── hardhat.config.js
├── .env.example
└── README.md
```

## Annexe B — Commandes

```bash
npm install && npm install --prefix frontend
npm test                 # tests
npm run coverage         # couverture
npm run gas              # consommation de gas
npm run node             # blockchain locale
npm run deploy:local     # déploiement local
npm run server           # stockage off-chain
npm run frontend         # dApp sur http://localhost:5173
npm run deploy:sepolia   # déploiement testnet
```
