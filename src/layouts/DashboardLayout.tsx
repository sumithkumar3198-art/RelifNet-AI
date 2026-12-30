import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  BrainCircuit,
  CheckCheck,
  ClipboardList,
  Compass,
  FileWarning,
  FolderOpen,
  GitMerge,
  Globe2,
  HandHeart,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Map as MapIcon,
  Menu,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  UserCircle,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatRelativeTime, getRoleLabel } from '../utils/format';

export type AppRoute =
  | 'dashboard'
  | 'responder-queue'
  | 'ngo-dashboard'
  | 'my-requests'
  | 'ai-command'
  | 'digital-twin'
  | 'optimization'
  | 'report'
  | 'ai-analysis'
  | 'map'
  | 'resources'
  | 'coordination'
  | 'missions'
  | 'analytics'
  | 'predictive'
  | 'excel-db'
  | 'admin'
  | 'profile';

interface DashboardLayoutProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute, context?: { incidentId?: string }) => void;
  onExitToLanding: () => void;
  children: React.ReactNode;
}

const ROUTE_TITLES: Record<AppRoute, string> = {
  dashboard: 'National Intelligence Dashboard',
  'responder-queue': 'Active Incident Queue',
  'ngo-dashboard': 'NGO Coordination Dashboard',
  'my-requests': 'My Emergency Requests',
  'ai-command': 'AI Command Centre',
  'digital-twin': 'Disaster Digital Twin',
  optimization: 'Resource Optimisation Engine',
  report: 'Emergency Reporting & Voice',
  'ai-analysis': 'AI Emergency Analysis',
  map: 'Live Incident Map',
  resources: 'Resource Management',
  coordination: 'Incident Intelligence & Review',
  missions: 'Responder Mission Control',
  analytics: 'Analytics & Reports',
  predictive: 'Predictive Analytics',
  'excel-db': 'Excel Database Folder',
  admin: 'Admin Console & Audit Logs',
  profile: 'Profile & Settings',
};

