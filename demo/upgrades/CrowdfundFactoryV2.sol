// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../../contracts/core/CrowdfundFactory.sol";

/// @title CrowdfundFactoryV2
/// @notice Demonstration upgrade for CrowdfundFactory UUPS proxy
contract CrowdfundFactoryV2 is CrowdfundFactory {
    function version() external pure returns (string memory) {
        return "CrowdfundFactoryV2";
    }
}
