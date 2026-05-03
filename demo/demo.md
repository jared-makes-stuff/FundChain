# Demo Scripts Guide

This folder contains interactive Hardhat demos for the crowdfunding contracts.

## Folder Layout

- `01` to `10`: runnable stage scripts in presentation order
- `helpers/`: shared prompt and system helper modules used by stage scripts
- `upgrades/`: demo-only V2 Solidity contracts used in the upgrade demo
- `README.md`: this guide

## Prerequisites

- Node.js installed
- Dependencies installed in repo root
- Run commands from the repository root

## One-Time Setup

```bash
npm install
npm run compile
```

## Start Local Chain

Keep this running in Terminal A:

```bash
npx hardhat node
```

All demo commands below should be run in Terminal B.

## Interactive Behavior

- Every script is interactive.
- Press `Enter` to continue to the next step.
- Press `Enter` at prompts to accept defaults.
- Type your own values to customize the flow.
- Scripts now print contract snapshots after major steps so state changes are visible throughout the demo.

### Color Legend
- `cyan` banners: section/phase headers
- `blue` lines starting with `>>`: next actionable step
- `yellow: white` key-value lines: contract/state data
- `green` lines starting with `OK`: successful outcomes
- `yellow` lines starting with `WARN`: skips or unexpected-but-handled conditions

The demos store latest addresses in `demo/.demo-state.json` for default reuse.

## Core Walkthrough (Recommended Order)

```bash
npm run demo:stage1 -- --network localhost
npm run demo:stage2 -- --network localhost
npm run demo:stage3 -- --network localhost
```

### Stage 1
- Deploys `UserRegistry`, `FraudAppealManager`, `Campaign` implementation, and `CrowdfundFactory`
- Registers demo users
- Prints contract addresses

### Stage 2
- Creates a campaign
- Accepts contributions
- Advances time
- Optionally performs creator withdrawal

### Stage 3
- Runs fraud appeal flow
- Accepts votes
- Resolves appeal
- Optionally claims payout

If Stage 3 shows a default campaign address and you want a fresh campaign, enter `-` at the campaign prompt.

## Additional Demos

```bash
npm run demo:stage4 -- --network localhost
npm run demo:stage5 -- --network localhost
npm run demo:stage6 -- --network localhost
npm run demo:stage7 -- --network localhost
npm run demo:stage8 -- --network localhost
npm run demo:stage9 -- --network localhost
npm run demo:stage10 -- --network localhost
```

### Stage 4
- Owner vs non-owner admin control demo
- Shows unauthorized reverts and authorized updates

### Stage 5
- Failed campaign refund paths
- Demonstrates both `pullRefund()` and `autoRefundAll()`

### Stage 6
- Batch refund stress test
- Uses more than 100 contributors to show multi-batch refund behavior

### Stage 7
- Not-fraud appeal outcomes
- Shows state restoration before and after deadline conditions

### Stage 8
- UUPS upgradability demo
- Upgrades all proxy contracts to V2
- Verifies proxy address stability, implementation change, and state persistence

### Stage 9
- Clone isolation demo
- Creates multiple campaigns and shows state isolation per clone

### Stage 10
- Security/revert showcase
- Demonstrates common guarded failure paths

## Optional Environment Variables

You can still pre-set values manually if you want:

```powershell
$env:FACTORY_ADDRESS="0x..."
$env:APPEAL_MANAGER_ADDRESS="0x..."
$env:CAMPAIGN_ADDRESS="0x..."
```

The scripts will use these first, then fall back to `demo/.demo-state.json` defaults.

## Resetting Demo State

If you want a clean run:

1. Stop `npx hardhat node`
2. Restart `npx hardhat node`
3. Rerun from `stage1`
