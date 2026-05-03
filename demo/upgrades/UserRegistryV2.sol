// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../../contracts/core/UserRegistry.sol";

/// @title UserRegistryV2
/// @notice Demonstration upgrade for UserRegistry UUPS proxy
contract UserRegistryV2 is UserRegistry {
    function version() external pure returns (string memory) {
        return "UserRegistryV2";
    }
}
