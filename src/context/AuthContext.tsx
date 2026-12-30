import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, setAuthToken } from '../services/api';
import { disconnectGmail } from '../services/gmailAuth';
import {
  listOfflineReports,
  removeOfflineReport,
  updateOfflineReportStatus,
} from '../utils/offlineDb';
import type { AppNotification, UserPublic, WSMessage } from '../types/domain';

interface ToastItem {
  id: string;
  title: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

type WSEventListener = (msg: WSMessage) => void;

interface AuthContextValue {
  user: UserPublic | null;
  isAuthenticated: boolean;
  demoMode: boolean;
  aiLiveAvailable: boolean;
  wsConnected: boolean;
  isOnline: boolean;
  pendingOfflineCount: number;
  notifications: AppNotification[];
  unreadNotificationCount: number;
  login: (email: string, password: string) => Promise<UserPublic>;
  register: (payload: Parameters<typeof api.register>[0]) => Promise<UserPublic>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  refreshOfflineCount: () => Promise<void>;
  syncOfflineQueue: () => Promise<{ synced: number; failed: number }>;
  subscribeWS: (listener: WSEventListener) => () => void;
  pushToast: (title: string, tone?: ToastItem['tone']) => void;
  setDemoModeFlag: (val: boolean) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [demoMode, setDemoMode] = useState(true);
  const [aiLiveAvailable, setAiLiveAvailable] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const listenersRef = useRef<Set<WSEventListener>>(new Set());
  const syncingRef = useRef(false);
  const userIdRef = useRef<string | null>(null);
  const userRoleRef = useRef<string | null>(null);

  useEffect(() => {
    userIdRef.current = user?.id ?? null;
    userRoleRef.current = user?.role ?? null;
  }, [user]);

  const refreshNotifications = useCallback(async () => {
    if (!userIdRef.current) return;
    try {
      const res = await api.getNotifications();
      setNotifications(res.notifications);
      setUnreadNotificationCount(res.unreadCount);
    } catch {
      // Non-fatal notification sync failure
    }
  }, []);

  const markNotificationRead = useCallback(async (id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    setNotifications((prev) =>
      prev.map((n) => (n.id === id && !n.readBy.includes(uid) ? { ...n, readBy: [...n.readBy, uid] } : n))
    );
    setUnreadNotificationCount((prev) => Math.max(0, prev - 1));
    try {
      await api.markNotificationRead(id);
    } catch {
      void refreshNotifications();
    }
  }, [refreshNotifications]);

  const markAllNotificationsRead = useCallback(async () => {
    const uid = userIdRef.current;
    if (!uid) return;
    setNotifications((prev) =>
      prev.map((n) => (!n.readBy.includes(uid) ? { ...n, readBy: [...n.readBy, uid] } : n))
    );
    setUnreadNotificationCount(0);
    try {
      await api.markAllNotificationsRead();
    } catch {
      void refreshNotifications();
    }
  }, [refreshNotifications]);