export function DashboardLayout({
  activeRoute,
  onNavigate,
  onExitToLanding,
  children,
}: DashboardLayoutProps) {
  const {
    user,
    demoMode,
    wsConnected,
    isOnline,
    pendingOfflineCount,
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
    logout,
  } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  if (!user) return null;

  const isStaff = user.role === 'admin' || user.role === 'responder' || user.role === 'ngo';

  const navGroups: Array<{
    label: string;
    items: Array<{
      id: AppRoute;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      visible: boolean;
    }>;
  }> = [
    {
      label: 'Intelligence',
      items: [
        { id: 'dashboard', label: 'National Dashboard', icon: LayoutDashboard, visible: true },
        { id: 'ai-command', label: 'AI Command Centre', icon: BrainCircuit, visible: isStaff },
        { id: 'digital-twin', label: 'Disaster Digital Twin', icon: Globe2, visible: isStaff },
        { id: 'predictive', label: 'Predictive Analytics', icon: TrendingUp, visible: isStaff },
      ],
    },
    {
      label: 'Operations',
      items: [
        { id: 'report', label: 'Report Emergency', icon: FileWarning, visible: true },
        { id: 'my-requests', label: 'My Emergency Requests', icon: ClipboardList, visible: user.role === 'citizen' || user.role === 'admin' },
        { id: 'responder-queue', label: 'Active Incident Queue', icon: ListChecks, visible: user.role === 'responder' || user.role === 'admin' },
        { id: 'ngo-dashboard', label: 'NGO Coordination', icon: HandHeart, visible: user.role === 'ngo' || user.role === 'admin' },
        { id: 'ai-analysis', label: 'AI Analysis', icon: Sparkles, visible: true },
        { id: 'map', label: 'Live Incident Map', icon: MapIcon, visible: true },
        { id: 'resources', label: 'Resources', icon: Boxes, visible: true },
        { id: 'optimization', label: 'Resource Optimiser', icon: SlidersHorizontal, visible: user.role === 'admin' || user.role === 'ngo' },
        { id: 'coordination', label: 'Incident Intelligence', icon: GitMerge, visible: isStaff },
        { id: 'missions', label: 'Mission Control', icon: Compass, visible: isStaff },
      ],
    },
    {
      label: 'System',
      items: [
        { id: 'excel-db', label: 'Excel Database', icon: FolderOpen, visible: isStaff },
        { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3, visible: isStaff },
        { id: 'admin', label: 'Admin & Approvals', icon: Shield, visible: user.role === 'admin' },
        { id: 'profile', label: 'Profile & Settings', icon: Settings, visible: true },
      ],
    },
  ];

  const handleNav = (id: AppRoute) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#163B2B] text-white">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <button
          type="button"
          onClick={onExitToLanding}
          className="flex flex-col items-start text-left shrink-0"
        >
          <span className="text-base font-bold tracking-tight text-white whitespace-nowrap leading-tight">
            ReliefNet AI
          </span>
          <span className="text-[10px] text-[#86EFAC] tracking-wide whitespace-nowrap leading-tight">
            National Command
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-emerald-100 hover:text-white"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => {
          const visibleItems = group.items.filter((i) => i.visible);
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.label}>
              <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-200/60">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNav(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#15803D] text-white shadow-sm'
                          : 'text-emerald-50/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#86EFAC]' : ''}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 shrink-0">
        <div className="flex items-center gap-2.5">
          <UserCircle className="w-8 h-8 text-[#86EFAC] shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-white truncate">{user.name}</p>
            <p className="text-xs text-emerald-200/75 truncate">{getRoleLabel(user.role)}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            logout();
            onExitToLanding();
          }}
          className="mt-3 w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-emerald-50 bg-white/10 hover:bg-white/15 rounded-md transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F1F8F2] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 left-0 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[1050] lg:hidden flex">
          <div className="w-64 h-full shadow-2xl">{sidebarContent}</div>
          <div
            className="flex-1 bg-[#163B2B]/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-emerald-950/10 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-[#163B2B]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400">ReliefNet</span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <span className="font-semibold text-[#1F2937] truncate">
                {ROUTE_TITLES[activeRoute]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {(!isOnline || pendingOfflineCount > 0) && (
              <button
                type="button"
                onClick={() => onNavigate('report')}
                className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded border whitespace-nowrap ${
                  !isOnline
                    ? 'bg-orange-50 border-orange-200 text-[#C2410C]'
                    : 'bg-emerald-50 border-emerald-200 text-[#166534]'
                }`}
                title="View offline emergency report queue"
              >
                <WifiOff className="w-3.5 h-3.5" />
                {!isOnline
                  ? `Offline Mode${pendingOfflineCount > 0 ? ` · ${pendingOfflineCount} queued` : ''}`
                  : `${pendingOfflineCount} queued`}
              </button>
            )}
            {demoMode && (
              <span className="hidden sm:inline text-[11px] font-mono font-medium text-[#A16207] whitespace-nowrap">
                DEMO MODE
              </span>
            )}
            <span
              className="hidden md:inline-flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap"
              title={wsConnected ? 'WebSocket live sync connected' : 'Reconnecting live sync'}
            >
              <Activity
                className={`w-3.5 h-3.5 ${wsConnected ? 'text-[#15803D]' : 'text-slate-400'}`}
              />
              {wsConnected ? 'Live sync' : 'Connecting'}
            </span>
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative p-2 rounded-md border border-emerald-950/15 text-[#163B2B] hover:bg-[#F1F8F2] transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setNotifOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-emerald-950/15 rounded-md shadow-xl z-40 overflow-hidden">
                    <div className="px-4 py-3 border-b border-emerald-950/10 flex items-center justify-between bg-[#F1F8F2]">
                      <span className="text-xs font-semibold text-[#163B2B]">
                        Notifications ({unreadNotificationCount} unread)
                      </span>
                      {unreadNotificationCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllNotificationsRead()}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D] hover:underline"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <p className="p-5 text-xs text-slate-500 text-center">
                          No role notifications yet. Updates appear here in real time.
                        </p>
                      ) : (
                        notifications.slice(0, 15).map((n) => {
                          const unread = !n.readBy.includes(user.id);
                          return (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => {
                                if (unread) void markNotificationRead(n.id);
                                setNotifOpen(false);
                                if (user.role === 'citizen') onNavigate('my-requests');
                                else if (user.role === 'responder') onNavigate('responder-queue', n.incidentId ? { incidentId: n.incidentId } : undefined);
                                else if (user.role === 'ngo') onNavigate('ngo-dashboard');
                                else if (n.type === 'submitted') onNavigate('admin');
                              }}
                              className={`w-full text-left px-4 py-3 hover:bg-[#F1F8F2]/70 transition-colors ${
                                unread ? 'bg-emerald-50/60' : 'bg-white'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-xs font-semibold text-[#163B2B] leading-snug">
                                  {unread && (
                                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#15803D] mr-1.5 align-middle" />
                                  )}
                                  {n.title}
                                </p>
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  {formatRelativeTime(n.createdAt)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                                {n.message}
                              </p>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('report')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Report Emergency
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
