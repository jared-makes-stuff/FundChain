import hre from "hardhat";
import { openInteractiveSession, printBanner, printStep, printSuccess, printValue } from "./helpers/interactive.mjs";
import { createCampaign, deployCoreSystem, increaseTime, printAppealSnapshot, printCampaignSnapshot, printFactorySnapshot, registerProfiles, summarizeError, tryTx } from "./helpers/system-helpers.mjs";

async function main() {
  const cli = openInteractiveSession();

  try {
    // Deploy and inspect baseline state
    printBanner("Stage 10: Security and revert showcase");
    await cli.waitForEnter("Press Enter to deploy a fresh demo system");
    const { creator, donor1, reporter, outsider, userRegistry, appealManager, factory } = await deployCoreSystem();
    await printFactorySnapshot(factory, "Factory Snapshot Before Security Checks");

    // Guardrail 1
    printBanner("1) Unregistered creator cannot create campaign");
    const creatorStake = await factory.CREATOR_STAKE();
    const unregisteredCreate = await tryTx(factory.connect(outsider).createCampaign("Blocked Campaign", "ipfs://blocked", hre.ethers.parseEther("1"), 86400, { value: creatorStake }));
    printValue("Result", unregisteredCreate.ok ? "Unexpected success" : `Reverted as expected: ${summarizeError(unregisteredCreate.error)}`);

    await registerProfiles(userRegistry, [
      { signer: creator, name: "Creator", bioOrAvatar: "ipfs://creator" },
    ]);

    // Create campaign for remaining checks
    printStep("Create valid campaign for remaining checks");
    await cli.waitForEnter("Press Enter to create a valid campaign");
    const { campaign, campaignAddress } = await createCampaign(factory, creator, { title: "Security Demo Campaign", metadataRef: "ipfs://security-demo", goalEth: "5", durationDays: 2 });
    printValue("Campaign", campaignAddress);
    await printCampaignSnapshot(campaign, "Campaign Snapshot Before Guardrail Checks", [creator.address, donor1.address, reporter.address]);

    // Guardrail 2
    printBanner("2) Withdraw before success is blocked");
    const earlyWithdraw = await tryTx(campaign.connect(creator).withdrawFunds());
    printValue("Result", earlyWithdraw.ok ? "Unexpected success" : `Reverted as expected: ${summarizeError(earlyWithdraw.error)}`);

    // Guardrail 3
    printBanner("3) Appeal stake too low is blocked");
    const lowStakeAppeal = await tryTx(appealManager.connect(reporter).appealFraud(campaignAddress, { value: hre.ethers.parseEther("0.01") }));
    printValue("Result", lowStakeAppeal.ok ? "Unexpected success" : `Reverted as expected: ${summarizeError(lowStakeAppeal.error)}`);

    // Guardrail 4
    printBanner("4) Resolve before voting window ends is blocked");
    await (await appealManager.connect(reporter).appealFraud(campaignAddress, { value: hre.ethers.parseEther("0.1") })).wait();
    await printAppealSnapshot(appealManager, campaignAddress, "Appeal Snapshot After Opening", [reporter.address, donor1.address]);
    const earlyResolve = await tryTx(appealManager.resolveAppeal(campaignAddress));
    printValue("Result", earlyResolve.ok ? "Unexpected success" : `Reverted as expected: ${summarizeError(earlyResolve.error)}`);

    // Guardrail 5
    printBanner("5) Vote after voting deadline is blocked");
    await increaseTime(4 * 24 * 60 * 60);
    const lateVote = await tryTx(appealManager.connect(donor1).voteFraud(campaignAddress, true, { value: hre.ethers.parseEther("0.2") }));
    printValue("Result", lateVote.ok ? "Unexpected success" : `Reverted as expected: ${summarizeError(lateVote.error)}`);

    // Guardrail 6
    printBanner("6) Double claim payout is blocked");
    await printStep("Resolve appeal and perform first claim");
    await (await appealManager.resolveAppeal(campaignAddress)).wait();
    await (await appealManager.connect(reporter).claimAppealStake(campaignAddress)).wait();
    await printAppealSnapshot(appealManager, campaignAddress, "Appeal Snapshot After First Claim", [reporter.address, donor1.address]);
    await printCampaignSnapshot(campaign, "Campaign Snapshot End of Security Demo", [creator.address, donor1.address, reporter.address]);
    const secondClaim = await tryTx(appealManager.connect(reporter).claimAppealStake(campaignAddress));
    printValue("Result", secondClaim.ok ? "Unexpected success" : `Reverted as expected: ${summarizeError(secondClaim.error)}`);

    printBanner("Done");
    printSuccess("Security checks behaved as intended across access control and lifecycle guardrails.");
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
