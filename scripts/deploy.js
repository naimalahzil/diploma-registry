// Déploie DiplomaRegistry et exporte l'adresse + ABI pour la dApp.
const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const { ethers, network } = hre;
  const signers = await ethers.getSigners();
  const admin = signers[0];
  console.log(`Réseau : ${network.name} | Admin : ${admin.address}`);

  const Registry = await ethers.getContractFactory("DiplomaRegistry");
  const registry = await Registry.deploy(admin.address);
  await registry.waitForDeployment();
  const address = await registry.getAddress();
  console.log(`DiplomaRegistry déployé à : ${address}`);

  // Émetteur initial : variable d'environnement, ou (en local) le compte #1 de Hardhat.
  let issuer = process.env.INITIAL_ISSUER;
  if (!issuer && network.name !== "sepolia" && signers[1]) issuer = signers[1].address;
  if (issuer) {
    await (await registry.addIssuer(issuer)).wait();
    console.log(`Émetteur autorisé : ${issuer}`);
  }

  // Export pour le frontend
  const artifact = await hre.artifacts.readArtifact("DiplomaRegistry");
  const deployment = await registry.deploymentTransaction();
  const out = {
    address,
    chainId: Number(network.config.chainId),
    network: network.name,
    deployBlock: deployment ? (await deployment.wait()).blockNumber : 0,
    abi: artifact.abi,
  };
  const target = path.join(__dirname, "..", "frontend", "src", "contracts", "DiplomaRegistry.json");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(out, null, 2));
  console.log(`ABI + adresse exportées vers ${path.relative(process.cwd(), target)}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
