import hre from "hardhat";
import { openInteractiveSession, printBanner, printStep, printSuccess, printValue, writeDemoState } from "./helpers/interactive.mjs";
import { createCampaign, deployCoreSystem, printCampaignSnapshot, printFactorySnapshot, printUserProfileSnapshot, registerProfiles } from "./helpers/system-helpers.mjs";

async function main() {
  const cli = openInteractiveSession();

  try {
    // Deploy proxies and seed state
    printBanner("Stage 8: UUPS upgradability demo");
    await cli.waitForEnter("Press Enter to deploy fresh UUPS proxies");
    const { deployer, creator, userRegistry, appealManager, factory } = await deployCoreSystem();

    await registerProfiles(userRegistry, [
      { signer: creator, name: "CreatorV1", bioOrAvatar: "ipfs://creator-v1" },
    ]);
    await printUserProfileSnapshot(userRegistry, creator.address, "Creator Profile Before Upgrade");
    await printFactorySnapshot(factory, "Factory Snapshot Before Upgrade");

    const preUpgradeCampaign = await createCampaign(factory, creator, {
      title: "Pre-Upgrade Campaign",
      metadataRef: "ipfs://pre-upgrade",
      goalEth: "3",
      durationDays: 14,
    });
    await printCampaignSnapshot(preUpgradeCampaign.campaign, "Pre-Upgrade Campaign Snapshot", [creator.address]);

    const userRegistryProxy = await userRegistry.getAddress();
    const appealManagerProxy = await appealManager.getAddress();
    const factoryProxy = await factory.getAddress();

    const userRegistryImplBefore = await hre.upgrades.erc1967.getImplementationAddress(userRegistryProxy);
    const appealManagerImplBefore = await hre.upgrades.erc1967.getImplementationAddress(appealManagerProxy);
    const factoryImplBefore = await hre.upgrades.erc1967.getImplementationAddress(factoryProxy);

    // Pre-upgrade snapshot
    printBanner("Before upgrade");
    printValue("UserRegistry proxy", userRegistryProxy);
    printValue("UserRegistry implementation", userRegistryImplBefore);
    printValue("FraudAppealManager proxy", appealManagerProxy);
    printValue("FraudAppealManager implementation", appealManagerImplBefore);
    printValue("CrowdfundFactory proxy", factoryProxy);
    printValue("CrowdfundFactory implementation", factoryImplBefore);
    printValue("Factory campaignCount", (await factory.campaignCount()).toString());

    // Upgrade all proxies
    printStep("Upgrade all proxy contracts to V2");
    await cli.waitForEnter("Press Enter to upgrade all three proxies to V2");
    const UserRegistryV2 = await hre.ethers.getContractFactory("UserRegistryV2");
    const FraudAppealManagerV2 = await hre.ethers.getContractFactory("FraudAppealManagerV2");
    const CrowdfundFactoryV2 = await hre.ethers.getContractFactory("CrowdfundFactoryV2");

    const userRegistryV2 = await hre.upgrades.upgradeProxy(userRegistryProxy, UserRegistryV2);
    const appealManagerV2 = await hre.upgrades.upgradeProxy(appealManagerProxy, FraudAppealManagerV2);
    const factoryV2 = await hre.upgrades.upgradeProxy(factoryProxy, CrowdfundFactoryV2);

    const userRegistryImplAfter = await hre.upgrades.erc1967.getImplementationAddress(userRegistryProxy);
    const appealManagerImplAfter = await hre.upgrades.erc1967.getImplementationAddress(appealManagerProxy);
    const factoryImplAfter = await hre.upgrades.erc1967.getImplementationAddress(factoryProxy);

    printBanner("After upgrade");
    printValue("UserRegistry proxy unchanged", String((await userRegistryV2.getAddress()) === userRegistryProxy));
    printValue("UserRegistry implementation changed", String(userRegistryImplBefore !== userRegistryImplAfter));
    printValue("UserRegistry version()", await userRegistryV2.version());

    printValue("FraudAppealManager proxy unchanged", String((await appealManagerV2.getAddress()) === appealManagerProxy));
    printValue("FraudAppealManager implementation changed", String(appealManagerImplBefore !== appealManagerImplAfter));
    printValue("FraudAppealManager version()", await appealManagerV2.version());

    printValue("CrowdfundFactory proxy unchanged", String((await factoryV2.getAddress()) === factoryProxy));
    printValue("CrowdfundFactory implementation changed", String(factoryImplBefore !== factoryImplAfter));
    printValue("CrowdfundFactory version()", await factoryV2.version());

    const [profileNameAfter, profileBioAfter] = await userRegistryV2.getUserProfile(creator.address);
    printValue("Profile persisted after upgrade", `${profileNameAfter} | ${profileBioAfter}`);
    printValue("Owner still controls proxies", String((await factoryV2.owner()) === deployer.address));
    await printFactorySnapshot(factoryV2, "Factory Snapshot After Upgrade");
    await printUserProfileSnapshot(userRegistryV2, creator.address, "Creator Profile After Upgrade");

    // Post-upgrade behavior
    printStep("Create post-upgrade campaign");
    await cli.waitForEnter("Press Enter to create a post-upgrade campaign via factory V2");
    const postUpgradeCampaign = await createCampaign(factoryV2, creator, {
      title: "Post-Upgrade Campaign",
      metadataRef: "ipfs://post-upgrade",
      goalEth: "3",
      durationDays: 14,
    });
    printValue("Factory campaignCount after new campaign", (await factoryV2.campaignCount()).toString());
    await printCampaignSnapshot(postUpgradeCampaign.campaign, "Post-Upgrade Campaign Snapshot", [creator.address]);

    // Save defaults for later stages
    await writeDemoState({
      stage8UserRegistryProxy: userRegistryProxy,
      stage8AppealManagerProxy: appealManagerProxy,
      stage8FactoryProxy: factoryProxy,
      stage8UserRegistryImplementation: userRegistryImplAfter,
      stage8AppealManagerImplementation: appealManagerImplAfter,
      stage8FactoryImplementation: factoryImplAfter,
    });

    printBanner("Done");
    printSuccess("UUPS upgrade behavior verified: implementation changed, proxy/state persisted, new V2 functions available.");
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
