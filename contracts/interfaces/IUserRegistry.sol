// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title IUserRegistry
/// @notice Profile registry API used by the factory and frontend
interface IUserRegistry {
    /// @notice Registers or updates caller profile
    function registerUser(string calldata name, string calldata bioOrAvatar) external;

    /// @notice Returns stored profile fields for a user
    function getUserProfile(address user) external view returns (string memory name, string memory bioOrAvatar);

    /// @notice Returns whether a user has a registered profile
    function isRegistered(address user) external view returns (bool);
}
