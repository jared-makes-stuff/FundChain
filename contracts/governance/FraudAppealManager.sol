// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../interfaces/IFraudAppealManager.sol";
import "../interfaces/ICampaign.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

/// @title FraudAppealManager
/// @notice Runs stake-weighted appeals for campaign fraud disputes
/// @dev Winning side shares losing stake; fraud wins also absorb creator stake
contract FraudAppealManager is Initializable, OwnableUpgradeable, UUPSUpgradeable, IFraudAppealManager {
    /// @dev Lightweight reentrancy guard state
    uint256 private constant _NOT_ENTERED = 1;
    uint256 private constant _ENTERED = 2;

    /// @dev Appeal data keyed by campaign address
    struct Appeal {
        address reporter;
        uint256 reporterStake;
        uint256 totalFraudVotes;
        uint256 totalValidVotes;
        bool isResolved;
        bool deemedFraud;
        uint256 deadline;
    }

    /// @dev Per-campaign appeal state and accounting
    mapping(address => Appeal) public appeals;
    mapping(address => mapping(address => uint256)) public fraudStakes;
    mapping(address => mapping(address => uint256)) public validStakes;
    mapping(address => mapping(address => bool)) public rewardClaimed;
    mapping(address => uint256) public creatorStakePool;

    /// @dev Reporters must bond capital to open an appeal
    uint256 public constant MIN_APPEAL_STAKE = 0.1 ether;

    /// @dev Fixed voting window for each appeal
    uint256 public constant APPEAL_DURATION = 3 days;
    uint256 private reentrancyStatus;

    event AppealInitiated(address indexed campaign, address indexed reporter, uint256 stake);
    event Voted(address indexed campaign, address indexed voter, bool isFraud, uint256 stake);
    event AppealResolved(address indexed campaign, bool deemedFraud);
    event StakeClaimed(address indexed campaign, address indexed claimant, uint256 amount);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /// @notice Initializes the UUPS proxy owner and guard state
    function initialize() initializer public {
        __Ownable_init(msg.sender);
        reentrancyStatus = _NOT_ENTERED;
    }

    function _authorizeUpgrade(address newImplementation) internal override onlyOwner {}

    /// @dev Prevents nested value-transfer calls
    modifier nonReentrant() {
        require(reentrancyStatus != _ENTERED, "ReentrancyGuard: reentrant call");
        reentrancyStatus = _ENTERED;
        _;
        reentrancyStatus = _NOT_ENTERED;
    }

    /// @dev Accepts ETH from campaign stake slashing and voting flows
    receive() external payable {}

    /// @notice Opens an appeal and marks the campaign as appealed
    /// @dev Reporter stake counts as an immediate fraud vote
    function appealFraud(address campaign) external payable override {
        require(campaign != address(0), "Campaign address cannot be zero");
        require(campaign.code.length > 0, "Campaign must be a contract");
        require(msg.value >= MIN_APPEAL_STAKE, "Insufficient initial stake");
        require(appeals[campaign].reporter == address(0), "Appeal already exists");
        
        ICampaign camp = ICampaign(campaign);
        ICampaign.State campState = camp.getState();
        require(campState == ICampaign.State.Active || campState == ICampaign.State.Successful, "Cannot appeal at this state");

        appeals[campaign] = Appeal({
            reporter: msg.sender,
            reporterStake: msg.value,
            totalFraudVotes: msg.value,
            totalValidVotes: 0,
            isResolved: false,
            deemedFraud: false,
            deadline: block.timestamp + APPEAL_DURATION
        });

        fraudStakes[campaign][msg.sender] += msg.value;
        camp.setAppealedState();

        emit AppealInitiated(campaign, msg.sender, msg.value);
    }

    /// @notice Casts a staked vote on the fraud/valid side
    function voteFraud(address campaign, bool isFraud) external payable override {
        require(msg.value > 0, "Must stake to vote");
        Appeal storage appealInfo = appeals[campaign];
        require(appealInfo.reporter != address(0), "No active appeal");
        require(!appealInfo.isResolved, "Already resolved");
        require(block.timestamp <= appealInfo.deadline, "Voting period ended");

        if (isFraud) {
            appealInfo.totalFraudVotes += msg.value;
            fraudStakes[campaign][msg.sender] += msg.value;
        } else {
            appealInfo.totalValidVotes += msg.value;
            validStakes[campaign][msg.sender] += msg.value;
        }

        emit Voted(campaign, msg.sender, isFraud, msg.value);
    }

    /// @notice Finalizes appeal result after deadline
    /// @dev Fraud outcome triggers campaign auto-refund and stake pool update
    function resolveAppeal(address campaign) external override {
        Appeal storage appealInfo = appeals[campaign];
        require(appealInfo.reporter != address(0), "No active appeal");
        require(!appealInfo.isResolved, "Already resolved");
        require(block.timestamp > appealInfo.deadline, "Voting period active");

        uint256 creatorStakeAmount = ICampaign(campaign).creatorStake();

        appealInfo.isResolved = true;
        appealInfo.deemedFraud = appealInfo.totalFraudVotes > appealInfo.totalValidVotes;

        ICampaign(campaign).resolveAppealOutcome(appealInfo.deemedFraud);

        if (appealInfo.deemedFraud) {
            creatorStakePool[campaign] = creatorStakeAmount;
            ICampaign(campaign).autoRefundAll();
        }

        emit AppealResolved(campaign, appealInfo.deemedFraud);
    }

    /// @notice Claims stake payout for a voter on the winning side
    function claimAppealStake(address campaign) external override nonReentrant {
        Appeal storage appealInfo = appeals[campaign];
        require(appealInfo.reporter != address(0), "Appeal does not exist");
        require(appealInfo.isResolved, "Appeal not resolved");
        require(!rewardClaimed[campaign][msg.sender], "Already claimed");

        uint256 userFraudStake = fraudStakes[campaign][msg.sender];
        uint256 userValidStake = validStakes[campaign][msg.sender];
        uint256 payout;

        if (appealInfo.deemedFraud) {
            require(userFraudStake > 0, "No winning stake");
            payout = _calculatePayout(userFraudStake, appealInfo.totalFraudVotes, appealInfo.totalValidVotes + creatorStakePool[campaign]);
        } else {
            require(userValidStake > 0, "No winning stake");
            payout = _calculatePayout(userValidStake, appealInfo.totalValidVotes, appealInfo.totalFraudVotes);
        }

        rewardClaimed[campaign][msg.sender] = true;
        if (userFraudStake > 0) {
            fraudStakes[campaign][msg.sender] = 0;
        }
        if (userValidStake > 0) {
            validStakes[campaign][msg.sender] = 0;
        }

        (bool success, ) = payable(msg.sender).call{value: payout}("");
        require(success, "Stake transfer failed");

        emit StakeClaimed(campaign, msg.sender, payout);
    }

    /// @dev Returns stake plus proportional share of losing side
    function _calculatePayout(uint256 userWinningStake, uint256 totalWinningStake, uint256 totalLosingStake) internal pure returns (uint256) {
        if (totalLosingStake == 0) {
            return userWinningStake;
        }

        uint256 winnerShare = (userWinningStake * totalLosingStake) / totalWinningStake;
        return userWinningStake + winnerShare;
    }
}
