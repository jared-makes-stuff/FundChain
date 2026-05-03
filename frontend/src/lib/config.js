export const FACTORY_ADDRESS = import.meta.env.VITE_CROWDFUND_FACTORY_ADDRESS?.trim() || "";

export function getConfigError() {
  if (!FACTORY_ADDRESS) {
    return "Set VITE_CROWDFUND_FACTORY_ADDRESS in frontend/.env before using the dApp.";
  }

  return null;
}
