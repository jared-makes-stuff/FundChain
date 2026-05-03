// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../interfaces/IUserRegistry.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

/// @title UserRegistry
/// @notice Stores lightweight on-chain user profiles
/// @dev Factory checks this registry before allowing campaign creation
contract UserRegistry is Initializable, OwnableUpgradeable, UUPSUpgradeable, IUserRegistry {
    struct UserProfile {
        string name;
        string bioOrAvatar;
        bool isRegistered;
    }

    mapping(address => UserProfile) private users;

    event UserRegistered(address indexed user, string name);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /// @notice Initializes the UUPS proxy owner
    function initialize() initializer public {
        __Ownable_init(msg.sender);
    }

    function _authorizeUpgrade(address newImplementation) internal override onlyOwner {}

    /// @notice Registers or updates the caller profile
    function registerUser(string calldata name, string calldata bioOrAvatar) external override {
        require(bytes(name).length > 0, "Name required");
        users[msg.sender] = UserProfile({
            name: name,
            bioOrAvatar: bioOrAvatar,
            isRegistered: true
        });
        emit UserRegistered(msg.sender, name);
    }

    /// @notice Returns the profile for a registered wallet
    function getUserProfile(address user) external view override returns (string memory name, string memory bioOrAvatar) {
        require(users[user].isRegistered, "User not registered");
        UserProfile memory profile = users[user];
        return (profile.name, profile.bioOrAvatar);
    }

    /// @notice Returns whether a wallet has registered a profile
    function isRegistered(address user) external view override returns (bool) {
        return users[user].isRegistered;
    }
}
