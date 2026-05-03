import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import CampaignCard from "../components/CampaignCard";
import Button from "../components/ui/Button";
import { getCoreContracts, loadCampaigns } from "../lib/contracts";
import styles from "./CampaignList.module.css";

const FILTERS = ["All", "Active", "Successful", "Failed", "Appealed", "Refunded", "Withdrawn"];
const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "funded", label: "Most Funded" },
  { value: "ending", label: "Ending Soon" },
];

function sorted(list, by) {
  const copy = [...list];
  if (by === "funded") return copy.sort((a, b) => b.raisedEth - a.raisedEth);
  if (by === "ending") return copy.sort((a, b) => a.deadlineMs - b.deadlineMs);
  return copy;
}

export default function CampaignList() {
  const navigate = useNavigate();
  const { wallet, provider, refreshKey, configError, toast } = useApp();
  const [filter, setFilter] = useState("All");
  const [sort, setSort] = useState("newest");
  const [campaigns, setCampaigns] = useState([]);
  const [contracts, setContracts] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Refresh campaign cards and contract addresses on provider/state changes
    let cancelled = false;

    async function load() {
      if (!provider || configError) {
        setCampaigns([]);
        setContracts(null);
        setLoading(false);
        return;
      }

      setLoading(true);

      try {
        const [loadedCampaigns, coreContracts] = await Promise.all([loadCampaigns(provider, wallet.address), getCoreContracts(provider)]);

        if (!cancelled) {
          setCampaigns(loadedCampaigns);
          setContracts({
            UserRegistry: coreContracts.registryAddress,
            CrowdfundFactory: await coreContracts.factory.getAddress(),
            FraudAppealManager: coreContracts.appealManagerAddress,
          });
        }
      } catch (error) {
        if (!cancelled) {
          toast(error.message, "err");
          setCampaigns([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [configError, provider, refreshKey, toast, wallet.address]);

  const visible = sorted(filter === "All" ? campaigns : campaigns.filter((campaign) => campaign.state === filter), sort);

  const totalRaised = campaigns.reduce((sum, campaign) => sum + campaign.raisedEth, 0);
  const activeCount = campaigns.filter((campaign) => campaign.state === "Active").length;

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.heroGlow} />
        <div className={styles.eyebrow}>Powered by Ethereum</div>
        <h1 className={styles.headline}>
          Fund the Future,
          <br />
          <em>Trustlessly.</em>
        </h1>
        <p className={styles.sub}>A decentralized crowdfunding platform where contributions, refunds, and fund releases are enforced entirely on-chain.</p>
        <div className={styles.ctas}>
          <Button variant="primary" size="lg" onClick={() => navigate("/")}>
            Explore Campaigns
          </Button>
          <Button variant="secondary" size="lg" onClick={() => (wallet.isConnected ? navigate("/create") : null)} disabled={!wallet.isConnected} title={!wallet.isConnected ? "Connect wallet to create a campaign" : ""}>
            Start a Campaign
          </Button>
        </div>
      </section>

      {configError && (
        <div className={styles.empty}>
          <div>Frontend config missing.</div>
          <div>{configError}</div>
        </div>
      )}

      <div className={styles.statsBar}>
        <div className={styles.stat}>
          <div className={styles.statVal}>{totalRaised.toFixed(2)} ETH</div>
          <div className={styles.statLbl}>Total raised on-chain</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statVal}>{campaigns.length}</div>
          <div className={styles.statLbl}>Campaigns deployed</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statVal}>{activeCount}</div>
          <div className={styles.statLbl}>Active campaigns</div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statVal}>0%</div>
          <div className={styles.statLbl}>Platform fee</div>
        </div>
      </div>

      <div className={styles.filterBar}>
        <div className={styles.filterTabs}>
          {FILTERS.map((value) => (
            <button key={value} className={`${styles.filterTab} ${filter === value ? styles.activeTab : ""}`} onClick={() => setFilter(value)}>
              {value}
            </button>
          ))}
        </div>
        <select className={styles.sortSelect} value={sort} onChange={(event) => setSort(event.target.value)}>
          {SORTS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className={styles.grid}>
        {loading ? (
          <div className={styles.empty}>Loading campaigns from chain...</div>
        ) : visible.length === 0 ? (
          <div className={styles.empty}>
            <div>No campaigns found.</div>
          </div>
        ) : (
          visible.map((campaign) => <CampaignCard key={campaign.address} campaign={campaign} />)
        )}
      </div>

      {contracts && (
        <footer className={styles.footer}>
          <div className={styles.footerInner}>
            <div className={styles.footerLabel}>Deployed Contracts</div>
            <div className={styles.footerContracts}>
              {Object.entries(contracts).map(([name, address]) => (
                <div key={name} className={styles.footerContract}>
                  <span className={styles.contractName}>{name}</span>
                  <span className={styles.contractAddr}>{address}</span>
                </div>
              ))}
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
