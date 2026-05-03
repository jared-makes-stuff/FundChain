import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { BrowserProvider } from "ethers";
import { getConfigError } from "../lib/config";
import { getEthereum, loadWalletData } from "../lib/contracts";

const AppContext = createContext(null);

function getDefaultWallet() {
  return {
    isConnected: false,
    address: null,
    short: null,
    balance: "0.0000",
    isRegistered: false,
    profile: null,
  };
}

export function AppProvider({ children }) {
  // Shared app-level wallet and UI transaction state
  const [wallet, setWallet] = useState(getDefaultWallet);
  const [provider, setProvider] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [txModal, setTxModal] = useState({ open: false, state: null, hash: null, error: null });
  const [refreshKey, setRefreshKey] = useState(0);
  const [configError] = useState(getConfigError);

  // Lightweight toast queue with auto-expiry
  const toast = useCallback((message, type = "info") => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((item) => item.id !== id)), 4000);
  }, []);

  const showTx = useCallback((state, hash = null, error = null) => {
    setTxModal({ open: true, state, hash, error });
  }, []);

  const closeTx = useCallback(() => {
    setTxModal({ open: false, state: null, hash: null, error: null });
  }, []);

  // Refreshes wallet-derived contract state for the active address
  const refreshWallet = useCallback(
    async (currentProvider, address) => {
      if (!currentProvider || !address) {
        setWallet(getDefaultWallet());
        return;
      }

      try {
        const walletData = await loadWalletData(currentProvider, address);
        setWallet({
          isConnected: true,
          ...walletData,
        });
      } catch (error) {
        toast(error.message, "err");
      }
    },
    [toast],
  );

  const refreshApp = useCallback(() => {
    setRefreshKey((value) => value + 1);
  }, []);

  const connectWallet = useCallback(async () => {
    try {
      const ethereum = getEthereum();
      if (!ethereum) {
        throw new Error("MetaMask was not detected in this browser.");
      }

      if (configError) {
        throw new Error(configError);
      }

      const nextProvider = new BrowserProvider(ethereum);
      await nextProvider.send("eth_requestAccounts", []);
      const signer = await nextProvider.getSigner();
      const address = await signer.getAddress();

      setProvider(nextProvider);
      await refreshWallet(nextProvider, address);
    } catch (error) {
      toast(error.message, "err");
    }
  }, [configError, refreshWallet, toast]);

  const disconnectWallet = useCallback(() => {
    setWallet(getDefaultWallet());
    setProvider(null);
  }, []);

  // Wraps transaction lifecycle so all pages share identical UX states
  const runTransaction = useCallback(
    async (txFactory, onSuccess) => {
      try {
        if (!provider) {
          throw new Error("Connect your wallet first.");
        }

        const signer = await provider.getSigner();
        showTx("confirm");
        const tx = await txFactory(signer);
        showTx("mining", tx.hash);
        await tx.wait();
        showTx("success", tx.hash);

        const address = await signer.getAddress();
        await refreshWallet(provider, address);
        refreshApp();
        onSuccess?.(tx);
        return tx;
      } catch (error) {
        const message = error?.reason || error?.shortMessage || error?.message || "Transaction failed.";
        showTx("error", null, message);
        throw error;
      }
    },
    [provider, refreshApp, refreshWallet, showTx],
  );

  useEffect(() => {
    // Auto-hydrate connected account on initial load
    const ethereum = getEthereum();
    if (!ethereum || configError) return;

    const nextProvider = new BrowserProvider(ethereum);
    setProvider(nextProvider);

    nextProvider
      .send("eth_accounts", [])
      .then(async (accounts) => {
        if (!accounts.length) return;
        await refreshWallet(nextProvider, accounts[0]);
      })
      .catch(() => {});
  }, [configError, refreshWallet]);

  useEffect(() => {
    // React to wallet/account and chain changes from MetaMask
    const ethereum = getEthereum();
    if (!ethereum) return;

    const handleAccountsChanged = async (accounts) => {
      if (!accounts.length) {
        disconnectWallet();
        return;
      }

      const nextProvider = new BrowserProvider(ethereum);
      setProvider(nextProvider);
      await refreshWallet(nextProvider, accounts[0]);
      refreshApp();
    };

    const handleChainChanged = () => {
      window.location.reload();
    };

    ethereum.on("accountsChanged", handleAccountsChanged);
    ethereum.on("chainChanged", handleChainChanged);

    return () => {
      ethereum.removeListener("accountsChanged", handleAccountsChanged);
      ethereum.removeListener("chainChanged", handleChainChanged);
    };
  }, [disconnectWallet, refreshApp, refreshWallet]);

  return (
    <AppContext.Provider
      value={{
        wallet,
        provider,
        connectWallet,
        disconnectWallet,
        toasts,
        toast,
        txModal,
        showTx,
        closeTx,
        runTransaction,
        refreshApp,
        refreshKey,
        configError,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
