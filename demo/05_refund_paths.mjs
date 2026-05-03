import hre from "hardhat";
import { openInteractiveSession, printBanner, printStep, printSuccess, printWarning, printValue, writeDemoState } from "./helpers/interactive.mjs";
import { createCampaign, deployCoreSystem, formatState, increaseTime, parseEventLogs, printCampaignSnapshot, printFactorySnapshot, printUserProfileSnapshot, registerProfiles, summarizeError, tryTx } from "./helpers/system-helpers.mjs";

async function askEthAmount(cli, question, defaultValue, { allowZero = false } = {}) {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => hre.ethers.parseEther(value),
    validate: (value) => (allowZero ? value >= 0n : value > 0n),
    errorMessage: allowZero ? "Enter a valid ETH amount (>= 0)." : "Enter a valid ETH amount (> 0).",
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

async function main() {
  const cli = openInteractiveSession();

  try {
    // Deploy and register users
    printBanner("Stage 5: Failed campaign refund paths");
    await cli.waitForEnter("Press Enter to deploy a fresh demo system");
    const { creator, donor1, donor2, userRegistry, factory } = await deployCoreSystem();

    await registerProfiles(userRegistry, [
      { signer: creator, name: "Creator", bioOrAvatar: "ipfs://creator" },
      { signer: donor1, name: "Donor One", bioOrAvatar: "ipfs://donor1" },
      { signer: donor2, name: "Donor Two", bioOrAvatar: "ipfs://donor2" },
    ]);
    printValue("Factory", await factory.getAddress());
    await printFactorySnapshot(factory, "Factory Snapshot Before Refund Demo");
    await printUserProfileSnapshot(userRegistry, creator.address, "Creator Profile Snapshot");
    await printUserProfileSnapshot(userRegistry, donor1.address, "Donor1 Profile Snapshot");
    await printUserProfileSnapshot(userRegistry, donor2.address, "Donor2 Profile Snapshot");

    // Demo inputs
    const goal = await askEthAmount(cli, "Campaign goal (ETH)", "10");
    const durationDays = await askPositiveInteger(cli, "Campaign duration (days)", "1");
    const donor1Contribution = await askEthAmount(cli, "Donor 1 contribution (ETH)", "1");
    const donor2Contribution = await askEthAmount(cli, "Donor 2 contribution (ETH)", "2");

    printStep("Create underfunded campaign");
    await cli.waitForEnter("Press Enter to create underfunded campaign");
    const { campaign, campaignAddress } = await createCampaign(factory, creator, { title: "Refund Path Demo", metadataRef: "ipfs://refund-path-demo", goalEth: hre.ethers.formatEther(goal), durationDays });
    printValue("Campaign", campaignAddress);
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Creation", [creator.address, donor1.address, donor2.address]);

    // Contributions and deadline
    printStep("Submit contributions");
    await cli.waitForEnter("Press Enter to submit donor contributions");
    await (await campaign.connect(donor1).contribute({ value: donor1Contribution })).wait();
    await (await campaign.connect(donor2).contribute({ value: donor2Contribution })).wait();
    printValue("Total raised (ETH)", hre.ethers.formatEther(await campaign.totalRaised()));
    printValue("State before deadline", formatState(await campaign.getState()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Contributions", [donor1.address, donor2.address]);

    printStep("Advance time past deadline");
    await cli.waitForEnter("Press Enter to advance time past deadline");
    await increaseTime((durationDays + 1) * 24 * 60 * 60);
    printValue("State after deadline", formatState(await campaign.getState()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Deadline", [donor1.address, donor2.address]);

    // Pull path
    printBanner("Pull refund path");
    printValue("Donor 1 contribution before pull (ETH)", hre.ethers.formatEther(await campaign.contributions(donor1.address)));
    printStep("Donor1 executes pullRefund");
    await cli.waitForEnter("Press Enter for Donor 1 to call pullRefund");
    await (await campaign.connect(donor1).pullRefund()).wait();
    printValue("Donor 1 contribution after pull (ETH)", hre.ethers.formatEther(await campaign.contributions(donor1.address)));
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Donor1 Pull Refund", [donor1.address, donor2.address]);

    printStep("Attempt duplicate pullRefund (expect revert)");
    await cli.waitForEnter("Press Enter to attempt Donor 1 pullRefund again (should fail)");
    const secondPull = await tryTx(campaign.connect(donor1).pullRefund());
    if (secondPull.ok) {
      printWarning("Unexpected success: second pullRefund worked.");
    } else {
      printValue("Expected revert", summarizeError(secondPull.error));
    }

    // Auto path
    printBanner("Auto-refund path");
    printValue("Donor 2 contribution before autoRefundAll (ETH)", hre.ethers.formatEther(await campaign.contributions(donor2.address)));
    printStep("Execute autoRefundAll for remaining contributor");
    await cli.waitForEnter("Press Enter to run autoRefundAll");
    const autoRefundTx = await campaign.connect(donor2).autoRefundAll();
    const autoRefundReceipt = await autoRefundTx.wait();
    const batchEvents = parseEventLogs(campaign, autoRefundReceipt, "AutoRefundProgress");
    if (batchEvents.length > 0) {
      const event = batchEvents[0];
      printValue("AutoRefund batch fromIndex", event.args.fromIndex.toString());
      printValue("AutoRefund batch toIndex", event.args.toIndex.toString());
      printValue("AutoRefund refundedInBatch (ETH)", hre.ethers.formatEther(event.args.refundedInBatch));
    }
    printValue("Donor 2 contribution after autoRefundAll (ETH)", hre.ethers.formatEther(await campaign.contributions(donor2.address)));
    printValue("Campaign final state", formatState(await campaign.state()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot End of Refund Demo", [donor1.address, donor2.address]);

    // Save defaults for later stages
    await writeDemoState({
      stage5CampaignAddress: campaignAddress,
      stage5FactoryAddress: await factory.getAddress(),
    });

    printBanner("Done");
    printSuccess("Refund behavior verified: pull refund works, double-claim fails, auto-refund clears remaining contributors.");
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
