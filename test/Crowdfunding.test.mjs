import { expect } from "chai";
import hre from "hardhat";

describe("Decentralized Crowdfunding Platform", function () {
  let owner;
  let creator;
  let contributor1;
  let contributor2;
  let reporter;
  let voter;
  let outsider;

  let userRegistry;
  let appealManager;
  let factory;
  let campaignImplementation;
  let creatorStakeRequired;

  // Assertion helper for expected revert strings
  async function expectRevert(txPromise, expectedMessage) {
    let didRevert = false;
    try {
      await txPromise;
    } catch (error) {
      didRevert = true;
      expect(String(error.message)).to.include(expectedMessage);
    }
    expect(didRevert).to.equal(true);
  }

  async function increaseTime(seconds) {
    await hre.network.provider.send("evm_increaseTime", [seconds]);
    await hre.network.provider.send("evm_mine");
  }

  // Deploys a fresh proxy + implementation stack for each test
  async function deploySystem() {
    [owner, creator, contributor1, contributor2, reporter, voter, outsider] = await hre.ethers.getSigners();

    const UserRegistry = await hre.ethers.getContractFactory("UserRegistry");
    userRegistry = await hre.upgrades.deployProxy(UserRegistry, [], { kind: "uups" });

    const FraudAppealManager = await hre.ethers.getContractFactory("FraudAppealManager");
    appealManager = await hre.upgrades.deployProxy(FraudAppealManager, [], { kind: "uups" });

    const Campaign = await hre.ethers.getContractFactory("Campaign");
    campaignImplementation = await Campaign.deploy();
    await campaignImplementation.waitForDeployment();

    const CrowdfundFactory = await hre.ethers.getContractFactory("CrowdfundFactory");
    factory = await hre.upgrades.deployProxy(CrowdfundFactory, [await userRegistry.getAddress(), await appealManager.getAddress(), await campaignImplementation.getAddress()], { kind: "uups" });
    creatorStakeRequired = await factory.CREATOR_STAKE();
  }

  // Registers baseline users used across lifecycle and governance tests
  async function registerCoreUsers() {
    await userRegistry.connect(creator).registerUser("Alice", "ipfs://alice");
    await userRegistry.connect(contributor1).registerUser("Bob", "ipfs://bob");
    await userRegistry.connect(contributor2).registerUser("Charlie", "ipfs://charlie");
    await userRegistry.connect(reporter).registerUser("Dana", "ipfs://dana");
    await userRegistry.connect(voter).registerUser("Eve", "ipfs://eve");
  }

  // Creates one campaign clone through the factory with creator stake
  async function createCampaign({ title = "Project", metadataRef = "ipfs://metadata", goalEth = "10", duration = 7 * 24 * 60 * 60 } = {}) {
    await factory.connect(creator).createCampaign(title, metadataRef, hre.ethers.parseEther(goalEth), duration, {
      value: creatorStakeRequired,
    });

    const campaigns = await factory.getDeployedCampaigns();
    return hre.ethers.getContractAt("Campaign", campaigns[campaigns.length - 1]);
  }

  // Funds ephemeral test wallets so they can contribute
  async function fundWallet(wallet, amountEth = "0.2") {
    await owner.sendTransaction({
      to: wallet.address,
      value: hre.ethers.parseEther(amountEth),
    });
  }

  // Mirrors contract payout math for differential checks
  function calculatePayout(userWinningStake, totalWinningStake, totalLosingStake) {
    if (totalLosingStake === 0n) {
      return userWinningStake;
    }
    return userWinningStake + (userWinningStake * totalLosingStake) / totalWinningStake;
  }

  // Sums selected contributor balances from campaign storage
  async function sumContributions(campaign, addresses) {
    const uniqueAddresses = [...new Set(addresses)];
    let total = 0n;
    for (const address of uniqueAddresses) {
      total += await campaign.contributions(address);
    }
    return total;
  }

  // Checks core accounting invariant for non-withdrawn campaign states
  async function expectBalanceInvariant(campaign, addresses) {
    const outstanding = await sumContributions(campaign, addresses);
    const stake = await campaign.creatorStake();
    const balance = await hre.ethers.provider.getBalance(await campaign.getAddress());
    expect(balance).to.equal(outstanding + stake);
  }

  beforeEach(async function () {
    await deploySystem();
    await registerCoreUsers();
  });

  // Profile creation, validation, and read behavior
  describe("User Registry", function () {
    it("rejects empty name registration", async function () {
      await expectRevert(userRegistry.connect(outsider).registerUser("", "bio"), "Name required");
    });

    it("stores and updates profile data", async function () {
      await userRegistry.connect(outsider).registerUser("First", "avatar1");
      let profile = await userRegistry.getUserProfile(outsider.address);
      expect(profile.name).to.equal("First");
      expect(profile.bioOrAvatar).to.equal("avatar1");

      await userRegistry.connect(outsider).registerUser("Second", "avatar2");
      profile = await userRegistry.getUserProfile(outsider.address);
      expect(profile.name).to.equal("Second");
      expect(profile.bioOrAvatar).to.equal("avatar2");
    });

    it("reverts when reading an unregistered profile", async function () {
      await expectRevert(userRegistry.getUserProfile(outsider.address), "User not registered");
    });
  });

  // Factory input validation, permissions, and clone initialization
  describe("Factory", function () {
    it("enforces campaign creation validation and registration", async function () {
      await expectRevert(
        factory.connect(outsider).createCampaign("x", "ipfs://m", hre.ethers.parseEther("1"), 1, {
          value: creatorStakeRequired,
        }),
        "Creator must register profile first",
      );
      await expectRevert(
        factory.connect(creator).createCampaign("x", "ipfs://m", hre.ethers.parseEther("1"), 1, {
          value: 0n,
        }),
        "Creator stake required",
      );
      await expectRevert(
        factory.connect(creator).createCampaign("", "ipfs://m", hre.ethers.parseEther("1"), 1, {
          value: creatorStakeRequired,
        }),
        "Title required",
      );
      await expectRevert(
        factory.connect(creator).createCampaign("x", "ipfs://m", 0, 1, {
          value: creatorStakeRequired,
        }),
        "Funding goal must be > 0",
      );
      await expectRevert(
        factory.connect(creator).createCampaign("x", "ipfs://m", hre.ethers.parseEther("1"), 0, {
          value: creatorStakeRequired,
        }),
        "Duration must be > 0",
      );
    });

    it("restricts admin updates to owner and validates addresses", async function () {
      await expectRevert(factory.connect(outsider).setFraudAppealManager(outsider.address), "OwnableUnauthorizedAccount");
      await expectRevert(factory.connect(outsider).setCampaignImplementation(await campaignImplementation.getAddress()), "OwnableUnauthorizedAccount");

      await expectRevert(factory.connect(owner).setFraudAppealManager(hre.ethers.ZeroAddress), "Appeal manager address cannot be zero");
      await expectRevert(factory.connect(owner).setCampaignImplementation(hre.ethers.ZeroAddress), "Implementation cannot be zero");
      await expectRevert(factory.connect(owner).setCampaignImplementation(outsider.address), "Implementation must be a contract");
    });

    it("deploys campaign clones with correct initialized data", async function () {
      const goal = hre.ethers.parseEther("7");
      const duration = 3 * 24 * 60 * 60;
      const title = "Water Project";
      const metadataRef = "ipfs://water";

      await factory.connect(creator).createCampaign(title, metadataRef, goal, duration, {
        value: creatorStakeRequired,
      });
      const campaigns = await factory.getDeployedCampaigns();
      expect(campaigns.length).to.equal(1);

      const campaign = await hre.ethers.getContractAt("Campaign", campaigns[0]);
      expect(await factory.campaignCount()).to.equal(1n);
      expect(await factory.getCampaignAddressById(1n)).to.equal(campaigns[0]);
      expect(await campaign.campaignId()).to.equal(1n);
      expect(await campaign.creatorStake()).to.equal(creatorStakeRequired);
      expect(await campaign.creator()).to.equal(creator.address);
      expect(await campaign.title()).to.equal(title);
      expect(await campaign.metadataRef()).to.equal(metadataRef);
      expect(await campaign.fundingGoal()).to.equal(goal);
      expect(await campaign.state()).to.equal(0n);
    });
  });

  // Core funding lifecycle, state transitions, and refund behavior
  describe("Campaign Funding and State", function () {
    it("tracks repeated contributions and top donors correctly", async function () {
      const campaign = await createCampaign();

      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });
      await campaign.connect(contributor2).contribute({ value: hre.ethers.parseEther("2") });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("3") });

      expect(await campaign.totalRaised()).to.equal(hre.ethers.parseEther("6"));
      expect(await campaign.contributions(contributor1.address)).to.equal(hre.ethers.parseEther("4"));
      expect(await campaign.contributions(contributor2.address)).to.equal(hre.ethers.parseEther("2"));

      const top0 = await campaign.topDonors(0);
      const top1 = await campaign.topDonors(1);
      expect(top0.donor).to.equal(contributor1.address);
      expect(top0.amount).to.equal(hre.ethers.parseEther("4"));
      expect(top1.donor).to.equal(contributor2.address);
      expect(top1.amount).to.equal(hre.ethers.parseEther("2"));
    });

    it("rejects zero-value contributions", async function () {
      const campaign = await createCampaign();
      await expectRevert(campaign.connect(contributor1).contribute({ value: 0n }), "Contribution must be > 0");
    });

    it("returns computed state via getState after deadline while stored state remains unchanged until action", async function () {
      const campaign = await createCampaign({ goalEth: "1", duration: 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });

      await increaseTime(61);

      expect(await campaign.state()).to.equal(0n);
      expect(await campaign.getState()).to.equal(1n);
    });

    it("prevents contributions after deadline", async function () {
      const campaign = await createCampaign({ duration: 1 });
      await increaseTime(2);
      await expectRevert(campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("0.1") }), "Invalid state");
    });

    it("allows only creator to withdraw and only after successful completion", async function () {
      const campaign = await createCampaign({ goalEth: "3", duration: 2 * 24 * 60 * 60 });

      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });
      await campaign.connect(contributor2).contribute({ value: hre.ethers.parseEther("2") });

      await expectRevert(campaign.connect(contributor1).withdrawFunds(), "Only creator");
      await expectRevert(campaign.connect(creator).withdrawFunds(), "Invalid state");

      await increaseTime(3 * 24 * 60 * 60);
      await campaign.connect(creator).withdrawFunds();

      expect(await campaign.state()).to.equal(5n);
      expect(await campaign.creatorStake()).to.equal(0n);
      const campaignBalance = await hre.ethers.provider.getBalance(await campaign.getAddress());
      expect(campaignBalance).to.equal(0n);
    });

    it("supports pull refunds after natural failure and prevents double-claim", async function () {
      const campaign = await createCampaign({ goalEth: "10", duration: 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });

      await increaseTime(61);
      const refundTx = await campaign.connect(contributor1).pullRefund();
      const refundReceipt = await refundTx.wait();
      const refundEvent = refundReceipt.logs
        .map((log) => {
          try {
            return campaign.interface.parseLog(log);
          } catch {
            return null;
          }
        })
        .find((parsed) => parsed?.name === "RefundClaimed");

      expect(refundEvent.args.contributor).to.equal(contributor1.address);
      expect(refundEvent.args.amount).to.equal(hre.ethers.parseEther("1"));

      expect(await campaign.contributions(contributor1.address)).to.equal(0n);
      await expectRevert(campaign.connect(contributor1).pullRefund(), "No contribution");
    });

    it("allows creator to reclaim their stake after a naturally failed campaign", async function () {
      const campaign = await createCampaign({ goalEth: "10", duration: 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });

      await increaseTime(61);
      await campaign.autoRefundAll();

      const before = await hre.ethers.provider.getBalance(creator.address);
      const tx = await campaign.connect(creator).reclaimCreatorStake();
      const receipt = await tx.wait();
      const gasCost = receipt.gasUsed * (receipt.gasPrice ?? receipt.effectiveGasPrice);
      const after = await hre.ethers.provider.getBalance(creator.address);

      expect(after + gasCost - before).to.equal(creatorStakeRequired);
      expect(await campaign.creatorStake()).to.equal(0n);
    });

    it("exposes campaign detail query helpers and emits resolution events", async function () {
      const campaign = await createCampaign({ goalEth: "2", duration: 60, title: "Queryable Project", metadataRef: "ipfs://queryable" });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("2") });

      await increaseTime(61);

      const withdrawTx = await campaign.connect(creator).withdrawFunds();
      const withdrawReceipt = await withdrawTx.wait();
      const resolutionEvents = withdrawReceipt.logs
        .map((log) => {
          try {
            return campaign.interface.parseLog(log);
          } catch {
            return null;
          }
        })
        .filter((parsed) => parsed?.name === "CampaignStateResolved");

      expect(resolutionEvents.some((event) => event.args.previousState === 1n && event.args.newState === 5n)).to.equal(true);

      const details = await campaign.getCampaignDetails();
      expect(details.id).to.equal(1n);
      expect(details.campaignCreator).to.equal(creator.address);
      expect(details.campaignTitle).to.equal("Queryable Project");
      expect(details.campaignMetadataRef).to.equal("ipfs://queryable");
      expect(details.goal).to.equal(hre.ethers.parseEther("2"));
      expect(details.raised).to.equal(hre.ethers.parseEther("2"));
      expect(details.currentState).to.equal(5n);
      expect(await campaign.getContribution(contributor1.address)).to.equal(hre.ethers.parseEther("2"));
      expect(await campaign.getContributorCount()).to.equal(1n);
    });

    it("does not allow unauthorized auto-refund while campaign is active", async function () {
      const campaign = await createCampaign({ goalEth: "10", duration: 30 * 24 * 60 * 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });
      await expectRevert(campaign.connect(contributor1).autoRefundAll(), "Cannot refund at this state");
    });
  });

  // Appeal creation, voting, resolution, and payout claims
  describe("Fraud Appeals and Voting", function () {
    it("validates appeal target and minimum stake", async function () {
      const campaign = await createCampaign();

      await expectRevert(appealManager.connect(reporter).appealFraud(hre.ethers.ZeroAddress, { value: hre.ethers.parseEther("0.1") }), "Campaign address cannot be zero");
      await expectRevert(appealManager.connect(reporter).appealFraud(reporter.address, { value: hre.ethers.parseEther("0.1") }), "Campaign must be a contract");
      await expectRevert(appealManager.connect(reporter).appealFraud(await campaign.getAddress(), { value: hre.ethers.parseEther("0.01") }), "Insufficient initial stake");
    });

    it("rejects appeals on campaigns that already naturally failed", async function () {
      const campaign = await createCampaign({ duration: 1 });
      await increaseTime(2);

      await expectRevert(appealManager.connect(reporter).appealFraud(await campaign.getAddress(), { value: hre.ethers.parseEther("0.1") }), "Cannot appeal at this state");
    });

    it("marks campaign as appealed and prevents duplicate appeals", async function () {
      const campaign = await createCampaign({ duration: 10 * 24 * 60 * 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });

      await appealManager.connect(reporter).appealFraud(await campaign.getAddress(), {
        value: hre.ethers.parseEther("0.1"),
      });
      expect(await campaign.state()).to.equal(3n);

      await expectRevert(
        appealManager.connect(contributor1).appealFraud(await campaign.getAddress(), {
          value: hre.ethers.parseEther("0.1"),
        }),
        "Appeal already exists",
      );
    });

    it("enforces vote and resolve preconditions", async function () {
      const campaign = await createCampaign({ duration: 10 * 24 * 60 * 60 });

      await expectRevert(appealManager.connect(voter).voteFraud(await campaign.getAddress(), true, { value: hre.ethers.parseEther("0.1") }), "No active appeal");

      await appealManager.connect(reporter).appealFraud(await campaign.getAddress(), {
        value: hre.ethers.parseEther("0.1"),
      });

      await expectRevert(appealManager.connect(voter).voteFraud(await campaign.getAddress(), true, { value: 0n }), "Must stake to vote");
      await expectRevert(appealManager.connect(voter).resolveAppeal(await campaign.getAddress()), "Voting period active");

      await increaseTime(4 * 24 * 60 * 60);
      await appealManager.connect(voter).resolveAppeal(await campaign.getAddress());
      await expectRevert(appealManager.connect(voter).resolveAppeal(await campaign.getAddress()), "Already resolved");
      await expectRevert(appealManager.connect(voter).voteFraud(await campaign.getAddress(), true, { value: hre.ethers.parseEther("0.1") }), "Already resolved");
    });

    it("restores campaign to Active when not-fraud wins before deadline", async function () {
      const campaign = await createCampaign({ duration: 10 * 24 * 60 * 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });

      await appealManager.connect(reporter).appealFraud(await campaign.getAddress(), {
        value: hre.ethers.parseEther("0.1"),
      });
      await appealManager.connect(voter).voteFraud(await campaign.getAddress(), false, {
        value: hre.ethers.parseEther("0.3"),
      });

      await increaseTime(4 * 24 * 60 * 60);
      await appealManager.resolveAppeal(await campaign.getAddress());

      expect(await campaign.state()).to.equal(0n);
      await campaign.connect(contributor2).contribute({ value: hre.ethers.parseEther("0.25") });
      await expectRevert(campaign.connect(contributor1).pullRefund(), "Not refund state");
    });

    it("restores campaign to Failed when not-fraud wins after deadline with unmet goal", async function () {
      const campaign = await createCampaign({ goalEth: "5", duration: 2 * 24 * 60 * 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });

      await appealManager.connect(reporter).appealFraud(await campaign.getAddress(), {
        value: hre.ethers.parseEther("0.1"),
      });
      await appealManager.connect(voter).voteFraud(await campaign.getAddress(), false, {
        value: hre.ethers.parseEther("0.2"),
      });

      await increaseTime(4 * 24 * 60 * 60);
      await appealManager.resolveAppeal(await campaign.getAddress());

      expect(await campaign.state()).to.equal(2n);
      await campaign.connect(contributor1).pullRefund();
      expect(await campaign.contributions(contributor1.address)).to.equal(0n);
    });

    it("processes fraud outcome and stake claims with expected payout math", async function () {
      const campaign = await createCampaign({ duration: 30 * 24 * 60 * 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });
      await campaign.connect(contributor2).contribute({ value: hre.ethers.parseEther("2") });

      await appealManager.connect(reporter).appealFraud(await campaign.getAddress(), {
        value: hre.ethers.parseEther("0.2"),
      });
      await appealManager.connect(voter).voteFraud(await campaign.getAddress(), true, {
        value: hre.ethers.parseEther("0.4"),
      });
      await appealManager.connect(contributor2).voteFraud(await campaign.getAddress(), false, {
        value: hre.ethers.parseEther("0.1"),
      });

      await increaseTime(4 * 24 * 60 * 60);
      await appealManager.resolveAppeal(await campaign.getAddress());

      expect(await campaign.state()).to.equal(4n);
      expect(await appealManager.creatorStakePool(await campaign.getAddress())).to.equal(creatorStakeRequired);
      expect(await campaign.creatorStake()).to.equal(0n);
      expect(await campaign.contributions(contributor1.address)).to.equal(0n);
      expect(await campaign.contributions(contributor2.address)).to.equal(0n);

      // Reference payout math mirrors manager distribution logic
      const reporterStake = hre.ethers.parseEther("0.2");
      const voterStake = hre.ethers.parseEther("0.4");
      const fraudTotal = reporterStake + voterStake;
      const validTotal = hre.ethers.parseEther("0.1") + creatorStakeRequired;

      const expectedReporterPayout = reporterStake + (reporterStake * validTotal) / fraudTotal;
      const expectedVoterPayout = voterStake + (voterStake * validTotal) / fraudTotal;

      const reporterBefore = await hre.ethers.provider.getBalance(reporter.address);
      const reporterTx = await appealManager.connect(reporter).claimAppealStake(await campaign.getAddress());
      const reporterReceipt = await reporterTx.wait();
      const reporterGasCost = reporterReceipt.gasUsed * (reporterReceipt.gasPrice ?? reporterReceipt.effectiveGasPrice);
      const reporterAfter = await hre.ethers.provider.getBalance(reporter.address);
      expect(reporterAfter + reporterGasCost - reporterBefore).to.equal(expectedReporterPayout);

      const voterBefore = await hre.ethers.provider.getBalance(voter.address);
      const voterTx = await appealManager.connect(voter).claimAppealStake(await campaign.getAddress());
      const voterReceipt = await voterTx.wait();
      const voterGasCost = voterReceipt.gasUsed * (voterReceipt.gasPrice ?? voterReceipt.effectiveGasPrice);
      const voterAfter = await hre.ethers.provider.getBalance(voter.address);
      expect(voterAfter + voterGasCost - voterBefore).to.equal(expectedVoterPayout);

      await expectRevert(appealManager.connect(reporter).claimAppealStake(await campaign.getAddress()), "Already claimed");
      await expectRevert(appealManager.connect(contributor2).claimAppealStake(await campaign.getAddress()), "No winning stake");
    });

    it("returns original stake when winner has no opposing side", async function () {
      const campaign = await createCampaign({ duration: 30 * 24 * 60 * 60 });
      await appealManager.connect(reporter).appealFraud(await campaign.getAddress(), {
        value: hre.ethers.parseEther("0.15"),
      });

      await increaseTime(4 * 24 * 60 * 60);
      await appealManager.resolveAppeal(await campaign.getAddress());

      const before = await hre.ethers.provider.getBalance(reporter.address);
      const tx = await appealManager.connect(reporter).claimAppealStake(await campaign.getAddress());
      const receipt = await tx.wait();
      const gasCost = receipt.gasUsed * (receipt.gasPrice ?? receipt.effectiveGasPrice);
      const after = await hre.ethers.provider.getBalance(reporter.address);
      expect(after + gasCost - before).to.equal(hre.ethers.parseEther("0.15") + creatorStakeRequired);
    });

    it("rejects stake claim before resolution or for unknown appeals", async function () {
      const campaign = await createCampaign();

      await expectRevert(appealManager.connect(reporter).claimAppealStake(await campaign.getAddress()), "Appeal does not exist");

      await appealManager.connect(reporter).appealFraud(await campaign.getAddress(), {
        value: hre.ethers.parseEther("0.1"),
      });

      await expectRevert(appealManager.connect(reporter).claimAppealStake(await campaign.getAddress()), "Appeal not resolved");
    });
  });

  // Proxy upgrade paths with storage/data continuity checks
  describe("UUPS Upgrades", function () {
    it("upgrades UserRegistry proxy while preserving profile data", async function () {
      const proxyAddress = await userRegistry.getAddress();
      const implementationBefore = await hre.upgrades.erc1967.getImplementationAddress(proxyAddress);

      const UserRegistryV2 = await hre.ethers.getContractFactory("UserRegistryV2");
      const upgradedRegistry = await hre.upgrades.upgradeProxy(proxyAddress, UserRegistryV2);
      const implementationAfter = await hre.upgrades.erc1967.getImplementationAddress(proxyAddress);

      expect(await upgradedRegistry.getAddress()).to.equal(proxyAddress);
      expect(implementationAfter).to.not.equal(implementationBefore);
      expect(await upgradedRegistry.version()).to.equal("UserRegistryV2");

      const profile = await upgradedRegistry.getUserProfile(creator.address);
      expect(profile.name).to.equal("Alice");
      expect(profile.bioOrAvatar).to.equal("ipfs://alice");
    });

    it("upgrades factory proxy and keeps campaign state intact", async function () {
      await createCampaign({ title: "Pre-Upgrade Campaign" });
      expect(await factory.campaignCount()).to.equal(1n);

      const proxyAddress = await factory.getAddress();
      const implementationBefore = await hre.upgrades.erc1967.getImplementationAddress(proxyAddress);
      const FactoryV2 = await hre.ethers.getContractFactory("CrowdfundFactoryV2");
      const upgradedFactory = await hre.upgrades.upgradeProxy(proxyAddress, FactoryV2);
      const implementationAfter = await hre.upgrades.erc1967.getImplementationAddress(proxyAddress);

      expect(await upgradedFactory.getAddress()).to.equal(proxyAddress);
      expect(implementationAfter).to.not.equal(implementationBefore);
      expect(await upgradedFactory.version()).to.equal("CrowdfundFactoryV2");
      expect(await upgradedFactory.campaignCount()).to.equal(1n);

      await upgradedFactory.connect(creator).createCampaign("Post-Upgrade Campaign", "ipfs://post-upgrade", hre.ethers.parseEther("1"), 7 * 24 * 60 * 60, { value: creatorStakeRequired });
      expect(await upgradedFactory.campaignCount()).to.equal(2n);
    });

    it("upgrades appeal manager proxy and preserves existing appeal records", async function () {
      const campaign = await createCampaign({ duration: 10 * 24 * 60 * 60 });
      await appealManager.connect(reporter).appealFraud(await campaign.getAddress(), {
        value: hre.ethers.parseEther("0.1"),
      });

      const proxyAddress = await appealManager.getAddress();
      const implementationBefore = await hre.upgrades.erc1967.getImplementationAddress(proxyAddress);
      const AppealManagerV2 = await hre.ethers.getContractFactory("FraudAppealManagerV2");
      const upgradedAppealManager = await hre.upgrades.upgradeProxy(proxyAddress, AppealManagerV2);
      const implementationAfter = await hre.upgrades.erc1967.getImplementationAddress(proxyAddress);

      expect(await upgradedAppealManager.getAddress()).to.equal(proxyAddress);
      expect(implementationAfter).to.not.equal(implementationBefore);
      expect(await upgradedAppealManager.version()).to.equal("FraudAppealManagerV2");

      const persistedAppeal = await upgradedAppealManager.appeals(await campaign.getAddress());
      expect(persistedAppeal.reporter).to.equal(reporter.address);
      expect(persistedAppeal.totalFraudVotes).to.equal(hre.ethers.parseEther("0.1"));
    });
  });

  // Refund batching behavior under contributor-list pressure
  describe("Batched Auto-Refund", function () {
    it("refunds in multiple calls when contributor count exceeds batch size", async function () {
      const contributorCount = 105;
      const campaign = await createCampaign({ goalEth: "1000", duration: 24 * 60 * 60 });
      const wallets = [];

      for (let i = 0; i < contributorCount; i++) {
        const wallet = hre.ethers.Wallet.createRandom().connect(hre.ethers.provider);
        wallets.push(wallet);
        await fundWallet(wallet, "0.3");
        await campaign.connect(wallet).contribute({ value: hre.ethers.parseEther("0.01") });
      }

      await increaseTime(2 * 24 * 60 * 60);

      await campaign.connect(contributor1).autoRefundAll();
      expect(await campaign.state()).to.equal(4n);
      expect(await campaign.nextRefundIndex()).to.equal(100n);
      expect(await campaign.contributions(wallets[0].address)).to.equal(0n);
      expect(await campaign.contributions(wallets[104].address)).to.equal(hre.ethers.parseEther("0.01"));

      await campaign.connect(contributor2).autoRefundAll();
      expect(await campaign.nextRefundIndex()).to.equal(BigInt(contributorCount));
      expect(await campaign.contributions(wallets[104].address)).to.equal(0n);

      await campaign.connect(contributor2).autoRefundAll();
      expect(await campaign.nextRefundIndex()).to.equal(BigInt(contributorCount));
    });

    it("keeps contributor list unique for repeated donor and advances refund index accordingly", async function () {
      const campaign = await createCampaign({ goalEth: "100", duration: 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });
      await campaign.connect(contributor2).contribute({ value: hre.ethers.parseEther("1") });

      await increaseTime(61);
      await campaign.autoRefundAll();

      expect(await campaign.nextRefundIndex()).to.equal(2n);
      expect(await campaign.contributions(contributor1.address)).to.equal(0n);
      expect(await campaign.contributions(contributor2.address)).to.equal(0n);
    });
  });

  // Balance and stake conservation across failure and fraud flows
  describe("Accounting Invariants", function () {
    it("preserves balance = outstanding contributions + creator stake through refund lifecycle", async function () {
      const campaign = await createCampaign({ goalEth: "10", duration: 120 });
      const trackedAddresses = [creator.address, contributor1.address, contributor2.address, reporter.address];

      // Invariant: contract balance equals outstanding contributions plus creator stake
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1.5") });
      await campaign.connect(contributor2).contribute({ value: hre.ethers.parseEther("0.75") });
      await campaign.connect(reporter).contribute({ value: hre.ethers.parseEther("0.25") });
      await expectBalanceInvariant(campaign, trackedAddresses);

      await increaseTime(121);
      await campaign.connect(contributor1).pullRefund();
      await expectBalanceInvariant(campaign, trackedAddresses);

      await campaign.connect(contributor2).autoRefundAll();
      await expectBalanceInvariant(campaign, trackedAddresses);

      await campaign.connect(creator).reclaimCreatorStake();
      await expectBalanceInvariant(campaign, trackedAddresses);
      expect(await hre.ethers.provider.getBalance(await campaign.getAddress())).to.equal(0n);
    });

    it("conserves fraud-appeal stake pool before and after winner claims", async function () {
      const campaign = await createCampaign({ duration: 30 * 24 * 60 * 60 });
      await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });
      await campaign.connect(contributor2).contribute({ value: hre.ethers.parseEther("0.5") });

      const reporterStake = hre.ethers.parseEther("0.2");
      const fraudVoterStake = hre.ethers.parseEther("0.4");
      const validVoterStake = hre.ethers.parseEther("0.3");

      await appealManager.connect(reporter).appealFraud(await campaign.getAddress(), { value: reporterStake });
      await appealManager.connect(voter).voteFraud(await campaign.getAddress(), true, { value: fraudVoterStake });
      await appealManager.connect(contributor2).voteFraud(await campaign.getAddress(), false, { value: validVoterStake });

      await increaseTime(4 * 24 * 60 * 60);
      await appealManager.resolveAppeal(await campaign.getAddress());

      expect(await campaign.state()).to.equal(4n);
      expect(await campaign.creatorStake()).to.equal(0n);
      expect(await campaign.contributions(contributor1.address)).to.equal(0n);
      expect(await campaign.contributions(contributor2.address)).to.equal(0n);
      expect(await hre.ethers.provider.getBalance(await campaign.getAddress())).to.equal(0n);

      // Invariant: manager funds equal winner payouts plus bounded integer-division dust
      const totalFraudStake = reporterStake + fraudVoterStake;
      const totalLosingStake = validVoterStake + creatorStakeRequired;
      const expectedReporterPayout = calculatePayout(reporterStake, totalFraudStake, totalLosingStake);
      const expectedVoterPayout = calculatePayout(fraudVoterStake, totalFraudStake, totalLosingStake);

      const managerAddress = await appealManager.getAddress();
      const managerBeforeClaims = await hre.ethers.provider.getBalance(managerAddress);
      expect(managerBeforeClaims).to.equal(totalFraudStake + totalLosingStake);

      const reporterBefore = await hre.ethers.provider.getBalance(reporter.address);
      const reporterTx = await appealManager.connect(reporter).claimAppealStake(await campaign.getAddress());
      const reporterReceipt = await reporterTx.wait();
      const reporterGasCost = reporterReceipt.gasUsed * (reporterReceipt.gasPrice ?? reporterReceipt.effectiveGasPrice);
      const reporterAfter = await hre.ethers.provider.getBalance(reporter.address);
      expect(reporterAfter + reporterGasCost - reporterBefore).to.equal(expectedReporterPayout);

      const voterBefore = await hre.ethers.provider.getBalance(voter.address);
      const voterTx = await appealManager.connect(voter).claimAppealStake(await campaign.getAddress());
      const voterReceipt = await voterTx.wait();
      const voterGasCost = voterReceipt.gasUsed * (voterReceipt.gasPrice ?? voterReceipt.effectiveGasPrice);
      const voterAfter = await hre.ethers.provider.getBalance(voter.address);
      expect(voterAfter + voterGasCost - voterBefore).to.equal(expectedVoterPayout);

      const managerAfterClaims = await hre.ethers.provider.getBalance(managerAddress);
      expect(managerAfterClaims).to.equal(managerBeforeClaims - expectedReporterPayout - expectedVoterPayout);
      expect(managerAfterClaims <= 1n).to.equal(true);
    });
  });

  // Large-scale and randomized transition safety coverage
  describe("Stress and Fuzz", function () {
    it("processes 500+ contributors across bounded refund batches", async function () {
      this.timeout(240_000);

      const contributorCount = 505;
      const campaign = await createCampaign({ goalEth: "1000", duration: 24 * 60 * 60 });
      const wallets = [];

      for (let i = 0; i < contributorCount; i++) {
        const wallet = hre.ethers.Wallet.createRandom().connect(hre.ethers.provider);
        wallets.push(wallet);
        await fundWallet(wallet, "0.03");
        await campaign.connect(wallet).contribute({ value: hre.ethers.parseEther("0.001") });
      }

      await increaseTime(2 * 24 * 60 * 60);

      let batchCalls = 0;
      while ((await campaign.nextRefundIndex()) < BigInt(contributorCount)) {
        await campaign.connect(contributor1).autoRefundAll();
        batchCalls += 1;
        expect((await campaign.nextRefundIndex()) <= BigInt(contributorCount)).to.equal(true);
      }

      expect(batchCalls).to.equal(6);
      expect(await campaign.nextRefundIndex()).to.equal(BigInt(contributorCount));
      expect(await campaign.contributions(wallets[0].address)).to.equal(0n);
      expect(await campaign.contributions(wallets[250].address)).to.equal(0n);
      expect(await campaign.contributions(wallets[504].address)).to.equal(0n);

      await campaign.connect(contributor2).autoRefundAll();
      expect(await campaign.nextRefundIndex()).to.equal(BigInt(contributorCount));
    });

    it("passes deterministic randomized transition sequences with valid terminal invariants", async function () {
      const campaign = await createCampaign({ goalEth: "5", duration: 2 * 24 * 60 * 60 });
      const campaignAddress = await campaign.getAddress();
      const actors = [creator, contributor1, contributor2, reporter, voter, outsider];
      const trackedAddresses = actors.map((actor) => actor.address);
      const revertAllowlist = [
        "Invalid state",
        "Appeal already exists",
        "Cannot appeal at this state",
        "No active appeal",
        "Already resolved",
        "Voting period ended",
        "Voting period active",
        "Must stake to vote",
        "Cannot refund at this state",
        "Not refund state",
        "No contribution",
        "Only creator",
        "Creator stake not claimable",
        "No creator stake",
      ];

      // Deterministic LCG keeps randomized actions reproducible
      let seed = 0x1234_5678n;
      const nextRand = () => {
        seed = (1_664_525n * seed + 1_013_904_223n) % 4_294_967_296n;
        return Number(seed);
      };

      const executeWithExpectedReverts = async (txFactory) => {
        try {
          const tx = await txFactory();
          if (tx?.wait) {
            await tx.wait();
          }
        // Every revert here must be an expected guard-path
        } catch (error) {
          const message = String(error.message);
          expect(revertAllowlist.some((expected) => message.includes(expected)), `Unexpected revert: ${message}`).to.equal(true);
        }
      };

      for (let step = 0; step < 40; step++) {
        const action = nextRand() % 9;
        const actor = actors[nextRand() % actors.length];
        const isFraudVote = (nextRand() % 2) === 0;

        if (action === 0) {
          await executeWithExpectedReverts(() => campaign.connect(actor).contribute({ value: hre.ethers.parseEther("0.01") }));
        } else if (action === 1) {
          await increaseTime((nextRand() % 6 + 1) * 60 * 60);
        } else if (action === 2) {
          await executeWithExpectedReverts(() => appealManager.connect(actor).appealFraud(campaignAddress, { value: hre.ethers.parseEther("0.1") }));
        } else if (action === 3) {
          await executeWithExpectedReverts(() => appealManager.connect(actor).voteFraud(campaignAddress, isFraudVote, { value: hre.ethers.parseEther("0.03") }));
        } else if (action === 4) {
          await executeWithExpectedReverts(() => appealManager.connect(actor).resolveAppeal(campaignAddress));
        } else if (action === 5) {
          await executeWithExpectedReverts(() => campaign.connect(actor).autoRefundAll());
        } else if (action === 6) {
          await executeWithExpectedReverts(() => campaign.connect(actor).pullRefund());
        } else if (action === 7) {
          await executeWithExpectedReverts(() => campaign.connect(creator).withdrawFunds());
        } else {
          await executeWithExpectedReverts(() => campaign.connect(creator).reclaimCreatorStake());
        }

        const storedState = await campaign.state();
        const computedState = await campaign.getState();
        expect(storedState <= 5n).to.equal(true);
        expect(computedState <= 5n).to.equal(true);

        // Non-withdrawn states keep escrow accounting intact
        if (storedState !== 5n) {
          await expectBalanceInvariant(campaign, trackedAddresses);
        } else {
          expect(await campaign.creatorStake()).to.equal(0n);
          expect(await hre.ethers.provider.getBalance(await campaign.getAddress())).to.equal(0n);
        }
      }
    });
  });

  // Regression guardrails for high-frequency operations
  describe("Gas Regression", function () {
    it("keeps gas usage under ceilings for critical operations", async function () {
      const createTx = await factory.connect(creator).createCampaign("Gas Campaign", "ipfs://gas", hre.ethers.parseEther("2"), 60, { value: creatorStakeRequired });
      const createReceipt = await createTx.wait();
      const campaignAddress = (await factory.getDeployedCampaigns())[0];
      const campaign = await hre.ethers.getContractAt("Campaign", campaignAddress);

      const contributeTx = await campaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("2") });
      const contributeReceipt = await contributeTx.wait();

      await increaseTime(61);
      const withdrawTx = await campaign.connect(creator).withdrawFunds();
      const withdrawReceipt = await withdrawTx.wait();

      const appealCampaign = await createCampaign({ title: "Gas Appeal Campaign", duration: 10 * 24 * 60 * 60 });
      const appealTx = await appealManager.connect(reporter).appealFraud(await appealCampaign.getAddress(), { value: hre.ethers.parseEther("0.1") });
      const appealReceipt = await appealTx.wait();
      const voteTx = await appealManager.connect(voter).voteFraud(await appealCampaign.getAddress(), true, { value: hre.ethers.parseEther("0.2") });
      const voteReceipt = await voteTx.wait();
      const counterVoteTx = await appealManager.connect(contributor2).voteFraud(await appealCampaign.getAddress(), false, { value: hre.ethers.parseEther("0.05") });
      await counterVoteTx.wait();

      await increaseTime(4 * 24 * 60 * 60);
      const resolveTx = await appealManager.connect(outsider).resolveAppeal(await appealCampaign.getAddress());
      const resolveReceipt = await resolveTx.wait();

      const refundCampaign = await createCampaign({ title: "Gas Refund Campaign", goalEth: "100", duration: 60 });
      await refundCampaign.connect(contributor1).contribute({ value: hre.ethers.parseEther("1") });
      await increaseTime(61);
      const autoRefundTx = await refundCampaign.connect(contributor2).autoRefundAll();
      const autoRefundReceipt = await autoRefundTx.wait();

      // Conservative ceilings; tighten after stable baselines if needed
      expect(createReceipt.gasUsed <= 900_000n).to.equal(true);
      expect(contributeReceipt.gasUsed <= 220_000n).to.equal(true);
      expect(withdrawReceipt.gasUsed <= 150_000n).to.equal(true);
      expect(appealReceipt.gasUsed <= 260_000n).to.equal(true);
      expect(voteReceipt.gasUsed <= 130_000n).to.equal(true);
      expect(resolveReceipt.gasUsed <= 420_000n).to.equal(true);
      expect(autoRefundReceipt.gasUsed <= 300_000n).to.equal(true);
    });
  });

  // Off-chain reference math must match on-chain payout outcomes
  describe("Differential Payout Validation", function () {
    it("matches off-chain payout reference for fraud-wins and valid-wins branches", async function () {
      // Net received = balance delta plus transaction gas paid
      const claimAndComputeReceived = async (signer, campaignAddress) => {
        const before = await hre.ethers.provider.getBalance(signer.address);
        const tx = await appealManager.connect(signer).claimAppealStake(campaignAddress);
        const receipt = await tx.wait();
        const gasCost = receipt.gasUsed * (receipt.gasPrice ?? receipt.effectiveGasPrice);
        const after = await hre.ethers.provider.getBalance(signer.address);
        return after + gasCost - before;
      };

      const fraudCampaign = await createCampaign({ title: "Fraud Differential", duration: 30 * 24 * 60 * 60 });
      const fraudAddress = await fraudCampaign.getAddress();
      const fraudReporterStake = hre.ethers.parseEther("0.25");
      const fraudVoterStake = hre.ethers.parseEther("0.15");
      const fraudLoserStake = hre.ethers.parseEther("0.2");

      await appealManager.connect(reporter).appealFraud(fraudAddress, { value: fraudReporterStake });
      await appealManager.connect(voter).voteFraud(fraudAddress, true, { value: fraudVoterStake });
      await appealManager.connect(contributor2).voteFraud(fraudAddress, false, { value: fraudLoserStake });

      await increaseTime(4 * 24 * 60 * 60);
      await appealManager.resolveAppeal(fraudAddress);

      const fraudWinningTotal = fraudReporterStake + fraudVoterStake;
      const fraudLosingTotal = fraudLoserStake + creatorStakeRequired;
      const expectedFraudReporterPayout = calculatePayout(fraudReporterStake, fraudWinningTotal, fraudLosingTotal);
      const expectedFraudVoterPayout = calculatePayout(fraudVoterStake, fraudWinningTotal, fraudLosingTotal);

      expect(await claimAndComputeReceived(reporter, fraudAddress)).to.equal(expectedFraudReporterPayout);
      expect(await claimAndComputeReceived(voter, fraudAddress)).to.equal(expectedFraudVoterPayout);
      await expectRevert(appealManager.connect(contributor2).claimAppealStake(fraudAddress), "No winning stake");

      const validCampaign = await createCampaign({ title: "Valid Differential", duration: 30 * 24 * 60 * 60 });
      const validAddress = await validCampaign.getAddress();
      const validFraudStake = hre.ethers.parseEther("0.1");
      const validVoterStakeA = hre.ethers.parseEther("0.25");
      const validVoterStakeB = hre.ethers.parseEther("0.15");

      await appealManager.connect(reporter).appealFraud(validAddress, { value: validFraudStake });
      await appealManager.connect(voter).voteFraud(validAddress, false, { value: validVoterStakeA });
      await appealManager.connect(contributor1).voteFraud(validAddress, false, { value: validVoterStakeB });

      await increaseTime(4 * 24 * 60 * 60);
      await appealManager.resolveAppeal(validAddress);

      const validWinningTotal = validVoterStakeA + validVoterStakeB;
      const validLosingTotal = validFraudStake;
      const expectedValidPayoutA = calculatePayout(validVoterStakeA, validWinningTotal, validLosingTotal);
      const expectedValidPayoutB = calculatePayout(validVoterStakeB, validWinningTotal, validLosingTotal);

      expect(await claimAndComputeReceived(voter, validAddress)).to.equal(expectedValidPayoutA);
      expect(await claimAndComputeReceived(contributor1, validAddress)).to.equal(expectedValidPayoutB);
      await expectRevert(appealManager.connect(reporter).claimAppealStake(validAddress), "No winning stake");
    });
  });
});
