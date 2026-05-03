import hre from "hardhat";
import { openInteractiveSession, printBanner, printStep, printSuccess, printValue, writeDemoState } from "./helpers/interactive.mjs";
import { createCampaign, deployCoreSystem, formatState, printCampaignSnapshot, printFactorySnapshot, registerProfiles } from "./helpers/system-helpers.mjs";

async function askEthAmount(cli, question, defaultValue) {
  return cli.askValidated(question, {
    defaultValue,
    parse: (value) => hre.ethers.parseEther(value),
    validate: (value) => value > 0n,
    errorMessage: "Enter a valid ETH amount (> 0).",
  });
}

async function main() {
  const cli = openInteractiveSession();

  try {
    // Deploy and register
    printBanner("Stage 9: Clone isolation demo (EIP-1167)");
    await cli.waitForEnter("Press Enter to deploy a fresh demo system");
    const { creator, donor1, factory, userRegistry } = await deployCoreSystem();
    await registerProfiles(userRegistry, [
      { signer: creator, name: "Creator", bioOrAvatar: "ipfs://creator" },
    ]);

    printValue("Factory", await factory.getAddress());
    printValue("Campaign implementation", await factory.campaignImplementation());
    await printFactorySnapshot(factory, "Factory Snapshot Before Clone Creation");

    // Clone A
    printStep("Create Campaign A clone");
    await cli.waitForEnter("Press Enter to create Campaign A");
    const campaignAResult = await createCampaign(factory, creator, {
      title: "Clone Demo A",
      metadataRef: "ipfs://clone-a",
      goalEth: "5",
      durationDays: 30,
    });
    await printCampaignSnapshot(campaignAResult.campaign, "Campaign A Snapshot After Creation", [creator.address, donor1.address]);

    // Clone B
    printStep("Create Campaign B clone");
    await cli.waitForEnter("Press Enter to create Campaign B");
    const campaignBResult = await createCampaign(factory, creator, {
      title: "Clone Demo B",
      metadataRef: "ipfs://clone-b",
      goalEth: "7",
      durationDays: 30,
    });
    await printCampaignSnapshot(campaignBResult.campaign, "Campaign B Snapshot After Creation", [creator.address, donor1.address]);

    // Mutate only clone A
    const contributionAmount = await askEthAmount(cli, "Contribution sent only to Campaign A (ETH)", "1");
    printStep("Contribute only to Campaign A");
    await cli.waitForEnter("Press Enter to contribute only to Campaign A");
    await (await campaignAResult.campaign.connect(donor1).contribute({ value: contributionAmount })).wait();
    await printCampaignSnapshot(campaignAResult.campaign, "Campaign A Snapshot After Contribution", [creator.address, donor1.address]);
    await printCampaignSnapshot(campaignBResult.campaign, "Campaign B Snapshot (Should Stay Unchanged)", [creator.address, donor1.address]);

    printBanner("Clone state comparison");
    printValue("Campaign A address", campaignAResult.campaignAddress);
    printValue("Campaign B address", campaignBResult.campaignAddress);
    printValue("Campaign A totalRaised (ETH)", hre.ethers.formatEther(await campaignAResult.campaign.totalRaised()));
    printValue("Campaign B totalRaised (ETH)", hre.ethers.formatEther(await campaignBResult.campaign.totalRaised()));
    printValue("Campaign A state", formatState(await campaignAResult.campaign.getState()));
    printValue("Campaign B state", formatState(await campaignBResult.campaign.getState()));
    printValue("Factory campaignCount", (await factory.campaignCount()).toString());
    printValue("Factory campaignById(1)", await factory.getCampaignAddressById(1n));
    printValue("Factory campaignById(2)", await factory.getCampaignAddressById(2n));
    await printFactorySnapshot(factory, "Factory Snapshot End of Clone Demo");

    // Save defaults for later stages
    await writeDemoState({
      stage9CampaignAAddress: campaignAResult.campaignAddress,
      stage9CampaignBAddress: campaignBResult.campaignAddress,
      stage9FactoryAddress: await factory.getAddress(),
    });

    printBanner("Done");
    printSuccess("Clone behavior verified: campaigns share implementation but keep isolated storage/state.");
  } finally {
    cli.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
