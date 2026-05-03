import hre from "hardhat";
import { printBanner, printValue, printWarning } from "./interactive.mjs";

export const STATE_LABELS = ["Active", "Successful", "Failed", "Appealed", "Refunded", "Withdrawn"];

export function formatState(stateValue) {
  const index = Number(stateValue);
  const label = STATE_LABELS[index] ?? "Unknown";
  return `${index} (${label})`;
}

export async function increaseTime(seconds) {
  await hre.network.provider.send("evm_increaseTime", [seconds]);
  await hre.network.provider.send("evm_mine");
}

export async function deployCoreSystem() {
  // Deploy all core contracts
  const [deployer, creator, donor1, donor2, reporter, voter, outsider] = await hre.ethers.getSigners();

  const UserRegistry = await hre.ethers.getContractFactory("UserRegistry");
  const userRegistry = await hre.upgrades.deployProxy(UserRegistry, [], { kind: "uups" });

  const FraudAppealManager = await hre.ethers.getContractFactory("FraudAppealManager");
  const appealManager = await hre.upgrades.deployProxy(FraudAppealManager, [], { kind: "uups" });

  const Campaign = await hre.ethers.getContractFactory("Campaign");
  const campaignImplementation = await Campaign.deploy();
  await campaignImplementation.waitForDeployment();

  const CrowdfundFactory = await hre.ethers.getContractFactory("CrowdfundFactory");
  const factory = await hre.upgrades.deployProxy(CrowdfundFactory, [await userRegistry.getAddress(), await appealManager.getAddress(), await campaignImplementation.getAddress()], { kind: "uups" });

  return { deployer, creator, donor1, donor2, reporter, voter, outsider, userRegistry, appealManager, campaignImplementation, factory };
}

export async function registerProfiles(userRegistry, profiles) {
  for (const profile of profiles) {
    await (await userRegistry.connect(profile.signer).registerUser(profile.name, profile.bioOrAvatar)).wait();
  }
}

export async function createCampaign(factory, creator, config = {}) {
  // Create a single campaign clone
  const { title = "Demo Campaign", metadataRef = "ipfs://demo-campaign", goalEth = "5", durationDays = 30 } = config;

  const creatorStake = await factory.CREATOR_STAKE();
  await (await factory.connect(creator).createCampaign(title, metadataRef, hre.ethers.parseEther(goalEth), durationDays * 24 * 60 * 60, { value: creatorStake })).wait();

  const campaigns = await factory.getDeployedCampaigns();
  const campaignAddress = campaigns[campaigns.length - 1];
  const campaign = await hre.ethers.getContractAt("Campaign", campaignAddress);
  return { campaign, campaignAddress, creatorStake };
}

export async function tryTx(txPromise) {
  try {
    const tx = await txPromise;
    if (tx?.wait) {
      await tx.wait();
    }
    return { ok: true, error: "" };
  } catch (error) {
    return { ok: false, error: String(error.message) };
  }
}

export function summarizeError(errorText) {
  const markers = [
    "reverted with reason string",
    "custom error",
    "reason=",
    "message=",
    "OwnableUnauthorizedAccount",
  ];

  for (const marker of markers) {
    const markerIndex = errorText.indexOf(marker);
    if (markerIndex >= 0) {
      return errorText.slice(markerIndex, markerIndex + 180).replace(/\s+/g, " ").trim();
    }
  }

  return errorText.split("\n")[0].trim();
}

