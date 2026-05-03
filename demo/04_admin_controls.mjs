import hre from "hardhat";
import { openInteractiveSession, printBanner, printStep, printSuccess, printWarning, printValue, writeDemoState } from "./helpers/interactive.mjs";
import { deployCoreSystem, printFactorySnapshot, summarizeError, tryTx } from "./helpers/system-helpers.mjs";

async function main() {
  const cli = openInteractiveSession();

  try {
    // Deploy and inspect base system
    printBanner("Stage 4: Admin controls and access restrictions");
    await cli.waitForEnter("Press Enter to deploy a fresh demo system");
    const { deployer, creator, outsider, appealManager, campaignImplementation, factory } = await deployCoreSystem();

    printValue("Owner", deployer.address);
    printValue("Creator", creator.address);
    printValue("Outsider", outsider.address);
    printValue("Factory", await factory.getAddress());
    printValue("Current FraudAppealManager", await appealManager.getAddress());
    printValue("Current Campaign Implementation", await campaignImplementation.getAddress());
    await printFactorySnapshot(factory, "Factory Snapshot Before Admin Actions");

    // Prepare replacements
    printStep("Deploy replacement contracts");
    await cli.waitForEnter("Press Enter to deploy replacement contracts for admin updates");
    const FraudAppealManager = await hre.ethers.getContractFactory("FraudAppealManager");
    const replacementAppealManager = await hre.upgrades.deployProxy(FraudAppealManager, [], { kind: "uups" });
    const Campaign = await hre.ethers.getContractFactory("Campaign");
    const replacementCampaignImplementation = await Campaign.deploy();
    await replacementCampaignImplementation.waitForDeployment();

    printValue("Replacement AppealManager", await replacementAppealManager.getAddress());
    printValue("Replacement Campaign Implementation", await replacementCampaignImplementation.getAddress());

    // Unauthorized calls should revert
    printBanner("Unauthorized admin actions");
    printStep("Outsider attempts to setFraudAppealManager");
    await cli.waitForEnter("Press Enter to let outsider attempt setFraudAppealManager");
    const unauthorizedAppealUpdate = await tryTx(factory.connect(outsider).setFraudAppealManager(await replacementAppealManager.getAddress()));
    if (unauthorizedAppealUpdate.ok) {
      printWarning("Unexpected success: outsider changed FraudAppealManager.");
    } else {
      printValue("Expected revert", summarizeError(unauthorizedAppealUpdate.error));
    }

    printStep("Outsider attempts to setCampaignImplementation");
    await cli.waitForEnter("Press Enter to let outsider attempt setCampaignImplementation");
    const unauthorizedImplementationUpdate = await tryTx(factory.connect(outsider).setCampaignImplementation(await replacementCampaignImplementation.getAddress()));
    if (unauthorizedImplementationUpdate.ok) {
      printWarning("Unexpected success: outsider changed Campaign implementation.");
    } else {
      printValue("Expected revert", summarizeError(unauthorizedImplementationUpdate.error));
    }

    // Owner updates should pass
    printBanner("Owner-administered updates");
    printStep("Owner updates fraudAppealManager");
    await cli.waitForEnter("Press Enter for owner to update FraudAppealManager");
    const previousAppealManager = await factory.fraudAppealManager();
    await (await factory.connect(deployer).setFraudAppealManager(await replacementAppealManager.getAddress())).wait();
    printValue("FraudAppealManager before", previousAppealManager);
    printValue("FraudAppealManager after", await factory.fraudAppealManager());
    await printFactorySnapshot(factory, "Factory Snapshot After FraudAppealManager Update");

    printStep("Owner updates campaign implementation");
    await cli.waitForEnter("Press Enter for owner to update Campaign implementation");
    const previousCampaignImplementation = await factory.campaignImplementation();
    await (await factory.connect(deployer).setCampaignImplementation(await replacementCampaignImplementation.getAddress())).wait();
    printValue("Campaign implementation before", previousCampaignImplementation);
    printValue("Campaign implementation after", await factory.campaignImplementation());
    await printFactorySnapshot(factory, "Factory Snapshot After Campaign Implementation Update");

    // Save defaults for later stages
    await writeDemoState({
      stage4FactoryAddress: await factory.getAddress(),
      stage4AppealManagerAddress: await factory.fraudAppealManager(),
      stage4CampaignImplementationAddress: await factory.campaignImplementation(),
    });

    printBanner("Done");
    printSuccess("Admin controls behaved as intended: outsider was blocked, owner updates succeeded.");
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
