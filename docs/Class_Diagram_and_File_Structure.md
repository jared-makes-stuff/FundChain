# Class Diagram and File Structure

## 1. Contract Relationship Diagram

```mermaid
classDiagram
    class IUserRegistry {
        <<interface>>
        +registerUser(name, bioOrAvatar)
        +getUserProfile(user)
        +isRegistered(user)
    }

    class ICampaign {
        <<interface>>
        +contribute()
        +withdrawFunds()
        +autoRefundAll()
        +setAppealedState()
        +resolveAppealOutcome(deemedFraud)
        +getState()
    }

    class IFraudAppealManager {
        <<interface>>
        +appealFraud(campaign)
        +voteFraud(campaign, isFraud)
        +resolveAppeal(campaign)
        +claimAppealStake(campaign)
    }

    class UserRegistry {
        <<UUPS>>
        -users: mapping(address => UserProfile)
        +registerUser(...)
        +getUserProfile(...)
        +isRegistered(...)
    }

    class CrowdfundFactory {
        <<UUPS>>
        +registry: IUserRegistry
        +fraudAppealManager: address
        +campaignImplementation: address
        +deployedCampaigns: address[]
        +createCampaign(...)
        +setFraudAppealManager(...)
        +setCampaignImplementation(...)
    }

    class Campaign {
        <<clone>>
        +creator: address
        +fundingGoal: uint256
        +deadline: uint256
        +totalRaised: uint256
        +state: State
        +nextRefundIndex: uint256
        +contribute()
        +withdrawFunds()
        +autoRefundAll()
        +pullRefund()
        +setAppealedState()
        +resolveAppealOutcome(...)
    }

    class FraudAppealManager {
        <<UUPS>>
        +appeals: mapping(address => Appeal)
        +fraudStakes: mapping(address => mapping(address => uint256))
        +validStakes: mapping(address => mapping(address => uint256))
        +appealFraud(...)
        +voteFraud(...)
        +resolveAppeal(...)
        +claimAppealStake(...)
    }

    class LeaderboardLib {
        <<library>>
        +updateLeaderboard(...)
    }

    class SafeRefundLib {
        <<library>>
        +batchRefund(...)
    }

    UserRegistry ..|> IUserRegistry
    Campaign ..|> ICampaign
    FraudAppealManager ..|> IFraudAppealManager

    CrowdfundFactory --> IUserRegistry : registration checks
    CrowdfundFactory ..> Campaign : clone + initialize

    Campaign --> IFraudAppealManager : trusted caller checks
    Campaign --> LeaderboardLib
    Campaign --> SafeRefundLib

    FraudAppealManager --> ICampaign : appeal callbacks
```

## 2. Directory Structure

```mermaid
graph TD
    R[Repository Root]
    R --> C[contracts]
    C --> C1[core]
    C1 --> F1[Campaign.sol]
    C1 --> F2[CrowdfundFactory.sol]
    C1 --> F3[UserRegistry.sol]
    C --> C2[governance]
    C2 --> F4[FraudAppealManager.sol]
    C --> C3[interfaces]
    C3 --> F5[ICampaign.sol]
    C3 --> F6[IFraudAppealManager.sol]
    C3 --> F7[IUserRegistry.sol]
    C --> C4[libraries]
    C4 --> F8[LeaderboardLib.sol]
    C4 --> F9[SafeRefundLib.sol]
    R --> D[demo]
    D --> D1[1_deploy_and_register.mjs]
    D --> D2[2_create_campaign_and_fund.mjs]
    D --> D3[3_fraud_appeal_and_auto_refund.mjs]
    R --> DOCS[docs]
    DOCS --> DOC1[Architecture.md]
    DOCS --> DOC2[Class_Diagram_and_File_Structure.md]
    DOCS --> DOC3[Contract_API_Reference.md]
    DOCS --> DOC4[Security_Considerations.md]
    DOCS --> DOC5[Testing_and_Verification.md]
    DOCS --> DOC6[PRD.md]
    R --> T[test]
    T --> T1[Crowdfunding.test.mjs]
```

## 3. Design Notes
- The codebase intentionally separates:
  - upgradeable control-plane contracts
  - cloned data-plane campaign instances
  - reusable internal libraries
- This keeps campaign state isolated per deployment while still permitting controlled evolution of factory/registry/governance logic.
