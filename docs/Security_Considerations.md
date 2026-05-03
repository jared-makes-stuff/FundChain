# Security Considerations

## 1. Threat Model Summary
This system assumes:
- EVM execution and consensus are trusted.
- Contract owner keys for upgradeable contracts are honest and protected.
- Contributors interact directly or through trusted frontend tooling.

Main attack surfaces:
- external ETH transfer paths
- governance appeal flow and stake payouts
- state transition correctness across deadline and appeal boundaries

```mermaid
graph TD
    U[User / Attacker] --> T1[Value Transfer Paths]
    U --> T2[Appeal and Voting Flows]
    U --> T3[State Transition Boundaries]
    T1 --> R1[refund push and pull]
    T2 --> R2[appeal spam and payout abuse attempts]
    T3 --> R3[deadline and appeal race conditions]
```

## 2. Implemented Protections

### 2.1 Input Validation
- Campaign creation enforces:
  - non-empty title
  - non-zero funding goal
  - non-zero duration
  - registered creator
- Appeal creation enforces:
  - non-zero contract target
  - target has deployed bytecode
  - minimum stake

### 2.2 Access Control
- Factory admin setters are owner-only.
- Campaign appeal state callbacks are restricted to configured governance manager.
- Creator-only withdrawal is enforced in campaign.

### 2.3 State Safety
- Appeal resolution writes campaign back to a valid lifecycle state.
- Not-fraud outcomes do not permanently lock campaigns.
- Refunded state supports repeated batched processing and contributor pull fallback.

### 2.4 Transfer Safety Patterns
- Refund library zeroes contribution balance before push transfer.
- Failed push transfer restores contributor balance for later pull refund.
- Stake claims are pull-based and user-initiated.

### 2.5 Gas-Aware Refunding
- Auto-refund processing is bounded per call (`DEFAULT_REFUND_BATCH_SIZE = 100`).
- Large campaigns can be fully refunded over multiple transactions.

## 3. Residual Risks

```mermaid
graph TD
    R[Residual Risks]
    R --> R1[Centralized Upgrade Authority]
    R1 --> R1A[owner key compromise]
    R1 --> R1B[unauthorized implementation changes]
    R --> R2[Appeal-Economics Griefing]
    R2 --> R2A[permissionless appeal trigger]
    R2 --> R2B[capital-based disruption attempts]
    R --> R3[Integer Division Rounding]
    R3 --> R3A[wei dust accumulation]
    R --> R4[Network Ordering Effects]
    R4 --> R4A[near-deadline transaction ordering]
```

### 3.1 Centralized Upgrade Authority
- UUPS proxies depend on owner key safety.
- Compromise of owner key can alter upgradeable contract logic.

### 3.2 Appeal-Economics Griefing
- Appeal opening is permissionless by design.
- Attackers can still spend capital to trigger governance processes.

### 3.3 Integer Division Rounding
- Stake payout formulas round down at wei precision.
- Tiny dust can remain in governance contract balance.

### 3.4 Network-Level Ordering Effects
- As with most on-chain systems, transaction ordering can affect who executes first near deadlines.

## 4. Operational Recommendations
1. Protect owner keys with multisig and hardware-backed signing.
2. Emit and monitor events for appeals, resolutions, and claims.
3. Add on-chain/off-chain alerting for unusually frequent appeals.
4. Periodically review and reconcile governance contract residual balances.
5. Perform pre-deployment audit whenever implementation addresses are changed.

## 5. Future Hardening Ideas
1. Add explicit reentrancy guards around stake claim and withdraw paths.
2. Add timelock + multisig for upgrade and config changes.
3. Add configurable quorum/threshold logic for appeals.
4. Add emergency stop mechanism with narrowly scoped authority.
