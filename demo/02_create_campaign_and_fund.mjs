import hre from "hardhat";
import { colorizeAddresses, openInteractiveSession, printBanner, printStep, printSuccess, printWarning, printValue, readDemoState, resolveDefault, writeDemoState } from "./helpers/interactive.mjs";
import { formatState, increaseTime, printCampaignSnapshot, printFactorySnapshot } from "./helpers/system-helpers.mjs";

async function askAddress(cli, question, defaultValue = "") {
  return cli.askValidated(question, {
    defaultValue,
    validate: (value) => hre.ethers.isAddress(value),
    errorMessage: "Enter a valid Ethereum address.",
  });
}

async function askEthAmount(cli, question, defaultValue, { allowZero = false } = {}) {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => hre.ethers.parseEther(value),
    validate: (value) => (allowZero ? value >= 0n : value > 0n),
    errorMessage: allowZero
      ? "Enter a valid ETH amount (>= 0)."
      : "Enter a valid ETH amount (> 0).",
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

async function askNonNegativeInteger(cli, question, defaultValue) {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => Number.parseInt(value, 10),
    validate: (value) => Number.isInteger(value) && value >= 0,
    errorMessage: "Enter a whole number >= 0.",
  });
}

async function main() {
  const cli = openInteractiveSession();

  try {
    // Load defaults
    const storedState = await readDemoState();
    const defaultFactoryAddress = resolveDefault(process.env.FACTORY_ADDRESS, storedState.factoryAddress);

    // Signers and factory
    printBanner("Stage 2: Create campaign and fund it");
    const [, creator, donor1, donor2] = await hre.ethers.getSigners();
    printValue("Creator", creator.address);
    printValue("Donor 1", donor1.address);
    printValue("Donor 2", donor2.address);

    const factoryAddress = await askAddress(cli, "Factory address", defaultFactoryAddress);
    const factory = await hre.ethers.getContractAt("CrowdfundFactory", factoryAddress);
    const creatorStake = await factory.CREATOR_STAKE();

    printValue("Factory", factoryAddress);
    printValue("Creator stake required (ETH)", hre.ethers.formatEther(creatorStake));
    await printFactorySnapshot(factory, "Factory Snapshot Before Stage 2 Actions");

    // Campaign inputs
    const title = await cli.askValidated("Campaign title", {
      defaultValue: "Save the Forests",
      validate: (value) => value.length > 0,
      errorMessage: "Title cannot be empty.",
    });
    const metadataRef = await cli.ask("Campaign metadata URI", "ipfs://campaign-metadata");
    const goal = await askEthAmount(cli, "Funding goal (ETH)", "5");
    const durationDays = await askPositiveInteger(cli, "Campaign duration (days)", "30");
    const durationSeconds = durationDays * 24 * 60 * 60;

    printBanner("Create campaign");
    printValue("Title", title);
    printValue("Metadata", metadataRef);
    printValue("Goal (ETH)", hre.ethers.formatEther(goal));
    printValue("Duration (days)", durationDays);
    printStep("Create campaign clone");
    await cli.waitForEnter("Press Enter to submit createCampaign transaction");

    await (await factory.connect(creator).createCampaign(title, metadataRef, goal, durationSeconds, { value: creatorStake })).wait();

    const campaigns = await factory.getDeployedCampaigns();
    const campaignAddress = campaigns[campaigns.length - 1];
    const campaign = await hre.ethers.getContractAt("Campaign", campaignAddress);
    printValue("Campaign", campaignAddress);
    printValue("Initial state", formatState(await campaign.getState()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Creation", [creator.address, donor1.address, donor2.address]);

    // Contributions
    printBanner("Contributions");
    const donor1Amount = await askEthAmount(cli, "Donor 1 contribution (ETH)", "2", { allowZero: true });
    const donor2Amount = await askEthAmount(cli, "Donor 2 contribution (ETH)", "4", { allowZero: true });

    if (donor1Amount > 0n) {
      printStep("Donor 1 contributes");
      await cli.waitForEnter("Press Enter to send Donor 1 contribution");
      await (await campaign.connect(donor1).contribute({ value: donor1Amount })).wait();
      printValue("Donor 1 contributed (ETH)", hre.ethers.formatEther(donor1Amount));
    } else {
      printWarning("Donor 1 contribution skipped.");
    }

    if (donor2Amount > 0n) {
      printStep("Donor 2 contributes");
      await cli.waitForEnter("Press Enter to send Donor 2 contribution");
      await (await campaign.connect(donor2).contribute({ value: donor2Amount })).wait();
      printValue("Donor 2 contributed (ETH)", hre.ethers.formatEther(donor2Amount));
    } else {
      printWarning("Donor 2 contribution skipped.");
    }

    printValue("Total raised (ETH)", hre.ethers.formatEther(await campaign.totalRaised()));
    printValue("State before deadline", formatState(await campaign.getState()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Contributions", [creator.address, donor1.address, donor2.address]);

    // Deadline simulation
    printBanner("Advance time");
    const daysToAdvance = await askNonNegativeInteger(cli, "Days to fast-forward chain time", String(durationDays + 1));
    if (daysToAdvance > 0) {
      printStep("Advance chain time");
      await cli.waitForEnter("Press Enter to advance blockchain time");
      await increaseTime(daysToAdvance * 24 * 60 * 60);
    } else {
      printWarning("No time advancement requested.");
    }
    printValue("State after time step", formatState(await campaign.getState()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Time Advance", [creator.address, donor1.address, donor2.address]);

    // Optional withdraw
    if (await cli.askYesNo("Attempt creator withdrawal now?", true)) {
      printStep("Attempt creator withdrawal");
      await cli.waitForEnter("Press Enter to call withdrawFunds");
      if ((await campaign.getState()) === 1n) {
        await (await campaign.connect(creator).withdrawFunds()).wait();
        printSuccess("Creator withdrawal completed.");
      } else {
        printWarning("Campaign is not Successful yet. Withdrawal skipped.");
      }
    } else {
      printWarning("Withdrawal skipped.");
    }

    printValue("Final campaign state", formatState(await campaign.state()));
    printValue("Campaign total raised (ETH)", hre.ethers.formatEther(await campaign.totalRaised()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot End of Stage 2", [creator.address, donor1.address, donor2.address]);

    // Save defaults for later stages
    await writeDemoState({
      factoryAddress,
      latestCampaignAddress: campaignAddress,
      stage2LastGoalEth: hre.ethers.formatEther(goal),
      stage2LastDurationDays: durationDays,
    });

    printBanner("Done");
    console.log(colorizeAddresses(`$env:FACTORY_ADDRESS="${factoryAddress}"`));
    console.log(colorizeAddresses(`$env:CAMPAIGN_ADDRESS="${campaignAddress}"`));
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
