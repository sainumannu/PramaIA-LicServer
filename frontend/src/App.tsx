import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import HomePage from './pages/HomePage';
import SettingsPage from './pages/SettingsPage';
import LicensesPage from './pages/LicensesPage';
import CustomersPage from './pages/CustomersPage';
import RolesPage from './pages/RolesPage';
import GuidePage from './pages/GuidePage';
import WizardsPage from './pages/WizardsPage';
import LicenseWizardPage from './pages/LicenseWizardPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/licenses" element={<LicensesPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/roles" element={<RolesPage />} />
        <Route path="/guide" element={<GuidePage />} />
        <Route path="/wizards" element={<WizardsPage />} />
        <Route path="/wizards/new-license" element={<LicenseWizardPage mode="new" />} />
        <Route path="/wizards/update-license" element={<LicenseWizardPage mode="update" />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

