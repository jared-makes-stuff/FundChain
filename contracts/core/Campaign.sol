// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../interfaces/ICampaign.sol";
import "../interfaces/IFraudAppealManager.sol";
import "../libraries/LeaderboardLib.sol";
import "../libraries/SafeRefundLib.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";

/// @title Campaign
/// @notice Single crowdfunding campaign deployed as a minimal clone
/// @dev Lifecycle is state-driven and integrates fraud appeal callbacks
contract Campaign is Initializable, ICampaign {
    /// @dev Lightweight reentrancy guard state
    uint256 private constant _NOT_ENTERED = 1;
    uint256 private constant _ENTERED = 2;

    /// @dev Core campaign configuration and runtime totals
    uint256 public campaignId;
    uint256 public creatorStake;
    address public creator;
    string public title;
    string public metadataRef;
    uint256 public fundingGoal;
    uint256 public deadline;
    uint256 public totalRaised;
    uint256 public nextRefundIndex;
    State public state;

    /// @dev Contribution ledger used for refunds and analytics
    mapping(address => uint256) public contributions;
    address[] public contributorsList;

    /// @dev Cached top donors ordered by contributed amount
    LeaderboardLib.TopDonor[] public topDonors;

    /// @dev Shared manager for fraud appeals
    IFraudAppealManager public fraudAppealManager;

    /// @dev Refunds are batched to avoid gas blowups for large campaigns
    uint256 public constant DEFAULT_REFUND_BATCH_SIZE = 100;
    uint256 private reentrancyStatus;

    event ContributionReceived(address indexed contributor, uint256 amount);
    event FundsWithdrawn(address indexed creator, uint256 amount);
    event RefundClaimed(address indexed contributor, uint256 amount);
    event CreatorStakeReclaimed(address indexed creator, uint256 amount);
    event CreatorStakeSlashed(uint256 amount);
    event AutoRefunded(uint256 totalRefunded);
    event AutoRefundProgress(uint256 indexed fromIndex, uint256 indexed toIndex, uint256 refundedInBatch);
    event AppealOutcomeApplied(bool deemedFraud, State resultingState);
    event CampaignStateResolved(State previousState, State newState);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /// @notice Initializes clone state and escrows creator stake
    function initialize(uint256 _campaignId, address _creator, string memory _title, string memory _metadataRef, uint256 _fundingGoal, uint256 _duration, address _fraudAppealManager) initializer public payable {
        require(_creator != address(0), "Creator cannot be zero");
        require(_fundingGoal > 0, "Funding goal must be > 0");
        require(_duration > 0, "Duration must be > 0");
        require(_fraudAppealManager != address(0), "Appeal manager cannot be zero");
        require(msg.value > 0, "Creator stake required");

        campaignId = _campaignId;
        creatorStake = msg.value;
        creator = _creator;
        title = _title;
        metadataRef = _metadataRef;
        fundingGoal = _fundingGoal;
        deadline = block.timestamp + _duration;
        fraudAppealManager = IFraudAppealManager(_fraudAppealManager);
        nextRefundIndex = 0;
        state = State.Active;
        reentrancyStatus = _NOT_ENTERED;
    }

    /// @dev Restricts actions to campaign creator
    modifier onlyCreator() {
        require(msg.sender == creator, "Only creator");
        _;
    }

    /// @dev Resolves deadline-driven state before enforcing target state
    modifier inState(State _state) {
        updateState();
        require(state == _state, "Invalid state");
        _;
    }

    /// @dev Prevents nested value-transfer calls
    modifier nonReentrant() {
        require(reentrancyStatus != _ENTERED, "ReentrancyGuard: reentrant call");
        reentrancyStatus = _ENTERED;
        _;
        reentrancyStatus = _NOT_ENTERED;
    }

    /// @notice Applies deadline transition to Successful or Failed
    /// @dev Uses lazy resolution so state updates happen on interaction
    function updateState() public {
        if (state == State.Active && block.timestamp >= deadline) {
            State previousState = state;
            if (totalRaised >= fundingGoal) {
                state = State.Successful;
            } else {
                state = State.Failed;
            }
            emit CampaignStateResolved(previousState, state);
        }
    }

    /// @notice Returns computed state without mutating storage
    function getState() external view override returns (State) {
        if (state == State.Active && block.timestamp >= deadline) {
            return totalRaised >= fundingGoal ? State.Successful : State.Failed;
        }
        return state;
    }

    /// @notice Returns complete campaign details for frontends
    function getCampaignDetails() external view returns (uint256 id, address campaignCreator, string memory campaignTitle, string memory campaignMetadataRef, uint256 goal, uint256 campaignDeadline, uint256 raised, State currentState) {
        return (campaignId, creator, title, metadataRef, fundingGoal, deadline, totalRaised, _computedState());
    }

    /// @notice Returns the total contribution of one address
    function getContribution(address contributor) external view returns (uint256) {
        return contributions[contributor];
    }

    /// @notice Returns number of unique contributors
    function getContributorCount() external view returns (uint256) {
        return contributorsList.length;
    }

    /// @notice Accepts funds while campaign is active
    /// @dev Repeated donations are aggregated per wallet
    function contribute() external payable override inState(State.Active) {
        require(msg.value > 0, "Contribution must be > 0");

        if (contributions[msg.sender] == 0) {
            contributorsList.push(msg.sender);
        }

        contributions[msg.sender] += msg.value;
        totalRaised += msg.value;

        LeaderboardLib.updateLeaderboard(topDonors, msg.sender, contributions[msg.sender]);

        emit ContributionReceived(msg.sender, msg.value);
    }

    /// @notice Transfers full campaign balance to creator after success
    /// @dev State moves to Withdrawn before transfer to minimize risk
    function withdrawFunds() external override onlyCreator inState(State.Successful) nonReentrant {
        State previousState = state;
        state = State.Withdrawn;
        uint256 amount = address(this).balance;
        creatorStake = 0;

        (bool success, ) = payable(creator).call{value: amount}("");
        require(success, "Transfer failed");

        emit CampaignStateResolved(previousState, state);
        emit FundsWithdrawn(creator, amount);
    }

    /// @notice Processes refunds in bounded batches
    /// @dev Can run after natural failure or from fraud manager resolution
    function autoRefundAll() external override nonReentrant {
        updateState();
        require(state == State.Failed || state == State.Refunded || (msg.sender == address(fraudAppealManager) && state != State.Withdrawn), "Cannot refund at this state");

        State previousState = state;
        if (state != State.Refunded) {
            state = State.Refunded;
            emit CampaignStateResolved(previousState, state);
        }

        if (nextRefundIndex >= contributorsList.length) {
            emit AutoRefunded(0);
            return;
        }

        uint256 batchSize = contributorsList.length - nextRefundIndex;
        if (batchSize > DEFAULT_REFUND_BATCH_SIZE) {
            batchSize = DEFAULT_REFUND_BATCH_SIZE;
        }

        uint256 start = nextRefundIndex;
        (uint256 end, uint256 refunded) = SafeRefundLib.batchRefund(contributions, contributorsList, start, batchSize);
        nextRefundIndex = end;

        emit AutoRefundProgress(start, end, refunded);
        emit AutoRefunded(refunded);
    }

    /// @notice Lets a contributor claim refund directly
    /// @dev Acts as fallback if push refunds fail for that address
    function pullRefund() external nonReentrant {
        updateState();
        require(state == State.Failed || state == State.Refunded, "Not refund state");
        uint256 amount = contributions[msg.sender];
        require(amount > 0, "No contribution");

        contributions[msg.sender] = 0;
        (bool success, ) = payable(msg.sender).call{value: amount}("");
        require(success, "Transfer failed");

        emit RefundClaimed(msg.sender, amount);
    }

    /// @notice Returns creator stake once campaign failed/refunded
    function reclaimCreatorStake() external override onlyCreator nonReentrant {
        updateState();
        require(state == State.Failed || state == State.Refunded, "Creator stake not claimable");
        require(creatorStake > 0, "No creator stake");

        uint256 amount = creatorStake;
        creatorStake = 0;

        (bool success, ) = payable(creator).call{value: amount}("");
        require(success, "Transfer failed");

        emit CreatorStakeReclaimed(creator, amount);
    }

    /// @notice Puts campaign into appeal mode
    /// @dev Only the configured appeal manager can call this
    function setAppealedState() external override {
        require(msg.sender == address(fraudAppealManager), "Only Fraud Appeal Manager");
        updateState();
        require(state == State.Active || state == State.Successful, "Campaign not appealable");
        State previousState = state;
        state = State.Appealed;
        emit CampaignStateResolved(previousState, state);
    }

    /// @notice Applies appeal decision and restores proper lifecycle state
    /// @dev Fraud outcome slashes creator stake to the manager contract
    function resolveAppealOutcome(bool deemedFraud) external override {
        require(msg.sender == address(fraudAppealManager), "Only Fraud Appeal Manager");
        require(state == State.Appealed, "Campaign is not appealed");

        State previousState = state;
        if (deemedFraud) {
            state = State.Refunded;
            uint256 slashedStake = creatorStake;
            creatorStake = 0;
            if (slashedStake > 0) {
                (bool success, ) = payable(msg.sender).call{value: slashedStake}("");
                require(success, "Creator stake transfer failed");
                emit CreatorStakeSlashed(slashedStake);
            }
        } else if (block.timestamp >= deadline) {
            state = totalRaised >= fundingGoal ? State.Successful : State.Failed;
        } else {
            state = State.Active;
        }

        emit CampaignStateResolved(previousState, state);
        emit AppealOutcomeApplied(deemedFraud, state);
    }

    /// @dev Shared state computation used by read paths
    function _computedState() internal view returns (State) {
        if (state == State.Active && block.timestamp >= deadline) {
            return totalRaised >= fundingGoal ? State.Successful : State.Failed;
        }
        return state;
    }
}
