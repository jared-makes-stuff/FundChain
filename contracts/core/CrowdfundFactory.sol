// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./Campaign.sol";
import "../interfaces/IUserRegistry.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts/proxy/Clones.sol";

/// @title CrowdfundFactory
/// @notice Deploys new campaign clones and tracks them by id
/// @dev Uses EIP-1167 clones to keep per-campaign deployment cheap
contract CrowdfundFactory is Initializable, OwnableUpgradeable, UUPSUpgradeable {
    /// @dev Fixed ETH bond required from creators at campaign creation
    uint256 public constant CREATOR_STAKE = 0.1 ether;

    /// @dev Shared system dependencies controlled by the owner
    IUserRegistry public registry;
    address public fraudAppealManager;
    address public campaignImplementation;
    uint256 public campaignCount;

    /// @dev Indexes deployed campaigns for UI and off-chain services
    address[] public deployedCampaigns;
    mapping(uint256 => address) public campaignById;

    event CampaignCreated(uint256 indexed campaignId, address indexed campaignAddress, address indexed creator, string title);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /// @notice Sets initial dependency addresses for the factory proxy
    function initialize(address _registryAddress, address _fraudAppealManager, address _campaignImplementation) initializer public {
        require(_registryAddress != address(0), "Registry address cannot be zero");
        require(_fraudAppealManager != address(0), "Appeal manager address cannot be zero");
        require(_campaignImplementation != address(0), "Implementation cannot be zero");
        require(_campaignImplementation.code.length > 0, "Implementation must be a contract");

        __Ownable_init(msg.sender);
        registry = IUserRegistry(_registryAddress);
        fraudAppealManager = _fraudAppealManager;
        campaignImplementation = _campaignImplementation;
    }

    function _authorizeUpgrade(address newImplementation) internal override onlyOwner {}

    /// @notice Updates the appeal manager used by future campaigns
    function setFraudAppealManager(address _fraudAppealManager) external onlyOwner {
        require(_fraudAppealManager != address(0), "Appeal manager address cannot be zero");
        fraudAppealManager = _fraudAppealManager;
    }

    /// @notice Rotates the campaign implementation used for new clones
    function setCampaignImplementation(address _newImplementation) external onlyOwner {
        require(_newImplementation != address(0), "Implementation cannot be zero");
        require(_newImplementation.code.length > 0, "Implementation must be a contract");
        campaignImplementation = _newImplementation;
    }

    /// @notice Creates and initializes a new campaign clone
    /// @dev Requires profile registration and a fixed creator stake
    function createCampaign(string calldata title, string calldata metadataRef, uint256 goal, uint256 duration) external payable returns (address) {
        require(bytes(title).length > 0, "Title required");
        require(goal > 0, "Funding goal must be > 0");
        require(duration > 0, "Duration must be > 0");
        require(msg.value == CREATOR_STAKE, "Creator stake required");

        require(registry.isRegistered(msg.sender), "Creator must register profile first");

        uint256 newCampaignId = campaignCount + 1;
        address clone = Clones.clone(campaignImplementation);
        Campaign(clone).initialize{ value: msg.value }(newCampaignId, msg.sender, title, metadataRef, goal, duration, fraudAppealManager);

        campaignCount = newCampaignId;
        deployedCampaigns.push(clone);
        campaignById[newCampaignId] = clone;

        emit CampaignCreated(newCampaignId, clone, msg.sender, title);

        return clone;
    }

    /// @notice Returns all campaigns deployed through this factory
    function getDeployedCampaigns() external view returns (address[] memory) {
        return deployedCampaigns;
    }

    /// @notice Returns campaign address for a given id
    function getCampaignAddressById(uint256 campaignId) external view returns (address) {
        return campaignById[campaignId];
    }
}
