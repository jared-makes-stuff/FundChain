import { Contract, ZeroAddress, formatEther, isAddress, parseEther } from "ethers";
import { FACTORY_ADDRESS, getConfigError } from "./config";

const CAMPAIGN_STATES = ["Active", "Successful", "Failed", "Appealed", "Refunded", "Withdrawn"];

// Minimal ABIs used by the frontend read/write flows
const FACTORY_ABI = ["function CREATOR_STAKE() view returns (uint256)", "function registry() view returns (address)", "function fraudAppealManager() view returns (address)", "function getDeployedCampaigns() view returns (address[])", "function createCampaign(string title, string metadataRef, uint256 goal, uint256 duration) payable returns (address)"];

const USER_REGISTRY_ABI = ["function registerUser(string name, string bioOrAvatar)", "function isRegistered(address user) view returns (bool)", "function getUserProfile(address user) view returns (string name, string bioOrAvatar)"];

const CAMPAIGN_ABI = [
  "function creator() view returns (address)",
  "function title() view returns (string)",
  "function metadataRef() view returns (string)",
  "function creatorStake() view returns (uint256)",
  "function fundingGoal() view returns (uint256)",
  "function deadline() view returns (uint256)",
  "function totalRaised() view returns (uint256)",
  "function getState() view returns (uint8)",
  "function contributions(address user) view returns (uint256)",
  "function topDonors(uint256 index) view returns (address donor, uint256 amount)",
  "function contribute() payable",
  "function withdrawFunds()",
  "function autoRefundAll()",
  "function pullRefund()",
  "event ContributionReceived(address indexed contributor, uint256 amount)",
  "event FundsWithdrawn(address indexed creator, uint256 amount)",
  "event AutoRefunded(uint256 totalRefunded)",
  "event AutoRefundProgress(uint256 indexed fromIndex, uint256 indexed toIndex, uint256 refundedInBatch)",
  "event AppealOutcomeApplied(bool deemedFraud, uint8 resultingState)",
];

const APPEAL_MANAGER_ABI = ["function MIN_APPEAL_STAKE() view returns (uint256)", "function appeals(address campaign) view returns (address reporter, uint256 reporterStake, uint256 totalFraudVotes, uint256 totalValidVotes, bool isResolved, bool deemedFraud, uint256 deadline)", "function fraudStakes(address campaign, address user) view returns (uint256)", "function validStakes(address campaign, address user) view returns (uint256)", "function rewardClaimed(address campaign, address user) view returns (bool)", "function appealFraud(address campaign) payable", "function voteFraud(address campaign, bool isFraud) payable", "function resolveAppeal(address campaign)", "function claimAppealStake(address campaign)"];

export function getEthereum() {
  return typeof window !== "undefined" ? (window.ethereum ?? null) : null;
}

export function getFactoryAddress() {
  const configError = getConfigError();
  if (configError) {
    throw new Error(configError);
  }

  if (!isAddress(FACTORY_ADDRESS)) {
    throw new Error("VITE_CROWDFUND_FACTORY_ADDRESS is not a valid address.");
  }

  return FACTORY_ADDRESS;
}

export function getFactoryContract(runner) {
  return new Contract(getFactoryAddress(), FACTORY_ABI, runner);
}

export async function getCoreContracts(runner) {
  const factory = getFactoryContract(runner);
  const [registryAddress, appealManagerAddress] = await Promise.all([factory.registry(), factory.fraudAppealManager()]);

  return {
    factory,
    registryAddress,
    appealManagerAddress,
    registry: new Contract(registryAddress, USER_REGISTRY_ABI, runner),
    appealManager: new Contract(appealManagerAddress, APPEAL_MANAGER_ABI, runner),
  };
}

export function getCampaignContract(address, runner) {
  return new Contract(address, CAMPAIGN_ABI, runner);
}

