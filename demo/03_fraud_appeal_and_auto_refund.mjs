import hre from "hardhat";
import { colorizeAddresses, openInteractiveSession, printBanner, printStep, printSuccess, printWarning, printValue, readDemoState, resolveDefault, writeDemoState } from "./helpers/interactive.mjs";
import { formatState, increaseTime, printAppealSnapshot, printCampaignSnapshot, printFactorySnapshot } from "./helpers/system-helpers.mjs";

async function askAddress(cli, question, defaultValue = "") {
  return cli.askValidated(question, {
    defaultValue,
    validate: (value) => hre.ethers.isAddress(value),
    errorMessage: "Enter a valid Ethereum address.",
  });
}

async function askOptionalAddress(cli, question, defaultValue = "") {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => (value === "-" ? "" : value),
    validate: (value) => value === "" || hre.ethers.isAddress(value),
    errorMessage: "Enter a valid Ethereum address, or '-' to clear.",
  });
}

async function askEthAmount(cli, question, defaultValue, { minWei = 0n, allowZero = false } = {}) {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => hre.ethers.parseEther(value),
    validate: (value) => {
      if (allowZero && value === 0n) {
        return value >= minWei;
      }
      return value > 0n && value >= minWei;
    },
    errorMessage: `Enter a valid ETH amount${minWei > 0n ? ` (>= ${hre.ethers.formatEther(minWei)} ETH)` : ""}.`,
  });
}

async function askPositiveInteger(cli, question, defaultValue) {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => Number.parseInt(value, 10),
    validate: (value) => Number.isInteger(value) && value > 0,
    errorMessage: "Enter a positive whole number.",
  });
}

async function createFreshCampaign(factory, creator, cli) {
  const title = await cli.askValidated("Fresh campaign title", {
    defaultValue: "Fraud Appeal Demo Campaign",
    validate: (value) => value.length > 0,
    errorMessage: "Title cannot be empty.",
  });
  const metadataRef = await cli.ask("Fresh campaign metadata URI", "ipfs://fraud-appeal-demo");
  const goal = await askEthAmount(cli, "Fresh campaign goal (ETH)", "5");
  const durationDays = await askPositiveInteger(cli, "Fresh campaign duration (days)", "30");

  const creatorStake = await factory.CREATOR_STAKE();
  printStep("Create fresh campaign for appeal flow");
  await cli.waitForEnter("Press Enter to create a fresh campaign");
  await (await factory.connect(creator).createCampaign(title, metadataRef, goal, durationDays * 24 * 60 * 60, { value: creatorStake })).wait();

  const campaigns = await factory.getDeployedCampaigns();
  const campaignAddress = campaigns[campaigns.length - 1];
  printValue("Fresh campaign", campaignAddress);
  return hre.ethers.getContractAt("Campaign", campaignAddress);
}

