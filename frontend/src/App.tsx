import { Routes, Route } from "react-router-dom";
import AppShell from "@/components/AppShell";
import Home from "@/pages/Home";
import Memory from "@/pages/Memory";
import Model from "@/pages/Model";
import Reports from "@/pages/Reports";
import Devices from "@/pages/Devices";
import Settings from "@/pages/Settings";

export default function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/memory" element={<Memory />} />
        <Route path="/model" element={<Model />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/devices" element={<Devices />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </AppShell>
  );
}