export function formatAddress(address) {
  if (!address) return null;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatEth(value, digits = 4) {
  const formatted = Number(formatEther(value ?? 0n));
  return Number.isFinite(formatted) ? formatted.toFixed(digits) : "0.0000";
}

export function parseEth(value) {
  return parseEther(String(value || "0"));
}

export function getCampaignStateLabel(state) {
  return CAMPAIGN_STATES[Number(state)] || "Unknown";
}

export async function loadWalletData(provider, address) {
  const { registry } = await getCoreContracts(provider);
  const balance = await provider.getBalance(address);
  const isRegistered = await registry.isRegistered(address);

  // Profile read only runs if registry says the user exists
  let profile = null;
  if (isRegistered) {
    const [name, bioOrAvatar] = await registry.getUserProfile(address);
    profile = { name, bio: bioOrAvatar };
  }

  return {
    address,
    short: formatAddress(address),
    balance: formatEth(balance),
    isRegistered,
    profile,
  };
}

async function loadTopDonors(campaign) {
  const donors = [];

  // Contract stores a fixed top-10 board
  for (let index = 0; index < 10; index += 1) {
    try {
      const [donor, amount] = await campaign.topDonors(index);
      if (donor === ZeroAddress || amount === 0n) continue;
      donors.push({
        rank: index + 1,
        address: formatAddress(donor),
        fullAddress: donor,
        amountEth: Number(formatEth(amount)),
      });
    } catch {
      break;
    }
  }

  return donors;
}

async function loadContributionEvents(campaign) {
  try {
    const events = await campaign.queryFilter(campaign.filters.ContributionReceived());
    return events.map((event) => ({
      type: "ContributionReceived",
      address: formatAddress(event.args.contributor),
      fullAddress: event.args.contributor,
      amountEth: Number(formatEth(event.args.amount)),
      ts: Date.now(),
      blockNumber: event.blockNumber,
      txHash: event.transactionHash,
    }));
  } catch {
    return [];
  }
}

export async function loadCampaign(provider, address, viewerAddress = null) {
  const campaign = getCampaignContract(address, provider);

  // Fetch all core fields in parallel for UI responsiveness
  const [creator, title, metadataRef, creatorStake, fundingGoal, deadline, totalRaised, state, donors, events, myContribution] = await Promise.all([campaign.creator(), campaign.title(), campaign.metadataRef(), campaign.creatorStake(), campaign.fundingGoal(), campaign.deadline(), campaign.totalRaised(), campaign.getState(), loadTopDonors(campaign), loadContributionEvents(campaign), viewerAddress ? campaign.contributions(viewerAddress) : Promise.resolve(0n)]);

  const goalEth = Number(formatEth(fundingGoal));
  const raisedEth = Number(formatEth(totalRaised));
  const pct = goalEth > 0 ? Math.min(100, Math.round((raisedEth / goalEth) * 100)) : 0;
  const uniqueBackers = new Set(events.map((event) => event.fullAddress.toLowerCase()));

  return {
    address,
    title,
    creator,
    goalEth,
    creatorStakeEth: Number(formatEth(creatorStake)),
    raisedEth,
    pct,
    deadlineMs: Number(deadline) * 1000,
    state: getCampaignStateLabel(state),
    backers: uniqueBackers.size,
    description: metadataRef || "No campaign metadata was provided on-chain.",
    metadataRef,
    donors,
    events: events.slice(-8).reverse(),
    myContributionEth: Number(formatEth(myContribution)),
  };
}

export async function loadCampaigns(provider, viewerAddress = null) {
  const { factory } = await getCoreContracts(provider);
  const addresses = await factory.getDeployedCampaigns();

  const campaigns = await Promise.all(addresses.map((address) => loadCampaign(provider, address, viewerAddress)));

  return campaigns.reverse();
}

export async function loadAppeal(provider, campaignAddress, viewerAddress = null) {
  const { appealManager } = await getCoreContracts(provider);
  const [appealData, minStake] = await Promise.all([appealManager.appeals(campaignAddress), appealManager.MIN_APPEAL_STAKE()]);

  const hasAppeal = appealData.reporter !== ZeroAddress;
  const fraudEth = Number(formatEth(appealData.totalFraudVotes));
  const validEth = Number(formatEth(appealData.totalValidVotes));
  const totalVotes = fraudEth + validEth;

  let myFraudStake = 0;
  let myValidStake = 0;
  let rewardClaimed = false;

  // User-specific stakes/claim flags are optional when viewer is unknown
  if (viewerAddress) {
    const [fraudStake, validStake, claimed] = await Promise.all([appealManager.fraudStakes(campaignAddress, viewerAddress), appealManager.validStakes(campaignAddress, viewerAddress), appealManager.rewardClaimed(campaignAddress, viewerAddress)]);
    myFraudStake = Number(formatEth(fraudStake));
    myValidStake = Number(formatEth(validStake));
    rewardClaimed = claimed;
  }

  return {
    exists: hasAppeal,
    reporter: hasAppeal ? appealData.reporter : null,
    reporterShort: hasAppeal ? formatAddress(appealData.reporter) : null,
    reporterStakeEth: Number(formatEth(appealData.reporterStake)),
    fraudEth,
    validEth,
    fraudPct: totalVotes > 0 ? Math.round((fraudEth / totalVotes) * 100) : 0,
    validPct: totalVotes > 0 ? Math.round((validEth / totalVotes) * 100) : 0,
    deadlineMs: Number(appealData.deadline) * 1000,
    isResolved: appealData.isResolved,
    deemedFraud: appealData.deemedFraud,
    minStakeEth: Number(formatEth(minStake)),
    myFraudStakeEth: myFraudStake,
    myValidStakeEth: myValidStake,
    rewardClaimed,
  };
}
