import hre from "hardhat";
import { colorizeAddresses, openInteractiveSession, printBanner, printStep, printSuccess, printValue, writeDemoState } from "./helpers/interactive.mjs";
import { printFactorySnapshot, printUserProfileSnapshot } from "./helpers/system-helpers.mjs";

async function main() {
  const cli = openInteractiveSession();

  try {
    // Stage setup
    printBanner("Stage 1: Deploy contracts and register users");

    const [deployer, creator, donor] = await hre.ethers.getSigners();
    printValue("Deployer", deployer.address);
    printValue("Creator", creator.address);
    printValue("Donor", donor.address);

    printStep("Deploy UserRegistry");
    await cli.waitForEnter("Press Enter to deploy UserRegistry");
    const UserRegistry = await hre.ethers.getContractFactory("UserRegistry");
    const userRegistry = await hre.upgrades.deployProxy(UserRegistry, [], { kind: "uups" });
    const userRegistryAddress = await userRegistry.getAddress();
    printValue("USER_REGISTRY", userRegistryAddress);
    printSuccess("UserRegistry deployed");

    printStep("Deploy FraudAppealManager");
    await cli.waitForEnter("Press Enter to deploy FraudAppealManager");
    const FraudAppealManager = await hre.ethers.getContractFactory("FraudAppealManager");
    const appealManager = await hre.upgrades.deployProxy(FraudAppealManager, [], { kind: "uups" });
    const appealManagerAddress = await appealManager.getAddress();
    printValue("APPEAL_MANAGER", appealManagerAddress);
    printSuccess("FraudAppealManager deployed");

    printStep("Deploy Campaign implementation");
    await cli.waitForEnter("Press Enter to deploy Campaign implementation");
    const Campaign = await hre.ethers.getContractFactory("Campaign");
    const campaignImplementation = await Campaign.deploy();
    await campaignImplementation.waitForDeployment();
    const campaignImplementationAddress = await campaignImplementation.getAddress();
    printValue("CAMPAIGN_IMPLEMENTATION", campaignImplementationAddress);
    printSuccess("Campaign implementation deployed");

    printStep("Deploy CrowdfundFactory");
    await cli.waitForEnter("Press Enter to deploy CrowdfundFactory");
    const CrowdfundFactory = await hre.ethers.getContractFactory("CrowdfundFactory");
    const factory = await hre.upgrades.deployProxy(CrowdfundFactory, [userRegistryAddress, appealManagerAddress, campaignImplementationAddress], { kind: "uups" });
    const factoryAddress = await factory.getAddress();
    printValue("FACTORY", factoryAddress);
    printValue("CREATOR_STAKE (wei)", (await factory.CREATOR_STAKE()).toString());
    printValue("CREATOR_STAKE (ETH)", hre.ethers.formatEther(await factory.CREATOR_STAKE()));
    await printFactorySnapshot(factory, "Factory Snapshot After Deployment");

    // Profile inputs
    printBanner("Register demo users");
    const creatorName = await cli.askValidated("Creator display name", {
      defaultValue: "Alice",
      validate: (value) => value.length > 0,
      errorMessage: "Name cannot be empty.",
    });
    const creatorMetadataRef = await cli.ask("Creator profile metadata URI", "ipfs://alice");
    const donorName = await cli.askValidated("Donor display name", {
      defaultValue: "Bob",
      validate: (value) => value.length > 0,
      errorMessage: "Name cannot be empty.",
    });
    const donorMetadataRef = await cli.ask("Donor profile metadata URI", "ipfs://bob");

    // On-chain registration
    printStep("Register users on-chain");
    await cli.waitForEnter("Press Enter to register both users on-chain");
    await (await userRegistry.connect(creator).registerUser(creatorName, creatorMetadataRef)).wait();
    await (await userRegistry.connect(donor).registerUser(donorName, donorMetadataRef)).wait();

    const [registeredCreatorName, registeredCreatorMetadata] = await userRegistry.getUserProfile(creator.address);
    const [registeredDonorName, registeredDonorMetadata] = await userRegistry.getUserProfile(donor.address);

    printValue("Registered creator", `${registeredCreatorName} | ${registeredCreatorMetadata}`);
    printValue("Registered donor", `${registeredDonorName} | ${registeredDonorMetadata}`);
    await printUserProfileSnapshot(userRegistry, creator.address, "Creator Profile Snapshot");
    await printUserProfileSnapshot(userRegistry, donor.address, "Donor Profile Snapshot");

    // Save defaults for later stages
    await writeDemoState({
      userRegistryAddress,
      appealManagerAddress,
      campaignImplementationAddress,
      factoryAddress,
      creatorAddress: creator.address,
      donorAddress: donor.address,
    });

    printBanner("Done");
    console.log("Use these exports for later stages:");
    console.log(colorizeAddresses(`$env:FACTORY_ADDRESS="${factoryAddress}"`));
    console.log(colorizeAddresses(`$env:APPEAL_MANAGER_ADDRESS="${appealManagerAddress}"`));
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
