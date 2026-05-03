// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../../contracts/governance/FraudAppealManager.sol";

/// @title FraudAppealManagerV2
/// @notice Demonstration upgrade for FraudAppealManager UUPS proxy
contract FraudAppealManagerV2 is FraudAppealManager {
    function version() external pure returns (string memory) {
        return "FraudAppealManagerV2";
    }
}
