import styles from "./Button.module.css";

export default function Button({ children, variant = "primary", size = "md", fullWidth = false, loading = false, disabled = false, onClick, type = "button" }) {
  return (
    <button type={type} className={[styles.btn, styles[variant], styles[size], fullWidth ? styles.full : "", loading ? styles.loading : ""].join(" ")} disabled={disabled || loading} onClick={onClick}>
      {loading && <span className="spinner" style={{ width: 14, height: 14 }} />}
      {children}
    </button>
  );
}
