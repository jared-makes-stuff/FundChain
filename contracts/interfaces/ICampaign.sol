// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title ICampaign
/// @notice Minimal campaign surface used by factory and governance modules
interface ICampaign {
    /// @dev Canonical lifecycle states shared across modules
    enum State { Active, Successful, Failed, Appealed, Refunded, Withdrawn }

    /// @notice Returns creator stake still held in campaign escrow
    function creatorStake() external view returns (uint256);

    /// @notice Contributes native ETH while campaign is active
    function contribute() external payable;

    /// @notice Withdraws raised funds to creator after success
    function withdrawFunds() external;

    /// @notice Processes batched contributor refunds
    function autoRefundAll() external;

    /// @notice Returns creator stake when campaign fails/refunds
    function reclaimCreatorStake() external;

    /// @notice Moves campaign into appeal state
    function setAppealedState() external;

    /// @notice Applies fraud appeal outcome to campaign state
    function resolveAppealOutcome(bool deemedFraud) external;

    /// @notice Returns current campaign state (with deadline computation)
    function getState() external view returns (State);
}
