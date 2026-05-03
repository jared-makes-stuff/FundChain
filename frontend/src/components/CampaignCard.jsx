import { useNavigate } from "react-router-dom";
import Badge from "./ui/Badge";
import styles from "./CampaignCard.module.css";

function countdown(ms) {
  const diff = ms - Date.now();
  if (diff <= 0) return "Ended";
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export default function CampaignCard({ campaign, myContribEth = null }) {
  const navigate = useNavigate();
  const { address, title, creator, goalEth, raisedEth, pct, deadlineMs, state } = campaign;
  const st = state.toLowerCase();
  const isFailed = st === "failed";
  const isEnded = st !== "active" || deadlineMs < Date.now();

  return (
    <div className={styles.card} onClick={() => navigate(`/campaign/${address}`)}>
      <div className={`${styles.banner} ${styles[st]}`} />

      <div className={styles.body}>
        <div className={styles.header}>
          <div className={styles.meta}>
            <div className={styles.title}>{title}</div>
            <div className={styles.creator}>
              {creator.slice(0, 6)}…{creator.slice(-4)}
            </div>
          </div>
          <Badge state={state} />
        </div>

        <div className={styles.amounts}>
          <span className={styles.raised}>
            {raisedEth.toFixed(3)} <span>ETH</span>
          </span>
          <span className={styles.goal}>of {goalEth} ETH</span>
        </div>

        <div className={styles.track}>
          <div className={`${styles.fill} ${isFailed ? styles.fillFailed : ""}`} style={{ width: `${pct}%` }} />
        </div>

        <div className={styles.footer}>
          <span className={styles.deadline}>
            {isEnded ? (
              "Ended"
            ) : (
              <>
                Ends in <strong>{countdown(deadlineMs)}</strong>
              </>
            )}
          </span>
          <span className={`${styles.pctLabel} ${isFailed ? styles.pctFailed : ""}`}>{isFailed ? "Refunds available" : `${pct}% funded`}</span>
        </div>

        {myContribEth !== null && parseFloat(myContribEth) > 0 && (
          <div className={styles.myContrib}>
            <span>Your contribution</span>
            <span className={styles.myContribVal}>{parseFloat(myContribEth).toFixed(4)} ETH</span>
          </div>
        )}
      </div>
    </div>
  );
}