  const pushToast = useCallback((title: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const refreshOfflineCount = useCallback(async () => {
    try {
      const items = await listOfflineReports();
      setPendingOfflineCount(items.length);
    } catch {
      // IndexedDB unavailable in private browsing
    }
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    if (syncingRef.current || !user || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return { synced: 0, failed: 0 };
    }
    syncingRef.current = true;
    let synced = 0;
    let failed = 0;
    try {
      const pending = await listOfflineReports();
      for (const item of pending) {
        await updateOfflineReportStatus(item.clientRequestId, {
          syncStatus: 'syncing',
          attempts: (item.attempts || 0) + 1,
        });
        try {
          await api.createIncident({
            clientRequestId: item.clientRequestId,
            originalTimestamp: item.originalTimestamp,
            title: item.title,
            description: item.description,
            disasterType: item.disasterType,
            locationText: item.locationText,
            state: item.state,
            district: item.district,
            region: item.region,
            latitude: item.latitude,
            longitude: item.longitude,
            peopleAffected: item.peopleAffected,
            language: item.language,
            contactNote: item.contactNote,
          });
          await removeOfflineReport(item.clientRequestId);
          synced += 1;
        } catch (err) {
          failed += 1;
          await updateOfflineReportStatus(item.clientRequestId, {
            syncStatus: 'failed',
            lastError: err instanceof Error ? err.message : 'Sync failed',
          });
        }
      }
      if (synced > 0) {
        pushToast(`Synced ${synced} offline report(s) to ReliefNet.`, 'success');
      }
      if (failed > 0) {
        pushToast(`${failed} offline report(s) could not sync yet.`, 'warning');
      }
    } catch {
      // Ignore storage error
    } finally {
      syncingRef.current = false;
      await refreshOfflineCount();
    }
    return { synced, failed };
  }, [pushToast, refreshOfflineCount, user]);

  useEffect(() => {
    refreshOfflineCount();
    const handleOnline = () => {
      setIsOnline(true);
      pushToast('Connection restored. Checking offline queue…', 'info');
      void syncOfflineQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
      pushToast('Offline Mode active. New reports queue locally.', 'warning');
    };
    const handleSWMessage = (event: MessageEvent) => {
      if (event.data?.type === 'SYNC_OFFLINE_REPORTS') {
        void syncOfflineQueue();
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    navigator.serviceWorker?.addEventListener('message', handleSWMessage);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      navigator.serviceWorker?.removeEventListener('message', handleSWMessage);
    };
  }, [pushToast, refreshOfflineCount, syncOfflineQueue]);

  useEffect(() => {
    api
      .getPublicOverview()
      .then((res) => {
        setDemoMode(res.demoMode);
        setAiLiveAvailable(res.aiLiveAvailable);
      })
      .catch(() => {
        // Ignore initial public overview error
      });
  }, []);

  // Real WebSocket connection with automatic reconnect when authenticated
  useEffect(() => {
    if (!user) {
      setWsConnected(false);
      return;
    }

    let socket: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      socket = new WebSocket(wsUrl);

      socket.onopen = () => {
        if (!disposed) setWsConnected(true);
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as WSMessage;
          if (msg.type === 'config:updated') {
            setDemoMode(msg.payload.demoMode);
            setAiLiveAvailable(msg.payload.aiLiveAvailable);
          } else if (msg.type === 'notification:created') {
            const n = msg.payload;
            const uid = userIdRef.current;
            const role = userRoleRef.current;
            const isRelevant = n.targetUserId
              ? n.targetUserId === uid
              : n.targetRole === 'all' || n.targetRole === role;
            if (isRelevant) {
              setNotifications((prev) => [n, ...prev.filter((x) => x.id !== n.id)].slice(0, 60));
              setUnreadNotificationCount((prev) => prev + 1);
              pushToast(n.title, n.type === 'rejected' ? 'warning' : 'info');
            }
          }
          listenersRef.current.forEach((fn) => fn(msg));
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onclose = () => {
        if (disposed) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connect, 3500);
      };

      socket.onerror = () => {
        socket?.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [user, pushToast]);

  // Initial fetch on login + reliable polling fallback when WebSocket is disconnected
  useEffect(() => {
    if (!user) {
      setNotifications([]);
      setUnreadNotificationCount(0);
      return;
    }
    void refreshNotifications();
    if (wsConnected) return;
    const poll = window.setInterval(() => {
      void refreshNotifications();
    }, 20000);
    return () => window.clearInterval(poll);
  }, [user, wsConnected, refreshNotifications]);

  const subscribeWS = useCallback((listener: WSEventListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email, password);
    setAuthToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (payload: Parameters<typeof api.register>[0]) => {
    const res = await api.register(payload);
    setAuthToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    void disconnectGmail();
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await api.me();
      setUser(res.user);
    } catch {
      // Keep current session state on transient error
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        demoMode,
        aiLiveAvailable,
        wsConnected,
        isOnline,
        pendingOfflineCount,
        notifications,
        unreadNotificationCount,
        login,
        register,
        logout,
        refreshUser,
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        refreshOfflineCount,
        syncOfflineQueue,
        subscribeWS,
        pushToast,
        setDemoModeFlag: setDemoMode,
      }}
    >
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[1200] flex flex-col gap-2 max-w-sm pointer-events-none"
        >
          {toasts.map((t) => {
            const accent =
              t.tone === 'success'
                ? 'bg-[#86EFAC]'
                : t.tone === 'error'
                  ? 'bg-[#EF4444]'
                  : t.tone === 'warning'
                    ? 'bg-[#F97316]'
                    : 'bg-[#22C55E]';
            return (
              <div
                key={t.id}
                className="pointer-events-auto flex items-center gap-3 bg-[#163B2B] text-white px-4 py-3 rounded-md shadow-lg border border-white/15 text-sm"
              >
                <span className={`w-2 h-2 rounded-sm shrink-0 ${accent}`} aria-hidden="true" />
                <span className="leading-snug">{t.title}</span>
              </div>
            );
          })}
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
