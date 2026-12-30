import { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DashboardLayout, type AppRoute } from './layouts/DashboardLayout';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { AICommandCentrePage } from './pages/AICommandCentrePage';
import { DigitalTwinPage } from './pages/DigitalTwinPage';
import { ResourceOptimizationPage } from './pages/ResourceOptimizationPage';
import { EmergencyReportPage } from './pages/EmergencyReportPage';
import { AIAnalysisPage } from './pages/AIAnalysisPage';
import { LiveMapPage } from './pages/LiveMapPage';
import { ResourcesPage } from './pages/ResourcesPage';
import { CoordinationPage } from './pages/CoordinationPage';
import { MissionControlPage } from './pages/MissionControlPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { PredictiveAnalyticsPage } from './pages/PredictiveAnalyticsPage';
import { AdminPage } from './pages/AdminPage';
import { ProfilePage } from './pages/ProfilePage';
import { ResponderQueuePage } from './pages/ResponderQueuePage';
import { NGODashboardPage } from './pages/NGODashboardPage';
import { MyRequestsPage } from './pages/MyRequestsPage';
import { ExcelDatabasePage } from './pages/ExcelDatabasePage';

type ViewMode = 'landing' | 'auth' | 'app';

function ReliefNetShell() {
  const { isAuthenticated } = useAuth();
  const [view, setView] = useState<ViewMode>('landing');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [intendedRoute, setIntendedRoute] = useState<AppRoute>('dashboard');
  const [activeRoute, setActiveRoute] = useState<AppRoute>('dashboard');
  const [contextIncidentId, setContextIncidentId] = useState<string | null>(null);

  const openAppRoute = (route: AppRoute, context?: { incidentId?: string }) => {
    setContextIncidentId(context?.incidentId ?? null);
    if (!isAuthenticated) {
      setIntendedRoute(route);
      setAuthMode('login');
      setView('auth');
      return;
    }
    setActiveRoute(route);
    setView('app');
    window.scrollTo({ top: 0 });
  };

  if (view === 'landing') {
    return (
      <LandingPage
        onNavigateDashboard={() => openAppRoute('dashboard')}
        onNavigateReport={() => openAppRoute('report')}
        onNavigateAuth={(mode = 'login') => {
          setAuthMode(mode);
          setIntendedRoute('dashboard');
          setView('auth');
        }}
      />
    );
  }

  if (view === 'auth' || !isAuthenticated) {
    return (
      <AuthPage
        initialMode={authMode}
        onSuccess={() => {
          setActiveRoute(intendedRoute);
          setView('app');
          window.scrollTo({ top: 0 });
        }}
        onBackHome={() => setView('landing')}
      />
    );
  }

  return (
    <DashboardLayout
      activeRoute={activeRoute}
      onNavigate={(route) => openAppRoute(route)}
      onExitToLanding={() => {
        setView('landing');
        window.scrollTo({ top: 0 });
      }}
    >
      {activeRoute === 'dashboard' && <DashboardPage onNavigate={openAppRoute} />}
      {activeRoute === 'responder-queue' && (
        <ResponderQueuePage initialIncidentId={contextIncidentId} />
      )}
      {activeRoute === 'ngo-dashboard' && <NGODashboardPage />}
      {activeRoute === 'my-requests' && <MyRequestsPage onNavigate={openAppRoute} />}
      {activeRoute === 'ai-command' && <AICommandCentrePage />}
      {activeRoute === 'digital-twin' && <DigitalTwinPage />}
      {activeRoute === 'optimization' && <ResourceOptimizationPage />}
      {activeRoute === 'report' && <EmergencyReportPage onNavigate={openAppRoute} />}
      {activeRoute === 'ai-analysis' && <AIAnalysisPage initialIncidentId={contextIncidentId} />}
      {activeRoute === 'map' && <LiveMapPage onNavigate={openAppRoute} />}
      {activeRoute === 'resources' && <ResourcesPage />}
      {activeRoute === 'coordination' && <CoordinationPage initialIncidentId={contextIncidentId} />}
      {activeRoute === 'missions' && <MissionControlPage />}
      {activeRoute === 'analytics' && <AnalyticsPage />}
      {activeRoute === 'predictive' && <PredictiveAnalyticsPage />}
      {activeRoute === 'excel-db' && <ExcelDatabasePage />}
      {activeRoute === 'admin' && <AdminPage />}
      {activeRoute === 'profile' && <ProfilePage />}
    </DashboardLayout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ReliefNetShell />
    </AuthProvider>
  );
}
