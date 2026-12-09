import { Routes, Route } from "react-router-dom";
import AppShell from "@/components/AppShell";
import Welcome from "@/pages/Welcome";
import SmartAgent from "@/pages/SmartAgent";
import Home from "@/pages/Home";
import Memory from "@/pages/Memory";
import Model from "@/pages/Model";
import Reports from "@/pages/Reports";
import Devices from "@/pages/Devices";
import Settings from "@/pages/Settings";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Welcome />} />
      <Route path="/dashboard" element={<AppShell><Home /></AppShell>} />
      <Route path="/agent" element={<AppShell><SmartAgent /></AppShell>} />
      <Route path="/memory" element={<AppShell><Memory /></AppShell>} />
      <Route path="/model" element={<AppShell><Model /></AppShell>} />
      <Route path="/reports" element={<AppShell><Reports /></AppShell>} />
      <Route path="/devices" element={<AppShell><Devices /></AppShell>} />
      <Route path="/settings" element={<AppShell><Settings /></AppShell>} />
      <Route path="*" element={<Welcome />} />
    </Routes>
  );
}
