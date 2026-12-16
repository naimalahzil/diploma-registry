// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title  DiplomaRegistry
 * @notice Registre d'ancrage et de vérification de diplômes.
 *
 * Principe RGPD : AUCUNE donnée personnelle en clair on-chain.
 *   - on-chain  : empreinte SHA-256 du PDF, adresse de l'émetteur, adresse
 *                 (pseudonyme) de l'étudiant, dates, statut, motif de révocation.
 *   - off-chain : le PDF et les métadonnées (nom, intitulé, année, mention),
 *                 référencés par `metadataURI` (émis uniquement dans l'événement).
 *
 * Rôles (OpenZeppelin AccessControl) :
 *   - DEFAULT_ADMIN_ROLE : administrateur (ajoute / retire les émetteurs).
 *   - ISSUER_ROLE        : institutions autorisées à émettre / révoquer.
 */
contract DiplomaRegistry is AccessControl, Pausable {
    // ------------------------------------------------------------------
    // Types
    // ------------------------------------------------------------------

    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    /// Taille maximale d'un lot (protection contre les transactions hors limite de gas).
    uint256 public constant MAX_BATCH_SIZE = 50;

    enum Status {
        None, // 0 : diplôme inexistant
        Valid, // 1 : émis et valide
        Revoked // 2 : révoqué
    }

    enum RevocationReason {
        None, // 0
        Error, // 1 : erreur de saisie (un nouveau diplôme corrigé est généralement réémis)
        Fraud, // 2 : fraude
        Plagiarism, // 3 : plagiat
        Other // 4
    }

    /**
     * Stockage optimisé (3 slots de 32 octets) :
     *   slot 0 : diplomaHash (32)
     *   slot 1 : issuer (20) + issuedAt (8) + status (1) + reason (1)
     *   slot 2 : student (20) + revokedAt (8)
     */
    struct Diploma {
        bytes32 diplomaHash;
        address issuer;
        uint64 issuedAt;
        Status status;
        RevocationReason reason;
        address student;
        uint64 revokedAt;
    }

    // ------------------------------------------------------------------
    // Stockage
    // ------------------------------------------------------------------

    /// Prochain identifiant (commence à 1 : l'id 0 signifie "inexistant").
    uint256 public nextDiplomaId = 1;

    mapping(uint256 => Diploma) private _diplomas;

    /// Empreinte -> id (empêche la double émission et permet la vérification par PDF seul).
    mapping(bytes32 => uint256) public diplomaIdByHash;

    /// Étudiant -> liste de ses diplômes.
    mapping(address => uint256[]) private _studentDiplomas;

    /// Émetteur compromis -> date à partir de laquelle ses émissions ne sont plus fiables.
    mapping(address => uint64) public compromisedSince;

    // ------------------------------------------------------------------
    // Événements
    // ------------------------------------------------------------------

    event DiplomaIssued(
        uint256 indexed diplomaId,
        address indexed student,
        address indexed issuer,
        bytes32 diplomaHash,
        string metadataURI,
        uint64 issuedAt
    );

    event DiplomaRevoked(
        uint256 indexed diplomaId,
        address indexed revokedBy,
        RevocationReason reason,
        uint64 revokedAt
    );

    event IssuerCompromised(address indexed issuer, uint64 since);

    // ------------------------------------------------------------------
    // Erreurs personnalisées (moins coûteuses en gas que les chaînes)
    // ------------------------------------------------------------------

    error ZeroAddress();
    error EmptyHash();
    error HashAlreadyRegistered(bytes32 diplomaHash, uint256 existingId);
    error DiplomaNotFound(uint256 diplomaId);
    error AlreadyRevoked(uint256 diplomaId);
    error InvalidReason();
    error NotDiplomaIssuer(uint256 diplomaId, address caller);
    error InvalidBatch();
    error InvalidTimestamp();

    // ------------------------------------------------------------------
    // Constructeur
    // ------------------------------------------------------------------

    constructor(address admin) {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ------------------------------------------------------------------
    // Administration
    // ------------------------------------------------------------------

    function addIssuer(address issuer) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (issuer == address(0)) revert ZeroAddress();
        _grantRole(ISSUER_ROLE, issuer);
    }

    function removeIssuer(address issuer) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _revokeRole(ISSUER_ROLE, issuer);
    }

    /**
     * @notice Procédure en cas de vol de clé d'une institution.
     *         Retire le rôle et invalide toutes les émissions faites à partir de `since`
     *         (date estimée de la compromission). Les diplômes antérieurs restent valides.
     */
    function reportCompromisedIssuer(address issuer, uint64 since) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (issuer == address(0)) revert ZeroAddress();
        if (since == 0 || since > block.timestamp) revert InvalidTimestamp();
        compromisedSince[issuer] = since;
        _revokeRole(ISSUER_ROLE, issuer);
        emit IssuerCompromised(issuer, since);
    }

    /// Arrêt d'urgence des émissions / révocations (la vérification reste disponible).
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ------------------------------------------------------------------
    // F1 / F4 : émission
    // ------------------------------------------------------------------

    function issueDiploma(address student, bytes32 diplomaHash, string calldata metadataURI)
        external
        onlyRole(ISSUER_ROLE)
        whenNotPaused
        returns (uint256 diplomaId)
    {
        diplomaId = _issue(student, diplomaHash, metadataURI);
    }

    /// Émission par lot (ex. une promotion entière), limitée à MAX_BATCH_SIZE.
    function issueDiplomaBatch(
        address[] calldata students,
        bytes32[] calldata diplomaHashes,
        string[] calldata metadataURIs
    ) external onlyRole(ISSUER_ROLE) whenNotPaused returns (uint256 firstId) {
        uint256 n = students.length;
        if (n == 0 || n > MAX_BATCH_SIZE || n != diplomaHashes.length || n != metadataURIs.length) {
            revert InvalidBatch();
        }
        firstId = nextDiplomaId;
        for (uint256 i; i < n; ) {
            _issue(students[i], diplomaHashes[i], metadataURIs[i]);
            unchecked {
                ++i;
            }
        }
    }

    function _issue(address student, bytes32 diplomaHash, string calldata metadataURI)
        private
        returns (uint256 diplomaId)
    {
        // Checks
        if (student == address(0)) revert ZeroAddress();
        if (diplomaHash == bytes32(0)) revert EmptyHash();
        uint256 existing = diplomaIdByHash[diplomaHash];
        if (existing != 0) revert HashAlreadyRegistered(diplomaHash, existing);

        // Effects (aucune interaction externe : pas de risque de réentrance)
        diplomaId = nextDiplomaId++;
        uint64 nowTs = uint64(block.timestamp);
        _diplomas[diplomaId] = Diploma({
            diplomaHash: diplomaHash,
            issuer: msg.sender,
            issuedAt: nowTs,
            status: Status.Valid,
            reason: RevocationReason.None,
            student: student,
            revokedAt: 0
        });
        diplomaIdByHash[diplomaHash] = diplomaId;
        _studentDiplomas[student].push(diplomaId);

        emit DiplomaIssued(diplomaId, student, msg.sender, diplomaHash, metadataURI, nowTs);
    }

    // ------------------------------------------------------------------
    // F2 : révocation
    // ------------------------------------------------------------------

    /**
     * @notice Révoque un diplôme. Autorisé pour l'institution émettrice (si elle a
     *         toujours le rôle ISSUER) ou pour l'administrateur.
     */
    function revokeDiploma(uint256 diplomaId, RevocationReason reason) external whenNotPaused {
        Diploma storage d = _diplomas[diplomaId];

        // Checks
        if (d.status == Status.None) revert DiplomaNotFound(diplomaId);
        if (d.status == Status.Revoked) revert AlreadyRevoked(diplomaId);
        if (reason == RevocationReason.None) revert InvalidReason();
        bool isAdmin = hasRole(DEFAULT_ADMIN_ROLE, msg.sender);
        bool isOwnIssuer = d.issuer == msg.sender && hasRole(ISSUER_ROLE, msg.sender);
        if (!isAdmin && !isOwnIssuer) revert NotDiplomaIssuer(diplomaId, msg.sender);

        // Effects
        uint64 nowTs = uint64(block.timestamp);
        d.status = Status.Revoked;
        d.reason = reason;
        d.revokedAt = nowTs;

        emit DiplomaRevoked(diplomaId, msg.sender, reason, nowTs);
    }

    // ------------------------------------------------------------------
    // F3 : vérification (lecture seule, gratuite, sans wallet)
    // ------------------------------------------------------------------

    struct VerificationResult {
        bool valid; // vrai seulement si existe + hash correspond + non révoqué + émetteur non compromis
        bool hashMatches;
        Status status;
        address issuer;
        address student;
        uint64 issuedAt;
        uint64 revokedAt;
        RevocationReason reason;
        bool issuerCompromised;
    }

    function verify(uint256 diplomaId, bytes32 diplomaHash) public view returns (VerificationResult memory r) {
        Diploma storage d = _diplomas[diplomaId];
        r.status = d.status;
        if (d.status == Status.None) return r; // valid = false

        r.issuer = d.issuer;
        r.student = d.student;
        r.issuedAt = d.issuedAt;
        r.revokedAt = d.revokedAt;
        r.reason = d.reason;
        r.hashMatches = d.diplomaHash == diplomaHash;

        uint64 since = compromisedSince[d.issuer];
        r.issuerCompromised = since != 0 && d.issuedAt >= since;

        r.valid = r.hashMatches && d.status == Status.Valid && !r.issuerCompromised;
    }

    /// Vérification à partir du seul PDF (l'id est retrouvé grâce à l'empreinte).
    function verifyByHash(bytes32 diplomaHash) external view returns (uint256 diplomaId, VerificationResult memory r) {
        diplomaId = diplomaIdByHash[diplomaHash];
        r = verify(diplomaId, diplomaHash);
    }

    // ------------------------------------------------------------------
    // Lectures
    // ------------------------------------------------------------------

    function getDiploma(uint256 diplomaId) external view returns (Diploma memory) {
        Diploma memory d = _diplomas[diplomaId];
        if (d.status == Status.None) revert DiplomaNotFound(diplomaId);
        return d;
    }

    function getStudentDiplomas(address student) external view returns (uint256[] memory) {
        return _studentDiplomas[student];
    }

    function totalDiplomas() external view returns (uint256) {
        return nextDiplomaId - 1;
    }

    function isIssuer(address account) external view returns (bool) {
        return hasRole(ISSUER_ROLE, account);
    }
}
