import { Routes, Route } from "react-router-dom";
import { AppProvider } from "./context/AppContext";
import Navbar from "./components/Navbar";
import TxModal from "./components/ui/TxModal";
import Toasts from "./components/ui/Toasts";
import CampaignList from "./pages/CampaignList";
import CreateCampaign from "./pages/CreateCampaign";
import CampaignDetail from "./pages/CampaignDetail";
import FraudAppeal from "./pages/FraudAppeal";
import Profile from "./pages/Profile";

export default function App() {
  return (
    <AppProvider>
      <Navbar />
      <Routes>
        <Route path="/" element={<CampaignList />} />
        <Route path="/create" element={<CreateCampaign />} />
        <Route path="/campaign/:address" element={<CampaignDetail />} />
        <Route path="/appeal/:address" element={<FraudAppeal />} />
        <Route path="/profile" element={<Profile />} />
      </Routes>
      <TxModal />
      <Toasts />
    </AppProvider>
  );
}
