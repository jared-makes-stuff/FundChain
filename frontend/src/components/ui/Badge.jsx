import styles from "./Badge.module.css";

export default function Badge({ state }) {
  const s = (state || "active").toLowerCase();
  return (
    <span className={`${styles.badge} ${styles[s]}`}>
      <span className={styles.dot} />
      {state}
    </span>
  );
}
