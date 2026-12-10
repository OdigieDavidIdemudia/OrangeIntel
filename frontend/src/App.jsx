import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import MainLayout from './components/layout/MainLayout';
import PublicShell from './components/layout/PublicShell';
import LoginScreen from './screens/LoginScreen';
import ThreatsView from './screens/ThreatsView';

import AdvisoryBuilder from './screens/AdvisoryBuilder';

import ReportBuilder from './screens/ReportBuilder';
import SettingsScreen from './screens/SettingsScreen';
import MonitoringScreen from './screens/MonitoringScreen';
import ThreatDashboard from './screens/ThreatDashboard';
import AdminDashboard from './screens/AdminDashboard';
import IocLookupScreen from './screens/IocLookupScreen';
import PrivacyPolicyScreen from './screens/PrivacyPolicyScreen';

import ForceMfaSetup from './screens/ForceMfaSetup';
import ForcePasswordChange from './screens/ForcePasswordChange';

const RequireAuth = ({ children }) => {
  const { token, user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <div>Loading...</div>; // Replace with a proper spinner if available
  }

  if (!token) {
    // The queue is public: send anonymous visitors arriving at the site root
    // straight to the open feed instead of the login wall. Deep links to
    // protected screens still bounce through /login and return afterwards.
    if (location.pathname === '/') {
      return <Navigate to="/threats" replace />;
    }
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (user?.requiresPasswordChange) {
    return <ForcePasswordChange />;
  }

  if (user?.mfaEnforced && !user?.mfaEnabled) {
    return <ForceMfaSetup />;
  }

  return children;
};

const RequireAdmin = ({ children }) => {
  const { user, loading } = useAuth();
  
  if (loading) return <div>Loading...</div>;
  
  const isSuperAdmin = user?.roles?.includes('SuperAdmin');
  
  if (!isSuperAdmin) {
    return <Navigate to="/" replace />;
  }
  
  return children;
};

// The threat queue is the open front door: anonymous visitors get a read-only
// public feed, signed-in analysts get the full triage workspace in MainLayout.
const ThreatsEntry = () => {
  const { token, user, loading } = useAuth();

  if (loading) return <div>Loading...</div>;

  if (!token) {
    return (
      <PublicShell>
        <ThreatsView isPublic />
      </PublicShell>
    );
  }

  if (user?.requiresPasswordChange) return <ForcePasswordChange />;
  if (user?.mfaEnforced && !user?.mfaEnabled) return <ForceMfaSetup />;

  return (
    <MainLayout>
      <ThreatsView />
    </MainLayout>
  );
};

function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/privacy" element={<PrivacyPolicyScreen />} />
            <Route path="/login" element={<LoginScreen />} />
            <Route path="/threats" element={<ThreatsEntry />} />

            <Route path="/" element={
              <RequireAuth>
                <MainLayout />
              </RequireAuth>
            }>
              <Route index element={<ThreatDashboard />} />
              <Route path="dashboard" element={<ThreatDashboard />} />

              <Route path="advisories" element={<Navigate to="/advisories/new" />} />
              <Route path="advisories/:id" element={<AdvisoryBuilder />} />

              <Route path="reports" element={<ReportBuilder />} />

              <Route path="ioc" element={<IocLookupScreen />} />

              <Route path="settings" element={<SettingsScreen />} />

              <Route path="admin" element={
                <RequireAdmin>
                  <AdminDashboard />
                </RequireAdmin>
              } />

              <Route path="*" element={<div>404 Not Found</div>} />
            </Route>

            <Route path="/monitor" element={
              <RequireAuth>
                <MonitoringScreen />
              </RequireAuth>
            } />
          </Routes>
          <Toaster
            position="bottom-right"
            toastOptions={{
              style: {
                background: 'var(--bg-panel)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              },
              success: {
                iconTheme: {
                  primary: 'var(--color-success)',
                  secondary: 'var(--bg-panel)',
                },
              },
              error: {
                iconTheme: {
                  primary: 'var(--color-danger)',
                  secondary: 'var(--bg-panel)',
                },
              },
            }}
          />
        </BrowserRouter>
      </ThemeProvider>
    </AuthProvider>
  );
}

export default App;
