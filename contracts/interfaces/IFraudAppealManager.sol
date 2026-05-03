// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title IFraudAppealManager
/// @notice Governance entrypoints for fraud dispute flow
interface IFraudAppealManager {
    /// @notice Opens an appeal for a campaign with reporter stake
    function appealFraud(address campaign) external payable;

    /// @notice Casts a staked vote for fraud or valid outcome
    function voteFraud(address campaign, bool isFraud) external payable;

    /// @notice Finalizes appeal outcome after voting window
    function resolveAppeal(address campaign) external;

    /// @notice Claims payout for addresses on winning side
    function claimAppealStake(address campaign) external;
}
