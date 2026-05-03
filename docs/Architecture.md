# System Architecture

## 1. Purpose
This document describes how contracts are organized, how state moves through the system, and where key trust and security boundaries exist.

## 2. High-Level Topology

```mermaid
graph TD
    U[User Wallet] -->|sign tx| FE[Frontend or Script]
    FE -->|RPC| NODE[EVM Node]
    NODE --> REG[UserRegistry Proxy]
    NODE --> FAC[CrowdfundFactory Proxy]
    NODE --> GOV[FraudAppealManager Proxy]
    FAC -. clone .-> CAMP1[Campaign Clone]
    FAC -. clone .-> CAMPN[Campaign Clone]
    GOV --> CAMP1
    GOV --> CAMPN
```

## 3. Module Responsibilities

### 3.1 UserRegistry
- Stores simple profile metadata (`name`, `bioOrAvatar`, `isRegistered`).
- Enforces non-empty display name.
- Serves as identity gate for campaign creation.

### 3.2 CrowdfundFactory
- Upgradeable control-plane contract.
- Holds references:
  - registry contract
  - appeal manager contract
  - campaign implementation contract
- Creates campaign clones through OpenZeppelin `Clones`.
- Tracks campaign addresses in `deployedCampaigns`.

### 3.3 Campaign
- Per-campaign fund and state container.
- Handles:
  - contributions
  - state updates from deadline and goal checks
  - creator withdrawal on success
  - failure/fraud refunds
  - appeal callbacks from governance manager
- Uses:
  - `LeaderboardLib` for top donor ordering
  - `SafeRefundLib` for bounded refund iteration

### 3.4 FraudAppealManager
- Upgradeable governance-plane contract.
- Creates and tracks appeals.
- Handles stake-weighted voting for fraud vs valid outcomes.
- Calls campaign callback to apply resolved appeal outcome.
- Supports post-resolution winner claims via pull payouts.

## 4. Data and Call Flow

### 4.1 Campaign Creation
1. User registers profile in `UserRegistry`.
2. Registered creator calls `CrowdfundFactory.createCampaign`.
3. Factory validates input and deploys clone.
4. Factory initializes clone with creator, goal, duration, metadata, and governance address.

### 4.2 Funding
1. Backer calls `Campaign.contribute` with ETH.
2. Campaign enforces active state and non-zero value.
3. Balances and totals are updated.
4. Leaderboard ordering is updated.

### 4.3 Normal Completion
1. Deadline passes and goal is met.
2. Creator calls `withdrawFunds`.
3. Contract transitions to `Withdrawn` and transfers campaign balance to creator.

### 4.4 Natural Failure and Refunds
1. Deadline passes and goal is not met.
2. Anyone can call `autoRefundAll` to process refunds in batches.
3. Contributors can call `pullRefund` for remaining balances or failed push paths.

### 4.5 Fraud Appeal
1. Reporter stakes ETH with `appealFraud`.
2. Campaign transitions to `Appealed`.
3. Voters stake ETH via `voteFraud`.
4. After deadline, `resolveAppeal` computes outcome and calls campaign callback:
   - fraud -> campaign enters refund mode
   - not fraud -> campaign returns to lifecycle-appropriate state
5. Winning side claims stake rewards with `claimAppealStake`.

## 5. State Model

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> Successful: deadline reached and goal met
    Active --> Failed: deadline reached and goal not met
    Active --> Appealed: appeal opened
    Successful --> Appealed: appeal opened
    Successful --> Withdrawn: creator withdraws
    Failed --> Refunded: autoRefundAll
    Appealed --> Refunded: appeal resolved as fraud
    Appealed --> Active: not fraud and before deadline
    Appealed --> Successful: not fraud and after deadline with goal met
    Appealed --> Failed: not fraud and after deadline with goal not met
```

## 6. Upgradeability and Proxy Boundaries
- `UserRegistry`, `CrowdfundFactory`, and `FraudAppealManager` are deployed as UUPS proxies.
- `Campaign` is not proxy-upgraded per instance; it is cloned from a selected implementation address.
- Factory owner can rotate the campaign implementation for future clones without mutating existing campaigns.

## 7. Security Design Decisions
- Input validation on all core deployment/configuration paths.
- Appeal state restoration prevents permanent locking of valid campaigns.
- Refund processing is bounded to reduce gas-limit failures for large contributor sets.
- Stake reward claims are pull-based to avoid loops with external calls.
- Balance-zeroing is applied before payout transfer in refund paths.

## 8. Operational Considerations
- Large campaigns may require multiple `autoRefundAll` calls.
- Governance payout calculations use integer division and may round down by wei.
- Upgrade admin keys are high-privilege and should be managed with strong operational controls.
