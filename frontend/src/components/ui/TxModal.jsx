import { useApp } from "../../context/AppContext";
import Button from "./Button";
import styles from "./TxModal.module.css";

export default function TxModal() {
  const { txModal, closeTx } = useApp();
  if (!txModal.open) return null;

  const { state, hash, error } = txModal;
  const shortHash = hash ? hash.slice(0, 20) + "…" + hash.slice(-8) : "";

  return (
    <div className={styles.overlay} onClick={(e) => e.target === e.currentTarget && state === "success" && closeTx()}>
      <div className={styles.box}>
        {state === "confirm" && (
          <>
            <div className={`${styles.icon} ${styles.pending}`}>
              <span className="spinner" style={{ width: 24, height: 24, borderTopColor: "var(--blue)" }} />
            </div>
            <h3 className={styles.title}>Waiting for Confirmation</h3>
            <p className={styles.sub}>Please confirm this transaction in MetaMask. Do not close this window.</p>
          </>
        )}

        {state === "mining" && (
          <>
            <div className={`${styles.icon} ${styles.pending}`}>
              <span className="spinner" style={{ width: 24, height: 24, borderTopColor: "var(--blue)" }} />
            </div>
            <h3 className={styles.title}>Transaction Submitted</h3>
            <p className={styles.sub}>Waiting for block confirmation on the network…</p>
            <div className={styles.hash}>{shortHash}</div>
          </>
        )}

        {state === "success" && (
          <>
            <div className={`${styles.icon} ${styles.ok}`}>✓</div>
            <h3 className={`${styles.title} ${styles.green}`}>Transaction Confirmed!</h3>
            <p className={styles.sub}>Your transaction was successfully included on-chain.</p>
            <div className={styles.hash}>{shortHash}</div>
            <Button variant="primary" fullWidth onClick={closeTx}>
              Done
            </Button>
          </>
        )}

        {state === "error" && (
          <>
            <div className={`${styles.icon} ${styles.err}`}>✕</div>
            <h3 className={`${styles.title} ${styles.red}`}>Transaction Failed</h3>
            <p className={styles.sub}>{error || "An unknown error occurred. Please try again."}</p>
            <div className={styles.btnRow}>
              <Button variant="secondary" fullWidth onClick={closeTx}>
                Close
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
