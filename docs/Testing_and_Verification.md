# Testing and Verification

## 1. Tooling
- Framework: Hardhat test runner
- Language: JavaScript (ESM)
- File: `test/Crowdfunding.test.mjs`

## 2. Run Instructions

```bash
npm install
npm run compile
npm test
```

## 3. Coverage Scope
The current suite includes 35 tests grouped by behavior domain.

```mermaid
graph LR
    A[Test Suite]
    A --> B[User Registry]
    A --> C[Factory]
    A --> D[Campaign Lifecycle]
    A --> E[Fraud Appeals]
    A --> F[Batched Refunds]
    A --> G[Invariants and Differential]
    A --> H[Scale and Fuzz]
    A --> I[Gas and Upgrades]
    B --> B1[Validation]
    C --> C1[Access Control]
    D --> D1[Funding and Withdraw]
    E --> E1[Resolve and Claim]
    F --> F1[>100 Contributor Scale]
    G --> G1[Accounting and Payout Math]
    H --> H1[500+ Contributors and Randomized Sequences]
    I --> I1[Proxy Compatibility and Gas Ceilings]
```

### 3.1 User Registry
- Reject empty name registration.
- Persist and update profile data.
- Revert on profile read for unregistered address.

### 3.2 Factory
- Validate create-campaign inputs.
- Enforce registration requirement for creators.
- Verify owner-only admin mutators.
- Validate admin mutator address constraints.
- Confirm campaign clone initialization values.

### 3.3 Campaign Lifecycle
- Contribution accumulation and leaderboard ordering.
- Reject zero-value contributions.
- Verify computed `getState` after deadline.
- Reject post-deadline contributions.
- Enforce creator-only and state-gated withdraw.
- Verify natural-failure pull refunds and double-claim prevention.
- Reject unauthorized refund trigger while active.

### 3.4 Fraud Appeals
- Validate appeal target and minimum stake.
- Reject appeals on naturally failed campaigns.
- Transition to appealed and reject duplicate appeal.
- Enforce vote/resolve timing and sequencing constraints.
- Verify not-fraud restoration to active state before deadline.
- Verify not-fraud restoration to failed state after deadline.
- Verify fraud outcome transitions and contributor refunds.
- Verify reward claim payout math and loser rejection.
- Verify winner payout with no losing side.
- Verify pre-resolution and unknown-appeal claim rejection.

### 3.5 Batched Refund Processing
- Validate multi-call refund completion when contributors exceed batch size.
- Validate contributor uniqueness effect on refund index progression.

### 3.6 Advanced Verification
- Invariant accounting checks for campaign-balance conservation across refund lifecycle.
- Fraud-appeal accounting conservation checks before and after winner claims.
- Higher-scale stress test with 500+ contributors and multi-batch refund completion.
- Deterministic randomized/fuzzed transition sequencing around deadlines and appeals.
- Proxy upgrade compatibility checks across UUPS implementations.
- Gas regression ceilings for core lifecycle and governance operations.
- Differential payout validation against off-chain reference math.

## 4. Scenario Matrix

| Area | Positive path | Negative path | Edge path |
|---|---|---|---|
| Registry | register/update/read profile | empty name, missing profile | overwrite profile |
| Factory | deploy valid campaign | invalid creator/input/admin updates | implementation must be contract |
| Funding | contribute and rank donors | zero or late contribution | repeated donor aggregation |
| Withdraw | creator withdraw after success | non-creator, pre-success withdraw | campaign balance zero after withdraw |
| Refund | auto + pull refund behavior | refund in invalid state | idempotent extra refund call |
| Appeal | open/vote/resolve/claim | invalid target/stake/state/timing | no-opponent payout and rounding |
| Scale | batch progression across calls | - | >100 contributors |
| Upgrade/Fuzz/Invariant | compatibility and invariants | adversarial ordering | randomized transition coverage |

```mermaid
flowchart TD
    REG[Registry Tests] --> FAC[Factory Tests]
    FAC --> CAM[Campaign Lifecycle Tests]
    CAM --> APP[Appeal Tests]
    APP --> REF[Batch Refund and Scale Tests]
    REF --> ADV[Invariants, Differential, Gas, and Fuzz]
    ADV --> DONE[End-to-end confidence]
```