async function main() {
  const cli = openInteractiveSession();

  try {
    // Load defaults
    const storedState = await readDemoState();
    const defaultAppealManagerAddress = resolveDefault(process.env.APPEAL_MANAGER_ADDRESS, storedState.appealManagerAddress);
    const defaultFactoryAddress = resolveDefault(process.env.FACTORY_ADDRESS, storedState.factoryAddress);
    const defaultCampaignAddress = resolveDefault(process.env.CAMPAIGN_ADDRESS, storedState.latestCampaignAddress);

    // Signers and contract bindings
    printBanner("Stage 3: Fraud appeal, resolution, and stake claim");
    const [, creator, donor1, donor2, reporter] = await hre.ethers.getSigners();
    printValue("Creator", creator.address);
    printValue("Donor 1", donor1.address);
    printValue("Donor 2", donor2.address);
    printValue("Reporter", reporter.address);

    const appealManagerAddress = await askAddress(cli, "Appeal manager address", defaultAppealManagerAddress);
    const campaignAddressInput = await askOptionalAddress(cli, "Campaign address to appeal ('-' to create fresh)", defaultCampaignAddress);
    const factoryAddressInput = await askOptionalAddress(cli, "Factory address (used when creating a fresh campaign)", defaultFactoryAddress);

    const appealManager = await hre.ethers.getContractAt("FraudAppealManager", appealManagerAddress);
    const factory = factoryAddressInput ? await hre.ethers.getContractAt("CrowdfundFactory", factoryAddressInput) : null;
    if (factory) {
      await printFactorySnapshot(factory, "Factory Snapshot Before Stage 3");
    }

    let campaign = campaignAddressInput ? await hre.ethers.getContractAt("Campaign", campaignAddressInput) : null;

    if (!campaign) {
      if (!factory) {
        throw new Error("Factory address is required when campaign address is not provided.");
      }
      campaign = await createFreshCampaign(factory, creator, cli);
    }

    let campaignAddress = await campaign.getAddress();
    let currentState = await campaign.getState();

    if (currentState !== 0n && currentState !== 1n) {
      printValue("Provided campaign state", formatState(currentState));
      if (!factory) {
        throw new Error("Campaign is not appealable and no factory address was provided to create a fresh campaign.");
      }
      if (!(await cli.askYesNo("Campaign is not Active/Successful. Create a fresh appealable campaign?", true))) {
        throw new Error("Cannot continue with a non-appealable campaign.");
      }

      campaign = await createFreshCampaign(factory, creator, cli);
      campaignAddress = await campaign.getAddress();
      currentState = await campaign.getState();
    }

    printValue("Campaign", campaignAddress);
    printValue("Initial state", formatState(currentState));
    printValue("Total raised before appeal (ETH)", hre.ethers.formatEther(await campaign.totalRaised()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot Before Appeal", [creator.address, donor1.address, donor2.address, reporter.address]);

    // Optional seeding
    if ((await campaign.totalRaised()) === 0n && (await cli.askYesNo("Seed this campaign with demo contributions?", true))) {
      const seedDonor1 = await askEthAmount(cli, "Seed amount for Donor 1 (ETH)", "1", { allowZero: true });
      const seedDonor2 = await askEthAmount(cli, "Seed amount for Donor 2 (ETH)", "2", { allowZero: true });

      if (seedDonor1 > 0n) {
        printStep("Seed contribution from Donor 1");
        await cli.waitForEnter("Press Enter to send Donor 1 seed contribution");
        await (await campaign.connect(donor1).contribute({ value: seedDonor1 })).wait();
      }
      if (seedDonor2 > 0n) {
        printStep("Seed contribution from Donor 2");
        await cli.waitForEnter("Press Enter to send Donor 2 seed contribution");
        await (await campaign.connect(donor2).contribute({ value: seedDonor2 })).wait();
      }
      printValue("Total raised after seeding (ETH)", hre.ethers.formatEther(await campaign.totalRaised()));
      await printCampaignSnapshot(campaign, "Campaign Snapshot After Seeding", [donor1.address, donor2.address]);
    }

    // Appeal and votes
    printBanner("Open appeal and vote");
    const minAppealStake = await appealManager.MIN_APPEAL_STAKE();
    const reporterStake = await askEthAmount(cli, "Reporter stake for appeal (ETH)", "0.5", {
      minWei: minAppealStake,
    });
    const donor1FraudStake = await askEthAmount(cli, "Donor 1 vote stake (fraud side, ETH)", "1");
    const donor2ValidStake = await askEthAmount(cli, "Donor 2 vote stake (valid side, ETH)", "0.2");

    printStep("Open fraud appeal");
    await cli.waitForEnter("Press Enter to open appeal");
    await (await appealManager.connect(reporter).appealFraud(campaignAddress, { value: reporterStake })).wait();
    printValue("Campaign state after appeal", formatState(await campaign.getState()));
    await printAppealSnapshot(appealManager, campaignAddress, "Appeal Snapshot After Opening", [reporter.address, donor1.address, donor2.address]);
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Opening Appeal", [donor1.address, donor2.address]);

    printStep("Submit fraud-side vote");
    await cli.waitForEnter("Press Enter to submit Donor 1 fraud vote");
    await (await appealManager.connect(donor1).voteFraud(campaignAddress, true, { value: donor1FraudStake })).wait();

    printStep("Submit valid-side vote");
    await cli.waitForEnter("Press Enter to submit Donor 2 valid vote");
    await (await appealManager.connect(donor2).voteFraud(campaignAddress, false, { value: donor2ValidStake })).wait();
    await printAppealSnapshot(appealManager, campaignAddress, "Appeal Snapshot After Voting", [reporter.address, donor1.address, donor2.address]);

    // Resolve
    printBanner("Resolve appeal");
    const daysToAdvance = await askPositiveInteger(cli, "Days to fast-forward before resolve", "4");
    printStep("Advance time beyond appeal deadline");
    await cli.waitForEnter("Press Enter to advance time and mine block");
    await increaseTime(daysToAdvance * 24 * 60 * 60);

    printStep("Resolve appeal");
    await cli.waitForEnter("Press Enter to resolve appeal");
    await (await appealManager.resolveAppeal(campaignAddress)).wait();

    const appeal = await appealManager.appeals(campaignAddress);
    const deemedFraud = appeal.deemedFraud;
    printValue("Appeal resolved deemedFraud", deemedFraud);
    printValue("Campaign state after resolve", formatState(await campaign.state()));
    printValue("Contributor balances (ETH)", `donor1=${hre.ethers.formatEther(await campaign.contributions(donor1.address))}, donor2=${hre.ethers.formatEther(await campaign.contributions(donor2.address))}`);
    await printAppealSnapshot(appealManager, campaignAddress, "Appeal Snapshot After Resolution", [reporter.address, donor1.address, donor2.address]);
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Appeal Resolution", [creator.address, donor1.address, donor2.address]);

    // Optional payout claim
    if (deemedFraud) {
      if (await cli.askYesNo("Claim reporter payout now?", true)) {
        printStep("Claim reporter payout");
        await cli.waitForEnter("Press Enter to claim reporter stake payout");
        await (await appealManager.connect(reporter).claimAppealStake(campaignAddress)).wait();
        printSuccess("Reporter claimed winning stake.");
        await printAppealSnapshot(appealManager, campaignAddress, "Appeal Snapshot After Reporter Claim", [reporter.address, donor1.address, donor2.address]);
      } else {
        printWarning("Reporter payout claim skipped.");
      }
    } else {
      printWarning("Fraud side did not win. Reporter payout is not claimable.");
    }

    // Save defaults for later stages
    await writeDemoState({
      appealManagerAddress,
      factoryAddress: factoryAddressInput || storedState.factoryAddress,
      latestCampaignAddress: campaignAddress,
      stage3LastDeemedFraud: deemedFraud,
    });

    printBanner("Done");
    console.log(colorizeAddresses(`$env:APPEAL_MANAGER_ADDRESS="${appealManagerAddress}"`));
    console.log(colorizeAddresses(`$env:FACTORY_ADDRESS="${factoryAddressInput || ""}"`));
    console.log(colorizeAddresses(`$env:CAMPAIGN_ADDRESS="${campaignAddress}"`));
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
