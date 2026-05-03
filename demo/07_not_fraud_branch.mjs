import hre from "hardhat";
import { openInteractiveSession, printBanner, printStep, printSuccess, printWarning, printValue, writeDemoState } from "./helpers/interactive.mjs";
import { createCampaign, deployCoreSystem, formatState, increaseTime, printAppealSnapshot, printCampaignSnapshot, printFactorySnapshot, registerProfiles, summarizeError, tryTx } from "./helpers/system-helpers.mjs";

async function askEthAmount(cli, question, defaultValue, { minWei = 0n } = {}) {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => hre.ethers.parseEther(value),
    validate: (value) => value > 0n && value >= minWei,
    errorMessage: `Enter a valid ETH amount (> 0${minWei > 0n ? ` and >= ${hre.ethers.formatEther(minWei)}` : ""}).`,
  });
}

async function runScenario({
  cli,
  appealManager,
  factory,
  creator,
  donor1,
  donor2,
  reporter,
  voter,
  title,
  goalEth,
  durationDays,
  contributionEth,
  reporterStake,
  validStake,
  advanceDays,
  expectedStateLabel,
}) {
  // Scenario setup
  printBanner(title);
  printStep("Create scenario campaign");
  await cli.waitForEnter("Press Enter to create scenario campaign");
  const { campaign, campaignAddress } = await createCampaign(factory, creator, {
    title,
    metadataRef: `ipfs://${title.toLowerCase().replace(/\s+/g, "-")}`,
    goalEth,
    durationDays,
  });
  printValue("Campaign", campaignAddress);
  printValue("Initial state", formatState(await campaign.getState()));
  await printCampaignSnapshot(campaign, `${title} - After Creation`, [donor1.address, donor2.address]);

  printStep("Add initial contribution");
  await (await campaign.connect(donor1).contribute({ value: hre.ethers.parseEther(contributionEth) })).wait();
  printValue("Raised after initial funding (ETH)", hre.ethers.formatEther(await campaign.totalRaised()));
  await printCampaignSnapshot(campaign, `${title} - After Initial Funding`, [donor1.address, donor2.address]);

  printStep("Open appeal and cast valid-side vote");
  await (await appealManager.connect(reporter).appealFraud(campaignAddress, { value: reporterStake })).wait();
  await (await appealManager.connect(voter).voteFraud(campaignAddress, false, { value: validStake })).wait();
  printValue("State during appeal", formatState(await campaign.state()));
  await printAppealSnapshot(appealManager, campaignAddress, `${title} - Appeal Snapshot After Voting`, [reporter.address, voter.address]);

  // Resolution branch
  printStep("Resolve appeal");
  await increaseTime(advanceDays * 24 * 60 * 60);
  await (await appealManager.resolveAppeal(campaignAddress)).wait();
  const resolvedState = await campaign.state();
  printValue("State after resolve", formatState(resolvedState));
  printValue("Expected branch", expectedStateLabel);
  await printAppealSnapshot(appealManager, campaignAddress, `${title} - Appeal Snapshot After Resolution`, [reporter.address, voter.address]);
  await printCampaignSnapshot(campaign, `${title} - Campaign Snapshot After Resolution`, [donor1.address, donor2.address]);

  if (resolvedState === 0n) {
    printStep("Active branch follow-up");
    await (await campaign.connect(donor2).contribute({ value: hre.ethers.parseEther("0.25") })).wait();
    printValue("Extra contribution accepted (ETH)", "0.25");
    const refundAttempt = await tryTx(campaign.connect(donor1).pullRefund());
    if (refundAttempt.ok) {
      printWarning("Unexpected success: pullRefund succeeded while campaign is active.");
    } else {
      printValue("pullRefund blocked as expected", summarizeError(refundAttempt.error));
    }
    await printCampaignSnapshot(campaign, `${title} - Active Branch Snapshot`, [donor1.address, donor2.address]);
  }

  if (resolvedState === 2n) {
    printStep("Failed branch follow-up");
    await (await campaign.connect(donor1).pullRefund()).wait();
    printValue("Donor 1 contribution after pullRefund (ETH)", hre.ethers.formatEther(await campaign.contributions(donor1.address)));
    await printCampaignSnapshot(campaign, `${title} - Failed Branch Snapshot`, [donor1.address, donor2.address]);
  }

  return campaignAddress;
}

async function main() {
  const cli = openInteractiveSession();

  try {
    // Deploy and register base users
    printBanner("Stage 7: Not-fraud appeal outcome branches");
    await cli.waitForEnter("Press Enter to deploy a fresh demo system");
    const { creator, donor1, donor2, reporter, voter, userRegistry, appealManager, factory } = await deployCoreSystem();

    await registerProfiles(userRegistry, [
      { signer: creator, name: "Creator", bioOrAvatar: "ipfs://creator" },
      { signer: donor1, name: "Donor One", bioOrAvatar: "ipfs://donor1" },
      { signer: donor2, name: "Donor Two", bioOrAvatar: "ipfs://donor2" },
      { signer: reporter, name: "Reporter", bioOrAvatar: "ipfs://reporter" },
      { signer: voter, name: "Voter", bioOrAvatar: "ipfs://voter" },
    ]);
    await printFactorySnapshot(factory, "Factory Snapshot Before Stage 7");

    // Shared stakes
    const minAppealStake = await appealManager.MIN_APPEAL_STAKE();
    const reporterStake = await askEthAmount(cli, "Reporter appeal stake (ETH)", "0.2", { minWei: minAppealStake });
    const validSideStake = await askEthAmount(cli, "Valid-side vote stake (ETH)", "0.5");

    // Before-deadline not-fraud branch
    const activeCampaignAddress = await runScenario({
      cli,
      appealManager,
      factory,
      creator,
      donor1,
      donor2,
      reporter,
      voter,
      title: "Not Fraud Before Deadline",
      goalEth: "5",
      durationDays: 10,
      contributionEth: "1",
      reporterStake,
      validStake: validSideStake,
      advanceDays: 4,
      expectedStateLabel: "Active (0)",
    });

    // After-deadline not-fraud branch
    const failedCampaignAddress = await runScenario({
      cli,
      appealManager,
      factory,
      creator,
      donor1,
      donor2,
      reporter,
      voter,
      title: "Not Fraud After Deadline",
      goalEth: "5",
      durationDays: 2,
      contributionEth: "1",
      reporterStake,
      validStake: validSideStake,
      advanceDays: 4,
      expectedStateLabel: "Failed (2)",
    });

    // Save defaults for later stages
    await writeDemoState({
      stage7ActiveCampaignAddress: activeCampaignAddress,
      stage7FailedCampaignAddress: failedCampaignAddress,
    });

    printBanner("Done");
    printSuccess("Not-fraud appeal handling worked in both branches (before and after deadline).");
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
