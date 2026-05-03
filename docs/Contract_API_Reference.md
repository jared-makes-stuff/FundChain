# Contract API Reference

## UserRegistry

### registerUser(string name, string bioOrAvatar)
- Access: public.
- Purpose: create/update caller profile.
- Reverts:
  - `Name required` if `name` is empty.

### getUserProfile(address user) -> (string name, string bioOrAvatar)
- Access: public view.
- Purpose: retrieve profile data for registered user.
- Reverts:
  - `User not registered` if profile does not exist.

### isRegistered(address user) -> bool
- Access: public view.
- Purpose: profile existence check (used by factory).

## CrowdfundFactory

### initialize(address registry, address appealManager, address implementation)
- Access: initializer.
- Purpose: bootstrap references for campaign deployment.
- Reverts on zero address or non-contract implementation.

### createCampaign(string title, string metadataRef, uint256 goal, uint256 duration) -> address
- Access: public.
- Purpose: deploy and initialize campaign clone.
- Reverts:
  - `Title required`
  - `Funding goal must be > 0`
  - `Duration must be > 0`
  - `Creator must register profile first`

### setFraudAppealManager(address newManager)
- Access: owner.
- Reverts:
  - `OwnableUnauthorizedAccount` for non-owner
  - `Appeal manager address cannot be zero`

### setCampaignImplementation(address newImplementation)
- Access: owner.
- Reverts:
  - `OwnableUnauthorizedAccount` for non-owner
  - `Implementation cannot be zero`
  - `Implementation must be a contract`

### getDeployedCampaigns() -> address[]
- Access: public view.
- Purpose: return campaign addresses deployed through this factory.

## Campaign

### initialize(address creator, string title, string metadataRef, uint256 goal, uint256 duration, address appealManager)
- Access: initializer (called by factory after cloning).
- Reverts:
  - `Creator cannot be zero`
  - `Funding goal must be > 0`
  - `Duration must be > 0`
  - `Appeal manager cannot be zero`

### contribute() payable
- Access: public.
- Purpose: add contribution while campaign is active.
- Reverts:
  - `Invalid state` if not active
  - `Contribution must be > 0`

### withdrawFunds()
- Access: creator only.
- Purpose: transfer campaign balance to creator when successful.
- Reverts:
  - `Only creator`
  - `Invalid state` unless successful
  - `Transfer failed`

### autoRefundAll()
- Access: public with state restrictions.
- Purpose: process refunds in bounded batches.
- Behavior:
  - sets state to `Refunded` when refund mode starts
  - processes max 100 contributor entries per call
  - advances `nextRefundIndex`
- Reverts:
  - `Cannot refund at this state`

### pullRefund()
- Access: contributor.
- Purpose: contributor-driven refund fallback path.
- Reverts:
  - `Not refund state`
  - `No contribution`
  - `Transfer failed`

### setAppealedState()
- Access: appeal manager only.
- Purpose: move campaign into `Appealed`.
- Reverts:
  - `Only Fraud Appeal Manager`
  - `Campaign not appealable`

### resolveAppealOutcome(bool deemedFraud)
- Access: appeal manager only.
- Purpose: apply governance result back into campaign lifecycle.
- Reverts:
  - `Only Fraud Appeal Manager`
  - `Campaign is not appealed`

### getState() -> State
- Access: public view.
- Purpose: returns computed state for active campaigns after deadline without mutating storage.

## FraudAppealManager

### appealFraud(address campaign) payable
- Access: public.
- Purpose: open appeal and pause campaign.
- Reverts:
  - `Campaign address cannot be zero`
  - `Campaign must be a contract`
  - `Insufficient initial stake`
  - `Appeal already exists`
  - `Cannot appeal at this state`

### voteFraud(address campaign, bool isFraud) payable
- Access: public.
- Purpose: submit stake-weighted vote.
- Reverts:
  - `Must stake to vote`
  - `No active appeal`
  - `Already resolved`
  - `Voting period ended`

### resolveAppeal(address campaign)
- Access: public.
- Purpose: finalize appeal and trigger campaign outcome callback.
- Reverts:
  - `No active appeal`
  - `Already resolved`
  - `Voting period active`

### claimAppealStake(address campaign)
- Access: public.
- Purpose: winning-side pull claim after appeal resolution.
- Reverts:
  - `Appeal does not exist`
  - `Appeal not resolved`
  - `Already claimed`
  - `No winning stake`
  - `Stake transfer failed`

## Public Constants

### Campaign
- `DEFAULT_REFUND_BATCH_SIZE = 100`

### FraudAppealManager
- `MIN_APPEAL_STAKE = 0.1 ether`
- `APPEAL_DURATION = 3 days`
