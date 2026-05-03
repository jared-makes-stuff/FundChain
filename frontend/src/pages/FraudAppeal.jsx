import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import { EthInput } from "../components/ui/Input";
import { useApp } from "../context/AppContext";
import { getCoreContracts, loadAppeal, loadCampaign, parseEth } from "../lib/contracts";
import { countdown } from "../lib/time";
import styles from "./FraudAppeal.module.css";

export default function FraudAppeal() {
  const { address } = useParams();
  const navigate = useNavigate();
  const { wallet, provider, refreshKey, runTransaction, toast } = useApp();

  const [campaign, setCampaign] = useState(null);
  const [appeal, setAppeal] = useState(null);
  const [stake, setStake] = useState("");
  const [voteStake, setVoteStake] = useState("");
  const [loading, setLoading] = useState(false);
  const [chainNowMs, setChainNowMs] = useState(null);

  useEffect(() => {
    // Pull both campaign and appeal snapshots together for consistency
    let cancelled = false;

    async function load() {
      if (!provider || !address) return;

      try {
        const [campaignData, appealData] = await Promise.all([loadCampaign(provider, address, wallet.address), loadAppeal(provider, address, wallet.address)]);
        const latestBlock = await provider.getBlock("latest");

        if (!cancelled) {
          setCampaign(campaignData);
          setAppeal(appealData);
          setChainNowMs(Number(latestBlock.timestamp) * 1000);
        }
      } catch (error) {
        if (!cancelled) {
          toast(error.message, "err");
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [address, provider, refreshKey, toast, wallet.address]);

  if (!campaign || !appeal) {
    return <div className={styles.page}>Loading appeal data...</div>;
  }

  async function refresh() {
    const [campaignData, appealData] = await Promise.all([loadCampaign(provider, address, wallet.address), loadAppeal(provider, address, wallet.address)]);
    const latestBlock = await provider.getBlock("latest");
    setCampaign(campaignData);
    setAppeal(appealData);
    setChainNowMs(Number(latestBlock.timestamp) * 1000);
  }

  // Opens a new appeal with reporter stake
  async function handleReport() {
    if (!wallet.isConnected) {
      toast("Connect wallet first.", "info");
      return;
    }

    if (!stake || Number(stake) < appeal.minStakeEth) {
      toast(`Minimum stake is ${appeal.minStakeEth} ETH.`, "err");
      return;
    }

    setLoading(true);
    try {
      const { appealManager } = await getCoreContracts(provider);
      await runTransaction(
        (signer) => appealManager.connect(signer).appealFraud(address, { value: parseEth(stake) }),
        () => toast("Fraud report submitted.", "ok"),
      );
      setStake("");
      await refresh();
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  // Casts a staked vote on fraud vs valid outcome
  async function handleVote(isFraud) {
    if (!wallet.isConnected) {
      toast("Connect wallet first.", "info");
      return;
    }

    if (!voteStake || Number(voteStake) <= 0) {
      toast("Enter your vote stake.", "err");
      return;
    }

    setLoading(true);
    try {
      const { appealManager } = await getCoreContracts(provider);
      await runTransaction(
        (signer) => appealManager.connect(signer).voteFraud(address, isFraud, { value: parseEth(voteStake) }),
        () => toast(`Vote submitted for ${isFraud ? "Fraud" : "Valid"}.`, "ok"),
      );
      setVoteStake("");
      await refresh();
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  // Finalizes appeal once voting window has closed
  async function handleResolve() {
    setLoading(true);
    try {
      const { appealManager } = await getCoreContracts(provider);
      await runTransaction(
        (signer) => appealManager.connect(signer).resolveAppeal(address),
        () => toast("Appeal resolved.", "ok"),
      );
      await refresh();
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  // Claims payout for wallets on the winning side
  async function handleClaim() {
    setLoading(true);
    try {
      const { appealManager } = await getCoreContracts(provider);
      await runTransaction(
        (signer) => appealManager.connect(signer).claimAppealStake(address),
        () => toast("Stake reward claimed.", "ok"),
      );
      await refresh();
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  const hasAppeal = appeal.exists;
  const isResolved = appeal.isResolved;
  const userWinningStake = appeal.deemedFraud ? appeal.myFraudStakeEth : appeal.myValidStakeEth;
  const canClaim = isResolved && userWinningStake > 0 && !appeal.rewardClaimed;
  const effectiveNowMs = chainNowMs ?? Date.now();
  const canResolve = hasAppeal && !isResolved && effectiveNowMs > appeal.deadlineMs;

  return (
    <div className={styles.page}>
      <div className={styles.breadcrumb}>
        <span className={styles.crumbLink} onClick={() => navigate(`/campaign/${address}`)}>
          {campaign.title}
        </span>
        <span>/</span>
        <span>Fraud Appeal</span>
      </div>

      <div className={styles.titleRow}>
        <h1 className={styles.title}>Fraud Appeal</h1>
        <Badge state={hasAppeal ? "Appealed" : campaign.state} />
      </div>

      {!hasAppeal && (
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>Report this campaign</h2>
          <div className={styles.explainBox}>Reporting fraud locks your ETH as stake. If the community agrees, the campaign is marked fraudulent and the winning voters can claim stake rewards.</div>
          <div className={styles.fieldGroup}>
            <EthInput label="Your stake" placeholder={appeal.minStakeEth.toFixed(2)} value={stake} onChange={(event) => setStake(event.target.value)} helper={`Minimum ${appeal.minStakeEth} ETH required to open an appeal.`} />
          </div>
          <Button variant="danger" size="lg" fullWidth loading={loading} onClick={handleReport}>
            Submit Fraud Report
          </Button>
        </div>
      )}

      {hasAppeal && !isResolved && (
        <div className={styles.card}>
          <div className={styles.appealMeta}>
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>Reporter</span>
              <span className={styles.metaVal}>{appeal.reporterShort}</span>
            </div>
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>Reporter Stake</span>
              <span className={styles.metaVal}>{appeal.reporterStakeEth.toFixed(3)} ETH</span>
            </div>
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>Voting Ends</span>
              <span className={`${styles.metaVal} ${styles.amber}`}>{countdown(appeal.deadlineMs, effectiveNowMs)}</span>
            </div>
          </div>

          <div className={styles.voteBarSection}>
            <div className={styles.voteBarLabels}>
              <span className={styles.fraudLabel}>
                Fraud - {appeal.fraudEth.toFixed(3)} ETH ({appeal.fraudPct}%)
              </span>
              <span className={styles.validLabel}>
                Valid - {appeal.validEth.toFixed(3)} ETH ({appeal.validPct}%)
              </span>
            </div>
            <div className={styles.voteBarTrack}>
              <div className={styles.fraudFill} style={{ width: `${appeal.fraudPct}%` }} />
              <div className={styles.validFill} style={{ width: `${appeal.validPct}%` }} />
            </div>
          </div>

          <div className={styles.divider} />

          <EthInput label="Your vote stake" placeholder="0.00" value={voteStake} onChange={(event) => setVoteStake(event.target.value)} helper="Winning voters share the losing side's stake proportionally." />

          <div className={styles.voteBtns}>
            <Button variant="danger" fullWidth loading={loading} onClick={() => handleVote(true)}>
              Vote: Fraud
            </Button>
            <Button variant="success" fullWidth loading={loading} onClick={() => handleVote(false)}>
              Vote: Valid
            </Button>
          </div>

          {(appeal.myFraudStakeEth > 0 || appeal.myValidStakeEth > 0) && <div className={styles.alreadyVoted}>You have staked {appeal.myFraudStakeEth > 0 ? `${appeal.myFraudStakeEth.toFixed(3)} ETH on Fraud` : `${appeal.myValidStakeEth.toFixed(3)} ETH on Valid`}.</div>}

          <div className={styles.divider} />

          {canResolve && (
            <Button variant="secondary" fullWidth loading={loading} onClick={handleResolve}>
              Resolve Appeal
            </Button>
          )}
        </div>
      )}

      {isResolved && (
        <>
          <div className={`${styles.resolvedBanner} ${appeal.deemedFraud ? styles.bannerFraud : styles.bannerClear}`}>
            <div>
              <div className={styles.resolvedTitle}>{appeal.deemedFraud ? "Fraud Confirmed" : "Campaign Cleared"}</div>
              <div className={styles.resolvedSub}>{appeal.deemedFraud ? "The campaign was deemed fraudulent and the refund flow has been triggered." : "The appeal was rejected and the campaign continues based on its current funding state."}</div>
            </div>
          </div>

          <div className={styles.card}>
            <div className={styles.sectionLabel}>Final Vote Tally</div>
            <div className={styles.voteBarSection}>
              <div className={styles.voteBarLabels}>
                <span className={styles.fraudLabel}>
                  Fraud - {appeal.fraudEth.toFixed(3)} ETH ({appeal.fraudPct}%)
                </span>
                <span className={styles.validLabel}>
                  Valid - {appeal.validEth.toFixed(3)} ETH ({appeal.validPct}%)
                </span>
              </div>
              <div className={styles.voteBarTrack}>
                <div className={styles.fraudFill} style={{ width: `${appeal.fraudPct}%` }} />
                <div className={styles.validFill} style={{ width: `${appeal.validPct}%` }} />
              </div>
            </div>

            <div className={styles.divider} />

            {canClaim ? (
              <div className={styles.claimBlock}>
                <div className={styles.claimRow}>
                  <span className={styles.claimLabel}>Your winning stake</span>
                  <span className={styles.claimVal}>{userWinningStake.toFixed(3)} ETH</span>
                </div>
                <Button variant="success" fullWidth size="lg" loading={loading} onClick={handleClaim}>
                  Claim Stake Reward
                </Button>
              </div>
            ) : (
              <div className={styles.lostBox}>{appeal.rewardClaimed ? "Your reward has already been claimed." : "No claimable winning stake was found for this wallet."}</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
