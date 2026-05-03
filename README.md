# FundChain

FundChain is an Ethereum crowdfunding system with upgradeable control-plane contracts, low-cost campaign clones, stake-weighted fraud appeals, bounded refunds, and a React/Vite frontend for local interaction.

## Original Contributors

- [Shawn Tan](https://github.com/shawntan0301)
- [Spencer Lian](https://github.com/Spencer1124lian)
- [Michael Coom](https://github.com/Michaelcoom)
- [Jared Tan](https://github.com/jared-makes-stuff)

## What It Includes

- User profile registration through `UserRegistry`.
- Campaign deployment through `CrowdfundFactory` using EIP-1167 clones.
- Per-campaign funding, creator withdrawal, failure refunds, fraud refunds, and donor leaderboard logic.
- Stake-weighted fraud appeal workflow through `FraudAppealManager`.
- UUPS upgrade demos for registry, factory, and appeal-manager contracts.
- Hardhat tests and staged demo scripts.
- Optional Vite frontend.

## Tech Stack

- Solidity `^0.8.20`, compiled with `0.8.23`.
- Hardhat `2.x`.
- OpenZeppelin Contracts and Contracts Upgradeable `5.x`.
- Ethers `6.x`.
- React/Vite frontend.

## Install

```bash
npm install
npm --prefix frontend install
```

## Verify Contracts

```bash
npm run compile
npm test
```

## Run The Demo Flow

Use one terminal for a local Hardhat chain:

```bash
npx hardhat node
```

Use another terminal for the staged scripts:

```bash
npm run demo:stage1 -- --network localhost
npm run demo:stage2 -- --network localhost
npm run demo:stage3 -- --network localhost
npm run demo:stage4 -- --network localhost
npm run demo:stage5 -- --network localhost
npm run demo:stage6 -- --network localhost
npm run demo:stage7 -- --network localhost
npm run demo:stage8 -- --network localhost
npm run demo:stage9 -- --network localhost
npm run demo:stage10 -- --network localhost
```

The demos persist local addresses in `demo/.demo-state.json`, which is ignored by Git.

## Run The Frontend

Deploy the system locally by running stage 1, then configure the factory proxy address:

```bash
cd frontend
cp .env.example .env
```

Set:

```env
VITE_CROWDFUND_FACTORY_ADDRESS=0x...
```

Start the app:

```bash
npm run dev
```

## Contract Layout

```text
contracts/core/UserRegistry.sol
contracts/core/CrowdfundFactory.sol
contracts/core/Campaign.sol
contracts/governance/FraudAppealManager.sol
contracts/interfaces/
contracts/libraries/
demo/upgrades/
```

`UserRegistry`, `CrowdfundFactory`, and `FraudAppealManager` are UUPS proxies. `Campaign` instances are clone contracts created by the factory.

## Security Notes

- Creator withdrawals are only available after a successful campaign.
- Refund processing is bounded so large campaigns can be refunded across multiple calls.
- Contributors can use pull refunds if a push refund fails.
- Appeal stake rewards are claimed with a pull-based payout path.
- UUPS upgrades are owner-gated; production deployments must protect upgrade keys.

## Documentation

- `docs/Architecture.md`: system topology, lifecycle, and trust boundaries.
- `docs/Contract_API_Reference.md`: public contract functions and expected behavior.
- `docs/Security_Considerations.md`: risk notes and mitigations.
- `docs/Testing_and_Verification.md`: test coverage and verification workflow.
- `demo/demo.md`: staged demo walkthrough.
