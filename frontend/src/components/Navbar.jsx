import { NavLink } from "react-router-dom";
import { useApp } from "../context/AppContext";
import styles from "./Navbar.module.css";

export default function Navbar() {
  const { wallet, connectWallet, disconnectWallet } = useApp();

  return (
    <nav className={styles.nav}>
      <NavLink to="/" className={styles.logo}>
        <div className={styles.logoIcon}>⛓</div>
        Fund<span>Chain</span>
      </NavLink>

      <ul className={styles.links}>
        <li>
          <NavLink to="/" className={({ isActive }) => (isActive ? styles.active : "")}>
            Explore
          </NavLink>
        </li>
        <li>
          <NavLink to="/create" className={({ isActive }) => (isActive ? styles.active : "")}>
            Create
          </NavLink>
        </li>
        <li>
          <NavLink to="/profile" className={({ isActive }) => (isActive ? styles.active : "")}>
            Profile
          </NavLink>
        </li>
      </ul>

      {wallet.isConnected ? (
        <button className={`${styles.walletBtn} ${styles.connected}`} onClick={disconnectWallet}>
          <span className={styles.dot} />
          {wallet.short}
        </button>
      ) : (
        <button className={`${styles.walletBtn} ${styles.disconnected}`} onClick={connectWallet}>
          Connect Wallet
        </button>
      )}
    </nav>
  );
}