export function parseEventLogs(contract, receipt, eventName) {
  return receipt.logs
    .map((log) => {
      try {
        return contract.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .filter((event) => event?.name === eventName);
}

export async function printUserProfileSnapshot(userRegistry, userAddress, label = "User Profile Snapshot") {
  printBanner(label);
  const isRegistered = await userRegistry.isRegistered(userAddress);
  printValue("User address", userAddress);
  printValue("isRegistered", String(isRegistered));
  if (isRegistered) {
    const [name, bioOrAvatar] = await userRegistry.getUserProfile(userAddress);
    printValue("name", name);
    printValue("bioOrAvatar", bioOrAvatar);
  }
}

export async function printFactorySnapshot(factory, label = "Factory Snapshot") {
  printBanner(label);
  printValue("Factory address", await factory.getAddress());
  printValue("owner", await factory.owner());
  printValue("CREATOR_STAKE (ETH)", hre.ethers.formatEther(await factory.CREATOR_STAKE()));
  printValue("fraudAppealManager", await factory.fraudAppealManager());
  printValue("campaignImplementation", await factory.campaignImplementation());
  printValue("campaignCount", (await factory.campaignCount()).toString());
  printValue("deployedCampaigns.length", String((await factory.getDeployedCampaigns()).length));
}

export async function printCampaignSnapshot(campaign, label = "Campaign Snapshot", contributionAddresses = []) {
  // Full campaign state snapshot
  printBanner(label);
  const campaignAddress = await campaign.getAddress();
  const details = await campaign.getCampaignDetails();
  const contributorCount = await campaign.getContributorCount();
  const storedState = await campaign.state();
  const computedState = await campaign.getState();

  printValue("Campaign address", campaignAddress);
  printValue("campaignId", details.id.toString());
  printValue("creator", details.campaignCreator);
  printValue("title", details.campaignTitle);
  printValue("metadataRef", details.campaignMetadataRef);
  printValue("goal (ETH)", hre.ethers.formatEther(details.goal));
  printValue("totalRaised (ETH)", hre.ethers.formatEther(details.raised));
  printValue("creatorStake (ETH)", hre.ethers.formatEther(await campaign.creatorStake()));
  printValue("deadline (unix)", details.campaignDeadline.toString());
  printValue("state (stored)", formatState(storedState));
  printValue("state (computed)", formatState(computedState));
  printValue("contributorCount", contributorCount.toString());
  printValue("nextRefundIndex", (await campaign.nextRefundIndex()).toString());

  for (const address of contributionAddresses) {
    const amount = await campaign.contributions(address);
    printValue(`contribution[${address}] (ETH)`, hre.ethers.formatEther(amount));
  }
}

export async function printAppealSnapshot(appealManager, campaignAddress, label = "Appeal Snapshot", trackedVoters = []) {
  // Full appeal state snapshot
  printBanner(label);
  printValue("AppealManager address", await appealManager.getAddress());
  printValue("campaign", campaignAddress);

  const appeal = await appealManager.appeals(campaignAddress);
  if (appeal.reporter === hre.ethers.ZeroAddress) {
    printWarning("No appeal exists for this campaign.");
    return;
  }

  printValue("reporter", appeal.reporter);
  printValue("reporterStake (ETH)", hre.ethers.formatEther(appeal.reporterStake));
  printValue("totalFraudVotes (ETH)", hre.ethers.formatEther(appeal.totalFraudVotes));
  printValue("totalValidVotes (ETH)", hre.ethers.formatEther(appeal.totalValidVotes));
  printValue("isResolved", String(appeal.isResolved));
  printValue("deemedFraud", String(appeal.deemedFraud));
  printValue("deadline (unix)", appeal.deadline.toString());
  printValue("creatorStakePool (ETH)", hre.ethers.formatEther(await appealManager.creatorStakePool(campaignAddress)));

  for (const voterAddress of trackedVoters) {
    const fraudStake = await appealManager.fraudStakes(campaignAddress, voterAddress);
    const validStake = await appealManager.validStakes(campaignAddress, voterAddress);
    const claimed = await appealManager.rewardClaimed(campaignAddress, voterAddress);
    printValue(`fraudStake[${voterAddress}] (ETH)`, hre.ethers.formatEther(fraudStake));
    printValue(`validStake[${voterAddress}] (ETH)`, hre.ethers.formatEther(validStake));
    printValue(`rewardClaimed[${voterAddress}]`, String(claimed));
  }
}
