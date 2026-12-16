const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

const Status = { None: 0n, Valid: 1n, Revoked: 2n };
const Reason = { None: 0, Error: 1, Fraud: 2, Plagiarism: 3, Other: 4 };

// Empreinte SHA-256 d'un "PDF" factice (comme le fait la dApp côté client)
const pdfHash = (content) => ethers.sha256(ethers.toUtf8Bytes(content));

describe("DiplomaRegistry", function () {
  async function deployFixture() {
    const [admin, issuer, issuer2, student, student2, stranger] = await ethers.getSigners();
    const Registry = await ethers.getContractFactory("DiplomaRegistry");
    const registry = await Registry.deploy(admin.address);
    await registry.addIssuer(issuer.address);
    await registry.addIssuer(issuer2.address);
    const ISSUER_ROLE = await registry.ISSUER_ROLE();
    const ADMIN_ROLE = await registry.DEFAULT_ADMIN_ROLE();
    return { registry, admin, issuer, issuer2, student, student2, stranger, ISSUER_ROLE, ADMIN_ROLE };
  }

  async function issuedFixture() {
    const ctx = await deployFixture();
    const hash = pdfHash("diplome-ingenieur-alice.pdf");
    await ctx.registry.connect(ctx.issuer).issueDiploma(ctx.student.address, hash, "http://localhost:4000/metadata/a");
    return { ...ctx, hash, id: 1n };
  }

  // ------------------------------------------------------------------
  describe("Déploiement", function () {
    it("attribue le rôle admin au déployeur", async function () {
      const { registry, admin, ADMIN_ROLE } = await loadFixture(deployFixture);
      expect(await registry.hasRole(ADMIN_ROLE, admin.address)).to.equal(true);
      expect(await registry.nextDiplomaId()).to.equal(1n);
      expect(await registry.totalDiplomas()).to.equal(0n);
    });

    it("refuse un admin à l'adresse zéro", async function () {
      const Registry = await ethers.getContractFactory("DiplomaRegistry");
      await expect(Registry.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(Registry, "ZeroAddress");
    });
  });

  // ------------------------------------------------------------------
  describe("Gestion des émetteurs (F4)", function () {
    it("l'admin ajoute et retire un émetteur", async function () {
      const { registry, stranger, ISSUER_ROLE, admin } = await loadFixture(deployFixture);
      await expect(registry.addIssuer(stranger.address))
        .to.emit(registry, "RoleGranted")
        .withArgs(ISSUER_ROLE, stranger.address, admin.address);
      expect(await registry.isIssuer(stranger.address)).to.equal(true);

      await expect(registry.removeIssuer(stranger.address)).to.emit(registry, "RoleRevoked");
      expect(await registry.isIssuer(stranger.address)).to.equal(false);
    });

    it("refuse d'ajouter l'adresse zéro", async function () {
      const { registry } = await loadFixture(deployFixture);
      await expect(registry.addIssuer(ethers.ZeroAddress)).to.be.revertedWithCustomError(registry, "ZeroAddress");
    });

    it("un non-admin ne peut pas ajouter / retirer d'émetteur", async function () {
      const { registry, stranger, issuer, ADMIN_ROLE } = await loadFixture(deployFixture);
      await expect(registry.connect(stranger).addIssuer(stranger.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(stranger.address, ADMIN_ROLE);
      await expect(registry.connect(issuer).removeIssuer(issuer.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });

    it("un émetteur ne peut pas s'auto-promouvoir via grantRole", async function () {
      const { registry, issuer, stranger, ISSUER_ROLE } = await loadFixture(deployFixture);
      await expect(registry.connect(issuer).grantRole(ISSUER_ROLE, stranger.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });
  });

  // ------------------------------------------------------------------
  describe("Émission (F1, F5)", function () {
    it("émet un diplôme et l'événement DiplomaIssued", async function () {
      const { registry, issuer, student } = await loadFixture(deployFixture);
      const hash = pdfHash("pdf-1");
      await expect(registry.connect(issuer).issueDiploma(student.address, hash, "ipfs://meta1"))
        .to.emit(registry, "DiplomaIssued")
        .withArgs(1n, student.address, issuer.address, hash, "ipfs://meta1", anyValue);

      const d = await registry.getDiploma(1n);
      expect(d.diplomaHash).to.equal(hash);
      expect(d.issuer).to.equal(issuer.address);
      expect(d.student).to.equal(student.address);
      expect(d.status).to.equal(Status.Valid);
      expect(d.revokedAt).to.equal(0n);
      expect(await registry.diplomaIdByHash(hash)).to.equal(1n);
      expect(await registry.getStudentDiplomas(student.address)).to.deep.equal([1n]);
      expect(await registry.totalDiplomas()).to.equal(1n);
    });

    it("incrémente les identifiants", async function () {
      const { registry, issuer, student } = await loadFixture(deployFixture);
      await registry.connect(issuer).issueDiploma(student.address, pdfHash("a"), "");
      await registry.connect(issuer).issueDiploma(student.address, pdfHash("b"), "");
      expect(await registry.getStudentDiplomas(student.address)).to.deep.equal([1n, 2n]);
    });

    it("refuse un appelant non autorisé", async function () {
      const { registry, stranger, student, ISSUER_ROLE } = await loadFixture(deployFixture);
      await expect(registry.connect(stranger).issueDiploma(student.address, pdfHash("x"), ""))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(stranger.address, ISSUER_ROLE);
    });

    it("l'admin seul (sans ISSUER_ROLE) ne peut pas émettre", async function () {
      const { registry, admin, student } = await loadFixture(deployFixture);
      await expect(registry.connect(admin).issueDiploma(student.address, pdfHash("x"), ""))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });

    it("refuse l'étudiant à l'adresse zéro", async function () {
      const { registry, issuer } = await loadFixture(deployFixture);
      await expect(registry.connect(issuer).issueDiploma(ethers.ZeroAddress, pdfHash("x"), ""))
        .to.be.revertedWithCustomError(registry, "ZeroAddress");
    });

    it("refuse un hash vide", async function () {
      const { registry, issuer, student } = await loadFixture(deployFixture);
      await expect(registry.connect(issuer).issueDiploma(student.address, ethers.ZeroHash, ""))
        .to.be.revertedWithCustomError(registry, "EmptyHash");
    });

    it("refuse la double émission du même PDF (même émetteur ou autre)", async function () {
      const { registry, issuer2, student, hash } = await loadFixture(issuedFixture);
      await expect(registry.connect(issuer2).issueDiploma(student.address, hash, ""))
        .to.be.revertedWithCustomError(registry, "HashAlreadyRegistered")
        .withArgs(hash, 1n);
    });

    it("un émetteur retiré ne peut plus émettre", async function () {
      const { registry, issuer, student } = await loadFixture(deployFixture);
      await registry.removeIssuer(issuer.address);
      await expect(registry.connect(issuer).issueDiploma(student.address, pdfHash("x"), ""))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });
  });

  // ------------------------------------------------------------------
  describe("Émission par lot (F4)", function () {
    it("émet un lot et renvoie le premier id", async function () {
      const { registry, issuer, student, student2 } = await loadFixture(deployFixture);
      const hashes = [pdfHash("l1"), pdfHash("l2")];
      const firstId = await registry
        .connect(issuer)
        .issueDiplomaBatch.staticCall([student.address, student2.address], hashes, ["u1", "u2"]);
      expect(firstId).to.equal(1n);
      await expect(registry.connect(issuer).issueDiplomaBatch([student.address, student2.address], hashes, ["u1", "u2"]))
        .to.emit(registry, "DiplomaIssued")
        .withArgs(2n, student2.address, issuer.address, hashes[1], "u2", anyValue);
      expect(await registry.totalDiplomas()).to.equal(2n);
    });

    it("refuse un lot vide", async function () {
      const { registry, issuer } = await loadFixture(deployFixture);
      await expect(registry.connect(issuer).issueDiplomaBatch([], [], [])).to.be.revertedWithCustomError(
        registry,
        "InvalidBatch"
      );
    });

    it("refuse des tableaux de tailles différentes", async function () {
      const { registry, issuer, student } = await loadFixture(deployFixture);
      await expect(
        registry.connect(issuer).issueDiplomaBatch([student.address], [pdfHash("a"), pdfHash("b")], ["u"])
      ).to.be.revertedWithCustomError(registry, "InvalidBatch");
      await expect(
        registry.connect(issuer).issueDiplomaBatch([student.address], [pdfHash("a")], ["u", "v"])
      ).to.be.revertedWithCustomError(registry, "InvalidBatch");
    });

    it("refuse un lot dépassant MAX_BATCH_SIZE", async function () {
      const { registry, issuer, student } = await loadFixture(deployFixture);
      const n = Number(await registry.MAX_BATCH_SIZE()) + 1;
      const students = Array(n).fill(student.address);
      const hashes = Array.from({ length: n }, (_, i) => pdfHash("h" + i));
      const uris = Array(n).fill("");
      await expect(registry.connect(issuer).issueDiplomaBatch(students, hashes, uris)).to.be.revertedWithCustomError(
        registry,
        "InvalidBatch"
      );
    });

    it("le lot est atomique : un doublon annule tout le lot", async function () {
      const { registry, issuer, student } = await loadFixture(deployFixture);
      const h = pdfHash("dup");
      await expect(
        registry.connect(issuer).issueDiplomaBatch([student.address, student.address], [h, h], ["", ""])
      ).to.be.revertedWithCustomError(registry, "HashAlreadyRegistered");
      expect(await registry.totalDiplomas()).to.equal(0n);
    });

    it("refuse un non-émetteur", async function () {
      const { registry, stranger, student } = await loadFixture(deployFixture);
      await expect(
        registry.connect(stranger).issueDiplomaBatch([student.address], [pdfHash("a")], [""])
      ).to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });
  });

  // ------------------------------------------------------------------
  describe("Révocation (F2, F5)", function () {
    it("l'émetteur révoque son diplôme avec un motif", async function () {
      const { registry, issuer, id, hash } = await loadFixture(issuedFixture);
      await expect(registry.connect(issuer).revokeDiploma(id, Reason.Fraud))
        .to.emit(registry, "DiplomaRevoked")
        .withArgs(id, issuer.address, Reason.Fraud, anyValue);
      const d = await registry.getDiploma(id);
      expect(d.status).to.equal(Status.Revoked);
      expect(d.reason).to.equal(BigInt(Reason.Fraud));
      expect(d.revokedAt).to.be.greaterThan(0n);

      const r = await registry.verify(id, hash);
      expect(r.valid).to.equal(false);
      expect(r.hashMatches).to.equal(true);
      expect(r.status).to.equal(Status.Revoked);
    });

    it("l'admin peut révoquer n'importe quel diplôme", async function () {
      const { registry, admin, id } = await loadFixture(issuedFixture);
      await expect(registry.connect(admin).revokeDiploma(id, Reason.Plagiarism))
        .to.emit(registry, "DiplomaRevoked")
        .withArgs(id, admin.address, Reason.Plagiarism, anyValue);
    });

    it("une autre institution ne peut pas révoquer", async function () {
      const { registry, issuer2, id } = await loadFixture(issuedFixture);
      await expect(registry.connect(issuer2).revokeDiploma(id, Reason.Error))
        .to.be.revertedWithCustomError(registry, "NotDiplomaIssuer")
        .withArgs(id, issuer2.address);
    });

    it("un inconnu ne peut pas révoquer", async function () {
      const { registry, stranger, id } = await loadFixture(issuedFixture);
      await expect(registry.connect(stranger).revokeDiploma(id, Reason.Error)).to.be.revertedWithCustomError(
        registry,
        "NotDiplomaIssuer"
      );
    });

    it("un émetteur retiré ne peut plus révoquer ses anciens diplômes", async function () {
      const { registry, issuer, id } = await loadFixture(issuedFixture);
      await registry.removeIssuer(issuer.address);
      await expect(registry.connect(issuer).revokeDiploma(id, Reason.Error)).to.be.revertedWithCustomError(
        registry,
        "NotDiplomaIssuer"
      );
    });

    it("refuse un motif vide", async function () {
      const { registry, issuer, id } = await loadFixture(issuedFixture);
      await expect(registry.connect(issuer).revokeDiploma(id, Reason.None)).to.be.revertedWithCustomError(
        registry,
        "InvalidReason"
      );
    });

    it("refuse un motif hors énumération", async function () {
      const { registry, issuer, id } = await loadFixture(issuedFixture);
      await expect(registry.connect(issuer).revokeDiploma(id, 9)).to.be.reverted;
    });

    it("refuse un diplôme inexistant", async function () {
      const { registry, issuer } = await loadFixture(issuedFixture);
      await expect(registry.connect(issuer).revokeDiploma(42n, Reason.Error))
        .to.be.revertedWithCustomError(registry, "DiplomaNotFound")
        .withArgs(42n);
    });

    it("refuse une double révocation", async function () {
      const { registry, issuer, id } = await loadFixture(issuedFixture);
      await registry.connect(issuer).revokeDiploma(id, Reason.Error);
      await expect(registry.connect(issuer).revokeDiploma(id, Reason.Fraud))
        .to.be.revertedWithCustomError(registry, "AlreadyRevoked")
        .withArgs(id);
    });
  });

  // ------------------------------------------------------------------
  describe("Vérification (F3)", function () {
    it("diplôme authentique => valide", async function () {
      const { registry, issuer, student, id, hash } = await loadFixture(issuedFixture);
      const r = await registry.verify(id, hash);
      expect(r.valid).to.equal(true);
      expect(r.hashMatches).to.equal(true);
      expect(r.status).to.equal(Status.Valid);
      expect(r.issuer).to.equal(issuer.address);
      expect(r.student).to.equal(student.address);
      expect(r.issuedAt).to.be.greaterThan(0n);
      expect(r.issuerCompromised).to.equal(false);
    });

    it("PDF modifié (hash différent) => invalide", async function () {
      const { registry, id } = await loadFixture(issuedFixture);
      const r = await registry.verify(id, pdfHash("pdf falsifié"));
      expect(r.valid).to.equal(false);
      expect(r.hashMatches).to.equal(false);
      expect(r.status).to.equal(Status.Valid);
    });

    it("id inexistant => invalide, statut None", async function () {
      const { registry, hash } = await loadFixture(issuedFixture);
      const r = await registry.verify(999n, hash);
      expect(r.valid).to.equal(false);
      expect(r.status).to.equal(Status.None);
      expect(r.issuer).to.equal(ethers.ZeroAddress);
    });

    it("verifyByHash retrouve l'id à partir du seul PDF", async function () {
      const { registry, hash } = await loadFixture(issuedFixture);
      const [id, r] = await registry.verifyByHash(hash);
      expect(id).to.equal(1n);
      expect(r.valid).to.equal(true);
    });

    it("verifyByHash sur un PDF inconnu => id 0, invalide", async function () {
      const { registry } = await loadFixture(issuedFixture);
      const [id, r] = await registry.verifyByHash(pdfHash("inconnu"));
      expect(id).to.equal(0n);
      expect(r.valid).to.equal(false);
    });

    it("la vérification fonctionne sans wallet (appel par un compte quelconque)", async function () {
      const { registry, stranger, id, hash } = await loadFixture(issuedFixture);
      const r = await registry.connect(stranger).verify(id, hash);
      expect(r.valid).to.equal(true);
    });

    it("un diplôme reste valide après le simple retrait (non compromis) de l'émetteur", async function () {
      const { registry, issuer, id, hash } = await loadFixture(issuedFixture);
      await registry.removeIssuer(issuer.address);
      expect((await registry.verify(id, hash)).valid).to.equal(true);
    });

    it("getDiploma revert sur un id inexistant", async function () {
      const { registry } = await loadFixture(deployFixture);
      await expect(registry.getDiploma(5n)).to.be.revertedWithCustomError(registry, "DiplomaNotFound");
    });
  });

  // ------------------------------------------------------------------
  describe("Clé compromise (rotation)", function () {
    it("invalide les diplômes émis après la date de compromission, garde les anciens", async function () {
      const { registry, admin, issuer, student, id: oldId, hash: oldHash } = await loadFixture(issuedFixture);

      await time.increase(3600);
      const since = BigInt(await time.latest()) + 1n;
      await time.setNextBlockTimestamp(since);
      const fakeHash = pdfHash("diplome frauduleux émis par le voleur");
      await registry.connect(issuer).issueDiploma(student.address, fakeHash, "");

      await expect(registry.connect(admin).reportCompromisedIssuer(issuer.address, since))
        .to.emit(registry, "IssuerCompromised")
        .withArgs(issuer.address, since);

      expect(await registry.isIssuer(issuer.address)).to.equal(false);
      expect((await registry.verify(oldId, oldHash)).valid).to.equal(true);

      const r = await registry.verify(2n, fakeHash);
      expect(r.valid).to.equal(false);
      expect(r.issuerCompromised).to.equal(true);

      // Le voleur ne peut plus émettre
      await expect(registry.connect(issuer).issueDiploma(student.address, pdfHash("autre"), ""))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });

    it("rotation : la nouvelle clé de l'institution peut émettre", async function () {
      const { registry, issuer, stranger: newKey, student } = await loadFixture(issuedFixture);
      await registry.reportCompromisedIssuer(issuer.address, await time.latest());
      await registry.addIssuer(newKey.address);
      await expect(registry.connect(newKey).issueDiploma(student.address, pdfHash("réémis"), "")).to.emit(
        registry,
        "DiplomaIssued"
      );
    });

    it("refuse adresse zéro, date nulle ou future", async function () {
      const { registry, issuer } = await loadFixture(deployFixture);
      await expect(registry.reportCompromisedIssuer(ethers.ZeroAddress, 1)).to.be.revertedWithCustomError(
        registry,
        "ZeroAddress"
      );
      await expect(registry.reportCompromisedIssuer(issuer.address, 0)).to.be.revertedWithCustomError(
        registry,
        "InvalidTimestamp"
      );
      const future = BigInt(await time.latest()) + 10_000n;
      await expect(registry.reportCompromisedIssuer(issuer.address, future)).to.be.revertedWithCustomError(
        registry,
        "InvalidTimestamp"
      );
    });

    it("seul l'admin peut déclarer une compromission", async function () {
      const { registry, issuer2, issuer } = await loadFixture(deployFixture);
      await expect(
        registry.connect(issuer2).reportCompromisedIssuer(issuer.address, 1)
      ).to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });
  });

  // ------------------------------------------------------------------
  describe("Pause d'urgence", function () {
    it("bloque émission et révocation mais pas la vérification", async function () {
      const { registry, issuer, student, id, hash } = await loadFixture(issuedFixture);
      await registry.pause();
      await expect(registry.connect(issuer).issueDiploma(student.address, pdfHash("p"), "")).to.be.revertedWithCustomError(
        registry,
        "EnforcedPause"
      );
      await expect(
        registry.connect(issuer).issueDiplomaBatch([student.address], [pdfHash("p")], [""])
      ).to.be.revertedWithCustomError(registry, "EnforcedPause");
      await expect(registry.connect(issuer).revokeDiploma(id, Reason.Error)).to.be.revertedWithCustomError(
        registry,
        "EnforcedPause"
      );
      expect((await registry.verify(id, hash)).valid).to.equal(true);

      await registry.unpause();
      await expect(registry.connect(issuer).issueDiploma(student.address, pdfHash("p"), "")).to.emit(
        registry,
        "DiplomaIssued"
      );
    });

    it("seul l'admin peut mettre en pause / reprendre", async function () {
      const { registry, stranger } = await loadFixture(deployFixture);
      await expect(registry.connect(stranger).pause()).to.be.revertedWithCustomError(
        registry,
        "AccessControlUnauthorizedAccount"
      );
      await registry.pause();
      await expect(registry.connect(stranger).unpause()).to.be.revertedWithCustomError(
        registry,
        "AccessControlUnauthorizedAccount"
      );
    });
  });

  // ------------------------------------------------------------------
  describe("Confidentialité (RGPD)", function () {
    it("aucune donnée personnelle n'est stockée : seul le hash et l'URI d'événement transitent", async function () {
      const { registry, id } = await loadFixture(issuedFixture);
      const d = await registry.getDiploma(id);
      // La structure ne contient que des champs techniques
      expect(Object.keys(d.toObject())).to.deep.equal([
        "diplomaHash",
        "issuer",
        "issuedAt",
        "status",
        "reason",
        "student",
        "revokedAt",
      ]);
    });
  });
});
