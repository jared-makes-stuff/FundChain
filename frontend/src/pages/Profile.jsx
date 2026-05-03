import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import CampaignCard from "../components/CampaignCard";
import { TextInput, Textarea } from "../components/ui/Input";
import { useApp } from "../context/AppContext";
import { getCampaignContract, getCoreContracts, getFactoryContract, loadCampaign } from "../lib/contracts";
import styles from "./Profile.module.css";

export default function Profile() {
  const navigate = useNavigate();
  const { wallet, provider, connectWallet, runTransaction, refreshKey, toast } = useApp();
  const [tab, setTab] = useState("campaigns");
  const [name, setName] = useState(wallet.profile?.name || "");
  const [bio, setBio] = useState(wallet.profile?.bio || "");
  const [loading, setLoading] = useState(false);
  const [myCampaigns, setMyCampaigns] = useState([]);
  const [myContributions, setMyContributions] = useState([]);

  useEffect(() => {
    setName(wallet.profile?.name || "");
    setBio(wallet.profile?.bio || "");
  }, [wallet.profile]);

  useEffect(() => {
    // Loads campaigns authored by the wallet and campaigns it funded
    let cancelled = false;

    async function load() {
      if (!provider || !wallet.address) return;

      try {
        const factory = getFactoryContract(provider);
        const addresses = await factory.getDeployedCampaigns();
        const campaigns = await Promise.all(addresses.map((address) => loadCampaign(provider, address, wallet.address)));

        if (!cancelled) {
          setMyCampaigns(campaigns.filter((campaign) => campaign.creator.toLowerCase() === wallet.address.toLowerCase()).reverse());
          setMyContributions(
            campaigns
              .filter((campaign) => campaign.myContributionEth > 0)
              .map((campaign) => ({ ...campaign, myContribEth: campaign.myContributionEth }))
              .reverse(),
          );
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
  }, [provider, refreshKey, toast, wallet.address]);

  // Registers/updates user profile in UserRegistry
  async function handleRegister() {
    if (!name.trim()) {
      toast("Name is required.", "err");
      return;
    }

    setLoading(true);

    try {
      const { registry } = await getCoreContracts(provider);
      await runTransaction(
        (signer) => registry.connect(signer).registerUser(name.trim(), bio.trim()),
        () => toast("Profile registered on-chain.", "ok"),
      );
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  // Claims contributor refund from a failed/refunded campaign
  async function claimRefund(campaignAddress) {
    setLoading(true);
    try {
      const campaign = await loadCampaign(provider, campaignAddress, wallet.address);
      const contract = getCampaignContract(campaignAddress, provider);
      await runTransaction(
        (signer) => contract.connect(signer).pullRefund(),
        () => toast(`Refund claimed for ${campaign.title}.`, "ok"),
      );
    } catch (error) {
      toast(error?.reason || error?.shortMessage || error.message, "err");
    } finally {
      setLoading(false);
    }
  }

  if (!wallet.isConnected) {
    return (
      <div className={styles.page}>
        <div className={styles.gate}>
          <div className={styles.gateIcon}>Wallet</div>
          <h2>Wallet not connected</h2>
          <p>Connect MetaMask to view or create your profile.</p>
          <Button variant="primary" size="lg" onClick={connectWallet}>
            Connect Wallet
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.profileCard}>
        <div className={styles.avatar}>{wallet.profile?.name?.slice(0, 2).toUpperCase() || "??"}</div>
        <div className={styles.profileInfo}>
          <div className={styles.profileName}>{wallet.profile?.name || "Anonymous"}</div>
          <div className={styles.profileAddr}>{wallet.address}</div>
          <div style={{ marginBottom: 10 }}>
            <Badge state={wallet.isRegistered ? "Active" : "Failed"} />
          </div>
          {wallet.profile?.bio && <div className={styles.profileBio}>{wallet.profile.bio}</div>}
        </div>
        <Button variant="secondary" size="sm" onClick={() => navigate("/create")}>
          New Campaign
        </Button>
      </div>

      {!wallet.isRegistered && (
        <div className={styles.registerCard}>
          <div className={styles.registerHeader}>
            <div className={styles.registerIcon}>Profile</div>
            <h2 className={styles.registerTitle}>Complete your profile</h2>
            <p className={styles.registerSub}>Register on-chain before creating campaigns.</p>
          </div>
          <div className={styles.registerForm}>
            <TextInput label="Display Name" placeholder="Your name" value={name} onChange={(event) => setName(event.target.value)} />
            <Textarea label="Bio / Avatar URL" placeholder="A short bio or link to your avatar" rows={2} value={bio} onChange={(event) => setBio(event.target.value)} />
            <Button variant="primary" fullWidth loading={loading} onClick={handleRegister}>
              Register On-chain
            </Button>
            <p className={styles.registerNote}>This writes your profile to the UserRegistry contract.</p>
          </div>
        </div>
      )}

      <div className={styles.tabBar}>
        <button className={`${styles.tabBtn} ${tab === "campaigns" ? styles.tabActive : ""}`} onClick={() => setTab("campaigns")}>
          My Campaigns
        </button>
        <button className={`${styles.tabBtn} ${tab === "contributions" ? styles.tabActive : ""}`} onClick={() => setTab("contributions")}>
          My Contributions
        </button>
      </div>

      {tab === "campaigns" && (
        <div>
          {myCampaigns.length === 0 ? (
            <div className={styles.empty}>
              <div className={styles.emptyIcon}>List</div>
              <div>You have not created any campaigns yet.</div>
            </div>
          ) : (
            <div className={styles.grid}>
              {myCampaigns.map((campaign) => (
                <CampaignCard key={campaign.address} campaign={campaign} />
              ))}
            </div>
          )}
          <div className={styles.createCta}>
            <Button variant="primary" onClick={() => navigate("/create")}>
              Launch New Campaign
            </Button>
          </div>
        </div>
      )}

      {tab === "contributions" && (
        <div className={styles.contribList}>
          {myContributions.length === 0 ? (
            <div className={styles.empty}>
              <div className={styles.emptyIcon}>ETH</div>
              <div>No contributions yet.</div>
            </div>
          ) : (
            myContributions.map((campaign) => (
              <div key={campaign.address} className={styles.contribRow}>
                <CampaignCard campaign={campaign} myContribEth={campaign.myContribEth} />
                {(campaign.state === "Failed" || campaign.state === "Refunded") && (
                  <div className={styles.refundBtn}>
                    <Button variant="ghost" size="sm" onClick={() => claimRefund(campaign.address)} loading={loading}>
                      Claim Refund
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
