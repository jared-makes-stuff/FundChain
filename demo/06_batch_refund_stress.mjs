import hre from "hardhat";
import { openInteractiveSession, printBanner, printStep, printSuccess, printValue, writeDemoState } from "./helpers/interactive.mjs";
import { createCampaign, deployCoreSystem, formatState, increaseTime, parseEventLogs, printCampaignSnapshot, printFactorySnapshot, registerProfiles } from "./helpers/system-helpers.mjs";

async function askEthAmount(cli, question, defaultValue, { minWei = 0n } = {}) {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => hre.ethers.parseEther(value),
    validate: (value) => value > 0n && value >= minWei,
    errorMessage: `Enter a valid ETH amount (> 0${minWei > 0n ? ` and >= ${hre.ethers.formatEther(minWei)}` : ""}).`,
  });
}

async function askInteger(cli, question, defaultValue, { min = 1 } = {}) {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => Number.parseInt(value, 10),
    validate: (value) => Number.isInteger(value) && value >= min,
    errorMessage: `Enter a whole number >= ${min}.`,
  });
}

async function main() {
  const cli = openInteractiveSession();

  try {
    // Deploy and register
    printBanner("Stage 6: Batch refund stress demo (>100 contributors)");
    await cli.waitForEnter("Press Enter to deploy a fresh demo system");
    const { deployer, creator, userRegistry, factory } = await deployCoreSystem();
    await registerProfiles(userRegistry, [
      { signer: creator, name: "Creator", bioOrAvatar: "ipfs://creator" },
    ]);
    await printFactorySnapshot(factory, "Factory Snapshot Before Stress Demo");

    // Demo inputs
    const contributorCount = await askInteger(cli, "Number of contributors", "105", { min: 101 });
    const contributionAmount = await askEthAmount(cli, "Per-contributor amount (ETH)", "0.01");
    const walletFunding = await askEthAmount(cli, "Funding sent to each generated wallet (ETH)", "0.05", { minWei: contributionAmount });
    const durationDays = await askInteger(cli, "Campaign duration (days)", "1", { min: 1 });

    // Create stress campaign
    printStep("Create stress-test campaign");
    await cli.waitForEnter("Press Enter to create stress-test campaign");
    const { campaign, campaignAddress } = await createCampaign(factory, creator, { title: "Batch Refund Stress Demo", metadataRef: "ipfs://batch-refund-stress", goalEth: "1000", durationDays });
    printValue("Campaign", campaignAddress);
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Creation");

    // Bulk fund from generated wallets
    printBanner("Funding campaign with many contributors");
    const wallets = [];
    for (let i = 0; i < contributorCount; i++) {
      const wallet = hre.ethers.Wallet.createRandom().connect(hre.ethers.provider);
      wallets.push(wallet);
      await (await deployer.sendTransaction({ to: wallet.address, value: walletFunding })).wait();
      await (await campaign.connect(wallet).contribute({ value: contributionAmount })).wait();

      const progress = i + 1;
      if (progress % 20 === 0 || progress === contributorCount) {
        console.log(`Contributions processed: ${progress}/${contributorCount}`);
      }
    }

    printValue("Contributor count on-chain", (await campaign.getContributorCount()).toString());
    printValue("Total raised (ETH)", hre.ethers.formatEther(await campaign.totalRaised()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Bulk Contributions", [wallets[0].address, wallets[wallets.length - 1].address]);

    // Move to failed state
    printStep("Advance time past deadline");
    await cli.waitForEnter("Press Enter to move campaign past deadline");
    await increaseTime((durationDays + 1) * 24 * 60 * 60);
    printValue("State after deadline", formatState(await campaign.getState()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot After Deadline", [wallets[0].address, wallets[wallets.length - 1].address]);

    // Process batches
    printBanner("Running batched auto-refunds");
    let autoRefundCalls = 0;
    while (await campaign.nextRefundIndex() < BigInt(contributorCount)) {
      const tx = await campaign.connect(deployer).autoRefundAll();
      const receipt = await tx.wait();
      autoRefundCalls += 1;

      const progressEvents = parseEventLogs(campaign, receipt, "AutoRefundProgress");
      if (progressEvents.length > 0) {
        const event = progressEvents[0];
        printValue(`Batch ${autoRefundCalls}`, `from=${event.args.fromIndex} to=${event.args.toIndex} refunded=${hre.ethers.formatEther(event.args.refundedInBatch)} ETH`);
      } else {
        printValue(`Batch ${autoRefundCalls}`, "No progress event emitted");
      }
    }

    await (await campaign.connect(deployer).autoRefundAll()).wait();
    printValue("Auto-refund calls used", autoRefundCalls);
    printValue("nextRefundIndex", (await campaign.nextRefundIndex()).toString());
    printValue("First contributor remaining (ETH)", hre.ethers.formatEther(await campaign.contributions(wallets[0].address)));
    printValue("Last contributor remaining (ETH)", hre.ethers.formatEther(await campaign.contributions(wallets[wallets.length - 1].address)));
    printValue("Campaign final state", formatState(await campaign.state()));
    await printCampaignSnapshot(campaign, "Campaign Snapshot End of Stress Demo", [wallets[0].address, wallets[wallets.length - 1].address]);

    // Save defaults for later stages
    await writeDemoState({
      stage6CampaignAddress: campaignAddress,
      stage6ContributorCount: contributorCount,
    });

    printBanner("Done");
    printSuccess("Batch refund flow worked as intended across >100 contributors.");
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
