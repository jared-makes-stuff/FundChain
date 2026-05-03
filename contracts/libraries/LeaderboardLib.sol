// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title LeaderboardLib
/// @notice Maintains a bounded top-donor ranking
/// @dev Ranking is descending by cumulative contribution amount
library LeaderboardLib {
    struct TopDonor {
        address donor;
        uint256 amount;
    }

    /// @notice Inserts or reorders a contributor in the top-10 list
    function updateLeaderboard(TopDonor[] storage topDonors, address contributor, uint256 amount) internal {
        uint256 boardSize = 10;

        // Remove existing entry so each contributor appears once
        for (uint256 i = 0; i < topDonors.length; i++) {
            if (topDonors[i].donor == contributor) {
                // Shift left to close the gap
                for (uint256 j = i; j < topDonors.length - 1; j++) {
                    topDonors[j] = topDonors[j+1];
                }
                topDonors.pop();
                break;
            }
        }

        // Find first position where this amount should be inserted
        uint256 insertIndex = topDonors.length;
        for (uint256 i = 0; i < topDonors.length; i++) {
            if (amount > topDonors[i].amount) {
                insertIndex = i;
                break;
            }
        }

        // Ignore if the contributor does not make the top-10 cut
        if (insertIndex >= boardSize) {
            return;
        }

        // Shift right to open one insertion slot
        topDonors.push(TopDonor({donor: address(0), amount: 0}));
        for (uint256 i = topDonors.length - 1; i > insertIndex; i--) {
            topDonors[i] = topDonors[i-1];
        }

        // Write the contributor at the computed position
        topDonors[insertIndex] = TopDonor({donor: contributor, amount: amount});

        // Keep storage bounded at 10 entries
        if (topDonors.length > boardSize) {
            topDonors.pop();
        }
    }
}
