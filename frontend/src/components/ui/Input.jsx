import styles from "./Input.module.css";

export function TextInput({ label, helper, error, ...props }) {
  return (
    <div className={styles.group}>
      {label && <label className={styles.label}>{label}</label>}
      <input className={`${styles.input} ${error ? styles.hasError : ""}`} {...props} />
      {(helper || error) && <span className={`${styles.helper} ${error ? styles.errorText : ""}`}>{error || helper}</span>}
    </div>
  );
}

export function EthInput({ label, balance, helper, error, ...props }) {
  return (
    <div className={styles.group}>
      {label && <label className={styles.label}>{label}</label>}
      <div className={styles.ethWrap}>
        <input type="number" min="0" step="0.01" className={`${styles.input} ${styles.ethInput} ${error ? styles.hasError : ""}`} {...props} />
        <span className={styles.ethSymbol}>ETH</span>
      </div>
      {balance && <span className={styles.helper}>Wallet balance: {balance} ETH</span>}
      {helper && <span className={styles.helper}>{helper}</span>}
      {error && <span className={`${styles.helper} ${styles.errorText}`}>{error}</span>}
    </div>
  );
}

export function Textarea({ label, helper, error, rows = 4, ...props }) {
  return (
    <div className={styles.group}>
      {label && <label className={styles.label}>{label}</label>}
      <textarea rows={rows} className={`${styles.input} ${styles.textarea} ${error ? styles.hasError : ""}`} {...props} />
      {(helper || error) && <span className={`${styles.helper} ${error ? styles.errorText : ""}`}>{error || helper}</span>}
    </div>
  );
}
