import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Button from "../components/ui/Button";
import Badge from "../components/ui/Badge";
import { TextInput, EthInput, Textarea } from "../components/ui/Input";
import { useApp } from "../context/AppContext";
import { getCoreContracts, parseEth } from "../lib/contracts";
import styles from "./CreateCampaign.module.css";

const DURATIONS = [
  { label: "7 days", value: 7 },
  { label: "14 days", value: 14 },
  { label: "30 days", value: 30 },
  { label: "60 days", value: 60 },
];

export default function CreateCampaign() {
  const navigate = useNavigate();
  const { wallet, provider, runTransaction, toast } = useApp();
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [goal, setGoal] = useState("");
  const [duration, setDuration] = useState(14);
  const [meta, setMeta] = useState("");
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [creatorStakeWei, setCreatorStakeWei] = useState(0n);
  const [creatorStakeEth, setCreatorStakeEth] = useState("0.0000");

  if (!wallet.isConnected) {
    return (
      <div className={styles.page}>
        <div className={styles.gate}>
          <div className={styles.gateIcon}>Wallet</div>
          <h2>Wallet not connected</h2>
          <p>Connect MetaMask to create a campaign.</p>
        </div>
      </div>
    );
  }

  useEffect(() => {
    // Reads creator bond amount from factory once provider is ready
    let cancelled = false;

    async function loadCreatorStake() {
      if (!provider) return;

      try {
        const { factory } = await getCoreContracts(provider);
        const creatorStake = await factory.CREATOR_STAKE();
        if (!cancelled) {
          setCreatorStakeWei(creatorStake);
          setCreatorStakeEth((Number(creatorStake) / 1e18).toFixed(4));
        }
      } catch (error) {
        if (!cancelled) {
          toast(error.message, "err");
        }
      }
    }

    loadCreatorStake();

    return () => {
      cancelled = true;
    };
  }, [provider, toast]);

  function validate() {
    // Frontend guardrails before contract call
    const nextErrors = {};

    if (!title.trim()) nextErrors.title = "Campaign title is required.";
    if (!goal || Number(goal) < 0.01) nextErrors.goal = "Minimum funding goal is 0.01 ETH.";
    if (!meta.trim() && !desc.trim()) nextErrors.meta = "Add either a description or metadata reference.";

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  // Deploys a new campaign clone through the factory
  async function handleDeploy() {
    if (!provider || !validate()) return;

    setLoading(true);

    try {
      const { factory } = await getCoreContracts(provider);
      const metadataRef = meta.trim() || desc.trim();
      const durationSeconds = BigInt(duration * 24 * 60 * 60);

      await runTransaction(
        (signer) => factory.connect(signer).createCampaign(title.trim(), metadataRef, parseEth(goal), durationSeconds, { value: creatorStakeWei }),
        () => {
          toast("Campaign deployed successfully.", "ok");
          navigate("/");
        },
      );
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.layout}>
        <div>
          <div className={styles.breadcrumb}>
            <span onClick={() => navigate("/")} className={styles.crumbLink}>
              Explore
            </span>
            <span className={styles.crumbSep}>/</span>
            <span>Create Campaign</span>
          </div>

          <h1 className={styles.pageTitle}>Launch a Campaign</h1>
          <p className={styles.pageSub}>Your campaign is deployed as a smart contract. Funds can only be withdrawn if the campaign reaches its goal.</p>

          {wallet.isConnected && !wallet.isRegistered && (
            <div className={styles.warnBanner}>
              You need an on-chain profile to create a campaign.
              <Button variant="secondary" size="sm" onClick={() => navigate("/profile")}>
                Register Now
              </Button>
            </div>
          )}

          <div className={styles.formCard}>
            <div className={styles.formStack}>
              <TextInput label="Campaign Title" placeholder="e.g. ZeroCarbon Protocol" value={title} onChange={(event) => setTitle(event.target.value)} error={errors.title} />

              <Textarea label="Campaign Description" placeholder="Describe what you are building and how the funds will be used." rows={4} value={desc} onChange={(event) => setDesc(event.target.value)} />

              <EthInput label="Funding Goal" placeholder="0.00" value={goal} onChange={(event) => setGoal(event.target.value)} helper={`Minimum 0.01 ETH. Creator bond: ${creatorStakeEth} ETH.`} error={errors.goal} />

              <div>
                <div className={styles.durationLabel}>Duration</div>
                <div className={styles.durationGrid}>
                  {DURATIONS.map((option) => (
                    <button key={option.value} className={`${styles.durOpt} ${duration === option.value ? styles.durSel : ""}`} onClick={() => setDuration(option.value)}>
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <TextInput label="Metadata Reference" placeholder="ipfs://... or https://..." value={meta} onChange={(event) => setMeta(event.target.value)} helper="Optional. If empty, the description above will be stored as metadata text." error={errors.meta} />

              <div className={styles.divider} />

              <Button variant="primary" size="lg" fullWidth loading={loading} disabled={!wallet.isRegistered} onClick={handleDeploy}>
                Deploy Campaign
              </Button>

              <p className={styles.gasNote}>Deploying a campaign costs gas and locks a creator bond of {creatorStakeEth} ETH. Make sure MetaMask is on the same network as your contracts.</p>
            </div>
          </div>
        </div>

        <div className={styles.preview}>
          <div className={styles.previewLabel}>Live Preview</div>

          <div className={styles.previewCard}>
            <div className={styles.previewBanner} />
            <div className={styles.previewBody}>
              <div className={styles.previewHeader}>
                <div>
                  <div className={styles.previewTitle}>{title || "Your campaign title"}</div>
                  <div className={styles.previewCreator}>{wallet.short}</div>
                </div>
                <Badge state="Active" />
              </div>
              <div className={styles.previewDesc}>{desc || meta || "Your campaign metadata will appear here."}</div>
              <div className={styles.previewAmounts}>
                <span className={styles.previewRaised}>
                  0.000 <span>ETH</span>
                </span>
                <span className={styles.previewGoal}>of {goal || "-"} ETH</span>
              </div>
              <div className={styles.previewTrack}>
                <div className={styles.previewFill} style={{ width: "0%" }} />
              </div>
              <div className={styles.previewFooter}>
                <span>
                  Ends in <strong>{duration} days</strong>
                </span>
                <span>0% funded</span>
              </div>
            </div>
          </div>

          <div className={styles.onchainInfo}>
            <div className={styles.onchainLabel}>On-chain details</div>
            <div className={styles.onchainRows}>
              <div className={styles.onchainRow}>
                <span>Creator</span>
                <span className={styles.mono}>{wallet.short}</span>
              </div>
              <div className={styles.onchainRow}>
                <span>Token</span>
                <span className={styles.mono}>Native ETH</span>
              </div>
              <div className={styles.onchainRow}>
                <span>Creator bond</span>
                <span className={styles.mono}>{creatorStakeEth} ETH</span>
              </div>
              <div className={styles.onchainRow}>
                <span>Auto-refund</span>
                <span className={`${styles.mono} ${styles.green}`}>Enabled</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
