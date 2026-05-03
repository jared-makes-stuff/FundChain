import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import { EthInput } from "../components/ui/Input";
import { useApp } from "../context/AppContext";
import { getCampaignContract, loadCampaign, parseEth } from "../lib/contracts";
import { countdown } from "../lib/time";
import styles from "./CampaignDetail.module.css";

const MEDALS = ["1", "2", "3"];

export default function CampaignDetail() {
  const { address } = useParams();
  const navigate = useNavigate();
  const { wallet, provider, refreshKey, runTransaction, toast } = useApp();
  const [campaign, setCampaign] = useState(null);
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Reload when route, wallet, or global refresh signal changes
    let cancelled = false;

    async function load() {
      if (!provider || !address) return;

      try {
        const data = await loadCampaign(provider, address, wallet.address);
        if (!cancelled) {
          setCampaign(data);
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

  if (!campaign) {
    return <div className={styles.page}>Loading campaign...</div>;
  }

  const isCreator = wallet.isConnected && wallet.address?.toLowerCase() === campaign.creator.toLowerCase();
  const canContribute = campaign.state === "Active";
  const canWithdraw = campaign.state === "Successful" && isCreator;
  const canRefund = (campaign.state === "Failed" || campaign.state === "Refunded") && campaign.myContributionEth > 0;
  const canAppeal = campaign.state === "Active" || campaign.state === "Successful";
  const canOpenAppealPage = canAppeal || campaign.state === "Appealed";
  const appealButtonLabel = campaign.state === "Appealed" ? "Open Appeal & Vote" : "Report Fraud";
  const countdownLabel = campaign.state === "Active" ? countdown(campaign.deadlineMs) : "Ended";

  // Contribution path for active campaigns
  async function handleContribute() {
    if (!wallet.isConnected) {
      toast("Connect your wallet first.", "info");
      return;
    }

    if (!amount || Number(amount) <= 0) {
      toast("Enter a valid ETH amount.", "err");
      return;
    }

    setLoading(true);

    try {
      const contract = getCampaignContract(address, provider);
      await runTransaction(
        (signer) => contract.connect(signer).contribute({ value: parseEth(amount) }),
        () => {
          toast("Contribution confirmed.", "ok");
          setAmount("");
        },
      );
      setCampaign(await loadCampaign(provider, address, wallet.address));
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  // Creator-only withdrawal path after successful funding
  async function handleWithdraw() {
    setLoading(true);
    try {
      const contract = getCampaignContract(address, provider);
      await runTransaction(
        (signer) => contract.connect(signer).withdrawFunds(),
        () => toast("Funds withdrawn.", "ok"),
      );
      setCampaign(await loadCampaign(provider, address, wallet.address));
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  // Pull-refund fallback for contributors
  async function handleRefund() {
    setLoading(true);
    try {
      const contract = getCampaignContract(address, provider);
      await runTransaction(
        (signer) => contract.connect(signer).pullRefund(),
        () => toast("Refund claimed.", "ok"),
      );
      setCampaign(await loadCampaign(provider, address, wallet.address));
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  // Triggers one batched auto-refund execution
  async function handleAutoRefund() {
    setLoading(true);
    try {
      const contract = getCampaignContract(address, provider);
      await runTransaction(
        (signer) => contract.connect(signer).autoRefundAll(),
        () => toast("Auto-refund batch processed.", "ok"),
      );
      setCampaign(await loadCampaign(provider, address, wallet.address));
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <div className={styles.headerTop}>
            <Badge state={campaign.state} />
            <span className={styles.creatorAddr}>
              Created by {campaign.creator.slice(0, 6)}...{campaign.creator.slice(-4)}
            </span>
          </div>
          <h1 className={styles.title}>{campaign.title}</h1>
        </div>
        {canOpenAppealPage && (
          <Button variant="danger" onClick={() => navigate(`/appeal/${address}`)}>
            {appealButtonLabel}
          </Button>
        )}
      </div>

      <div className={styles.layout}>
        <div className={styles.left}>
          <div className={styles.section}>
            <div className={styles.sectionLabel}>About this campaign</div>
            <p className={styles.description}>{campaign.description}</p>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionLabel}>Funding Progress</div>
            <div className={styles.progressTop}>
              <div>
                <div className={styles.bigRaised}>
                  {campaign.raisedEth.toFixed(3)} <sup>ETH</sup>
                </div>
                <div className={styles.bigGoal}>of {campaign.goalEth} ETH goal</div>
              </div>
              <div className={styles.bigPct}>{campaign.pct}%</div>
            </div>
            <div className={styles.trackLg}>
              <div className={styles.fillLg} style={{ width: `${campaign.pct}%` }} />
            </div>
            <div className={styles.deadlineRow}>
              <div>
                <div className={styles.deadlineLabel}>Deadline</div>
                <div className={styles.deadlineDate}>
                  {new Date(campaign.deadlineMs).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </div>
              </div>
              <div className={styles.countdown}>{countdownLabel}</div>
            </div>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionLabel}>Top Donors (on-chain)</div>
            <div className={styles.leaderboard}>
              {campaign.donors.length === 0 ? (
                <div className={styles.lbRow}>No donors yet.</div>
              ) : (
                campaign.donors.map((donor, index) => (
                  <div key={donor.fullAddress} className={styles.lbRow}>
                    <span className={`${styles.lbRank} ${index < 3 ? styles[`rank${index}`] : ""}`}>{index < 3 ? MEDALS[index] : `#${index + 1}`}</span>
                    <span className={styles.lbAddr}>{donor.address}</span>
                    <span className={styles.lbAmount}>{donor.amountEth.toFixed(3)} ETH</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionLabel}>On-chain Activity</div>
            <div className={styles.events}>
              {campaign.events.length === 0 ? (
                <div className={styles.eventRow}>No events yet.</div>
              ) : (
                campaign.events.map((event) => (
                  <div key={event.txHash} className={styles.eventRow}>
                    <div className={`${styles.eventDot} ${styles.dotBlue}`} />
                    <div className={styles.eventInfo}>
                      <div className={styles.eventType}>{event.type}</div>
                      <div className={styles.eventAddr}>{event.address}</div>
                    </div>
                    <div className={styles.eventRight}>
                      <div className={styles.eventAmt}>{event.amountEth.toFixed(4)} ETH</div>
                      <div className={styles.eventTime}>Block {event.blockNumber}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className={styles.right}>
          <div className={styles.panel}>
            <div className={styles.panelTitle}>Back this campaign</div>

            <EthInput placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)} balance={wallet.isConnected ? wallet.balance : null} disabled={!canContribute} />

            <Button variant="primary" fullWidth size="lg" loading={loading} disabled={!canContribute || !wallet.isConnected} onClick={handleContribute}>
              {!wallet.isConnected ? "Connect Wallet to Contribute" : "Contribute"}
            </Button>

            {campaign.myContributionEth > 0 && (
              <div className={styles.myContrib}>
                <span>Your contribution</span>
                <span className={styles.myContribVal}>{campaign.myContributionEth.toFixed(4)} ETH</span>
              </div>
            )}

            <div className={styles.panelDivider} />

            {canWithdraw && (
              <div className={styles.actionBlock}>
                <Button variant="success" fullWidth loading={loading} onClick={handleWithdraw}>
                  Withdraw Funds
                </Button>
                <p className={styles.actionNote}>You are the campaign creator.</p>
              </div>
            )}

            {canRefund && (
              <div className={styles.actionBlock}>
                <Button variant="ghost" fullWidth loading={loading} onClick={handleRefund}>
                  Claim Refund
                </Button>
                <p className={styles.actionNote}>Your contribution is refundable in the current campaign state.</p>
              </div>
            )}

            {(campaign.state === "Failed" || campaign.state === "Refunded") && (
              <div className={styles.actionBlock}>
                <Button variant="secondary" fullWidth loading={loading} onClick={handleAutoRefund}>
                  Trigger Auto-Refund
                </Button>
                <p className={styles.actionNote}>Processes one refund batch from the contract.</p>
              </div>
            )}

            {campaign.state === "Withdrawn" && <div className={styles.withdrawn}>Funds Withdrawn</div>}

            <div className={styles.panelDivider} />

            <div className={styles.metaRows}>
              <div className={styles.metaRow}>
                <span>State</span>
                <Badge state={campaign.state} />
              </div>
              <div className={styles.metaRow}>
                <span>Backers</span>
                <span className={styles.metaVal}>{campaign.backers}</span>
              </div>
              <div className={styles.metaRow}>
                <span>Auto-refund</span>
                <span className={`${styles.metaVal} ${styles.green}`}>Enabled</span>
              </div>
              <div className={styles.metaRow}>
                <span>Contract</span>
                <span className={`${styles.metaVal} ${styles.blue} ${styles.mono}`} style={{ fontSize: 11 }}>
                  {address}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
