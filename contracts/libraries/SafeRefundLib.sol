// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title SafeRefundLib
/// @notice Executes bounded refund batches for campaign contributors
/// @dev Failed push refunds are left claimable via pull-based fallback
library SafeRefundLib {
    /// @notice Refunds up to `batchSize` contributors from `startIndex`
    function batchRefund(mapping(address => uint256) storage contributions, address[] storage contributors, uint256 startIndex, uint256 batchSize) internal returns (uint256 endIndex, uint256 totalRefunded) {
        totalRefunded = 0;
        endIndex = startIndex + batchSize;
        if (endIndex > contributors.length) {
            endIndex = contributors.length;
        }

        for (uint256 i = startIndex; i < endIndex; i++) {
            address contributor = contributors[i];
            uint256 amount = contributions[contributor];

            if (amount > 0) {
                // Zero contribution before transfer to block reentrancy abuse
                contributions[contributor] = 0;

                // Attempt refund transfer
                (bool success, ) = payable(contributor).call{value: amount}("");
                if (success) {
                    totalRefunded += amount;
                } else {
                    // Restore balance so contributor can use pull refund path
                    contributions[contributor] = amount;
                }
            }
        }

        return (endIndex, totalRefunded);
    }
}
