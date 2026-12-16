# Préparation à la soutenance — questions probables et réponses

**Pourquoi ne pas mettre le PDF ou le nom sur la blockchain ?**
Blockchain publique + immuable : impossible d'effacer (RGPD art. 17) et coût énorme (~20 000 gas / 32 octets).
On ne met que le hash SHA-256 du PDF. Le nom n'est même pas haché on-chain : un hash de nom se casse par dictionnaire.

**Pourquoi le hash prouve-t-il que le PDF n'a pas été modifié ?**
Résistance à la seconde pré-image : impossible de fabriquer un autre PDF avec le même hash. Effet avalanche :
changer « Bien » en « Très bien » donne un hash totalement différent (démo avec `diplome_alice_FALSIFIE.pdf`).

**Qui peut émettre ? Comment c'est vérifié ?**
`onlyRole(ISSUER_ROLE)` d'OpenZeppelin. L'émetteur stocké est `msg.sender`, garanti par la signature ECDSA de la transaction.

**Pourquoi AccessControl et pas Ownable ?**
Plusieurs rôles (admin, institutions) et plusieurs institutions. Ownable = un seul propriétaire.

**L'admin peut-il émettre ?**
Non, pas sans s'attribuer `ISSUER_ROLE`, ce qui émet un événement public `RoleGranted` (séparation des privilèges).

**Votre contrat est-il vulnérable à la réentrance ?**
Non : aucun appel externe, aucun transfert d'ether, aucune fonction `payable`. On applique quand même
checks → effects → événement. Si on ajoutait des paiements, on ajouterait `ReentrancyGuard`.

**Que se passe-t-il si la clé d'une école est volée ?**
`reportCompromisedIssuer(clé, date)` : retire le rôle + invalide tous les diplômes émis par cette clé
**après** la date ; les anciens restent valides. Puis `addIssuer(nouvelleClé)` = rotation. `pause()` en urgence.

**Différence removeIssuer / reportCompromisedIssuer ?**
`removeIssuer` (fin de partenariat) : les anciens diplômes restent valides. Compromission : invalidation rétroactive depuis une date.

**Erreur de saisie vs fraude ?**
Les deux révoquent ; le motif est public. Erreur → l'école réémet un diplôme corrigé. Fraude/plagiat → définitif.
Pas de « dé-révocation » (sinon un voleur de clé pourrait réhabiliter un faux).

**Comment le vérificateur vérifie sans wallet ?**
Appels `view` via un `JsonRpcProvider` : lecture gratuite, pas de signature, pas de transaction.

**Pourquoi metadataURI n'est pas stockée dans la structure ?**
Gas : une chaîne en storage coûte plusieurs slots (~40–60k gas) ; dans un événement ~8 gas/octet. La dApp la relit via les logs.

**Optimisations gas ?**
Struct empaquetée en 3 slots, erreurs personnalisées, `calldata`, pointeur `storage`, `unchecked ++i`, lot d'émission, `uint64` pour les dates.

**Pourquoi des ids à partir de 1 ?**
0 = « n'existe pas » ; `diplomaIdByHash[h] != 0` sert de test d'existence.

**Pourquoi limiter les lots à 50 ?**
Éviter de dépasser la limite de gas du bloc (DoS) ; le lot est atomique (un doublon annule tout).

**Droit à l'effacement ?**
On supprime PDF + JSON off-chain (`DELETE /diplomas/:hash`). Le hash restant on-chain n'est plus reliable à personne.
Le diplômé garde son PDF et peut toujours le faire vérifier.

**Limites ?**
Serveur centralisé non authentifié, vérification liée aux octets exacts du PDF, admin = clé unique (→ multisig), historique lent sans indexeur.

**Couverture ?**
44 tests, 100 % statements / branches / fonctions / lignes (`npm run coverage`). Chaque revert est testé.
