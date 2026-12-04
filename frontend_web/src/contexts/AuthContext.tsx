import RouteLoadingState from '../components/ui/RouteLoadingState';
import { AhpraProvider } from './AhpraContext';
import { Box } from '@mui/material';
import DashboardContentState from '../components/dashboard/DashboardContentState';
import {announceSession, bearerBelongsToDifferentUser, claimUserBrowserStorage, expireBrowserSession, getSessionGeneration, logoutSession, watchSession} from '../../landing_next/shared/browser-session';
// src/contexts/AuthContext.tsx

import {
  createContext,
  useContext,
  ReactNode,
  useEffect,
  useState,
  Dispatch,
  SetStateAction,
  useCallback,
  useMemo,
} from "react";
import {
  getRooms,
  getAdminPersonaAssignments,
  hasAdminCapability,
  normalizeAdminAssignments,
  normalizeAdminCapability,
  resolvePersonaSelection,
  type PersonaMode,
  type AdminLevel,
} from "@chemisttasker/shared-core";
import { AdminCapability } from "../constants/adminCapabilities";
import { API_BASE_URL } from "../constants/api";
import { browserSessionCurrentUser } from '@chemisttasker/shared-core';
import { clearPharmacyPageCache } from "../utils/pharmacyPageCache";
import { resolveDashboardPath } from "../utils/dashboardPath";
import { setTokens, clearTokens, refreshCookieSession, restoreTokensFromStorage, getAccessToken, getRefreshToken, AUTH_TOKENS_CLEARED_EVENT, AUTH_TOKENS_UPDATED_EVENT } from "../utils/tokenService";

export interface OrgMembership {
  organization_id: number;
  organization_name?: string;
  role: string;
  role_label?: string;
  admin_level?: string;
  admin_level_label?: string;
  job_title?: string;
  region?: string | null;
  pharmacies?: { id: number; name: string }[];
  organization_pharmacies?: { id: number; name: string }[];
  capabilities?: string[];
}

export interface PharmacyMembership {
  pharmacy_id: number;
  pharmacy_name?: string | null;
  role: string;
}

export interface AdminAssignment {
  id?: number;
  pharmacy_id: number;
  pharmacy_name?: string | null;
  admin_level: AdminLevel;
  capabilities: AdminCapability[];
  staff_role?: string | null;
  job_title?: string | null;
}

export type User = {
  id?: number;
  username: string;
  email?: string;
  role: string;
  first_name?: string | null;
  firstName?: string | null;
  last_name?: string | null;
  lastName?: string | null;
  mobile_number?: string | null;
  profile_photo?: string | null;
  profile_photo_url?: string | null;
  profilePhoto?: string | null;
  profilePhotoUrl?: string | null;
  is_pharmacy_admin?: boolean;
  memberships?: Array<OrgMembership | PharmacyMembership>;
  admin_assignments?: AdminAssignment[];
  is_mobile_verified?: boolean;
  mobile_check_skipped?: boolean;
  newcomer_type?: string | null;
  billing_active?: boolean;
  in_free_trial?: boolean;
};

type AuthContextType = {
  access: string | null;
  token: string | null;
  refresh: string | null;
  user: User | null;
  login: (access: string, refresh: string, user: User, rememberMe?: boolean) => void;
  logout: () => Promise<boolean>;
  isLoading: boolean;
  setUser: Dispatch<SetStateAction<User | null>>;
  unreadCount: number;
  refreshUnreadCount: () => void;
  adminAssignments: AdminAssignment[];
  hasCapability: (capability: AdminCapability, pharmacyId?: number) => boolean;
  isAdminUser: boolean;
  activePersona: PersonaMode;
  activeAdminAssignmentId: number | null;
  activeAdminAssignment: AdminAssignment | null;
  activeAdminPharmacyId: number | null;
  selectRolePersona: (role: "PHARMACIST" | "OTHER_STAFF") => void;
  selectAdminPersona: (assignmentId: number) => void;
  setActivePersona: (persona: PersonaMode) => void;
};

export const AuthContext = createContext<AuthContextType>({
  access: null,
  token: null,
  refresh: null,
  user: null,
  login: () => { },
  logout: async () => false,
  isLoading: true,
  setUser: () => { },
  unreadCount: 0,
  refreshUnreadCount: () => { },
  adminAssignments: [],
  hasCapability: () => false,
  isAdminUser: false,
  activePersona: "staff",
  activeAdminAssignmentId: null,
  activeAdminAssignment: null,
  activeAdminPharmacyId: null,
  selectRolePersona: () => { },
  selectAdminPersona: () => { },
  setActivePersona: () => { },
});

type AuthProviderProps = {
  children: ReactNode;
};

const PERSONA_KEY_PREFIX = "ct-active-persona";

function personaStorageKey(userId?: number) {
  return userId ? `${PERSONA_KEY_PREFIX}:${userId}` : PERSONA_KEY_PREFIX;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [access, setAccess] = useState<string | null>(null);
  const [refresh, setRefresh] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [identityPending, setIdentityPending] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [activePersona, setActivePersonaState] = useState<PersonaMode>("staff");
  const [activeAdminAssignmentId, setActiveAdminAssignmentId] = useState<number | null>(null);

  const clearLocalAuthState = useCallback(() => {
    clearPharmacyPageCache();
    setAccess(null);
    setRefresh(null);
    setUser(null);
    setActivePersonaState("staff");
    setActiveAdminAssignmentId(null);
  }, []);

  const fetchCurrentUser = useCallback(async (cookieOnly = false): Promise<User | null> => {
    const token = cookieOnly ? null : getAccessToken();
    if (!cookieOnly && !token) return null;
    return await browserSessionCurrentUser({ baseUrl: API_BASE_URL }, token) as User | null;
  }, []);

  const fetchSessionUser = useCallback(async (): Promise<User | null> => {
    const generation = getSessionGeneration();
    const cookieUser = await fetchCurrentUser(true);
    if (generation !== getSessionGeneration()) return null;
    const existingBearer = getAccessToken();

    if (cookieUser) {
      // Browser-only reconciliation: Authorization headers take precedence over
      // cookies, so discard a Bearer only when both identities are known and differ.
      if (existingBearer) {
        const bearerUser = await fetchCurrentUser();
        if (generation !== getSessionGeneration()) return null;
        if (bearerBelongsToDifferentUser(bearerUser?.id, cookieUser.id)) {
          clearTokens();
        }
      }
      return cookieUser;
    }

    // No cookie identity was established. Fall back to the existing browser
    // token lifecycle: current Bearer/cookie request, then the established refresh.
    let currentUser = await fetchCurrentUser();
    if (generation !== getSessionGeneration()) return null;
    if (!currentUser) {
      const refreshed = await refreshCookieSession(true);
      if (refreshed) currentUser = await fetchCurrentUser();
    }
    return currentUser;
  }, [fetchCurrentUser]);

  const adminAssignments = useMemo<AdminAssignment[]>(() => {
    return normalizeAdminAssignments(user);
  }, [user]);

  const adminPersonaAssignments = useMemo<AdminAssignment[]>(() => {
    return getAdminPersonaAssignments(user) as AdminAssignment[];
  }, [user]);

  const activeAdminAssignment = useMemo<AdminAssignment | null>(() => {
    if (activeAdminAssignmentId == null) {
      return null;
    }
    return (
      adminPersonaAssignments.find((assignment) => assignment.id === activeAdminAssignmentId) ?? null
    );
  }, [adminPersonaAssignments, activeAdminAssignmentId]);

  const activeAdminPharmacyId = activeAdminAssignment?.pharmacy_id ?? null;

  // OWNER-level rows are authority records, not a separate dashboard persona.
  const isAdminUser = adminPersonaAssignments.length > 0;

  useEffect(() => {
    const bootstrap = async () => {
      const generation = getSessionGeneration();
      try {
        await restoreTokensFromStorage();
        const parsedUser = await fetchSessionUser();

        if (generation !== getSessionGeneration()) return;
        if (!parsedUser) {
          expireBrowserSession();
          clearTokens();
          clearLocalAuthState();
          setIsLoading(false);
          return;
        }

        claimUserBrowserStorage(parsedUser.id);
        setAccess(getAccessToken());
        setRefresh(getRefreshToken());
        setUser(parsedUser);
      } catch {
        if (generation === getSessionGeneration()) setSessionError('Unable to connect to your account. Please retry.');
      } finally {
        setIsLoading(false);
      }
    };

    void bootstrap();
  }, [clearLocalAuthState, fetchSessionUser]);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let again = false;
    let identityUnknown = false;
    let reloading = false;
    const synchronizeSession = async () => {
      // A check already in flight may have read the cookie before another tab's login: run once more after it.
      if (inFlight) { again = true; return; }
      inFlight = true;
      const generation = getSessionGeneration();
      // A background re-check on focus/visibility must not toggle isLoading: ProtectedRoute would replace the
      // dashboard with a spinner and unmount every page, losing open chats, forms and dialogs.
      try {
        // The cookie is shared by the Next site, Vite dashboard and playground.
        // A cached Bearer token can still belong to the previously opened user.
        const current = await fetchSessionUser();
        if (!active || generation !== getSessionGeneration()) return;
        if (!current) {
          expireBrowserSession();
          clearTokens();
          clearLocalAuthState();
        } else {
          claimUserBrowserStorage(current.id);
          // Keeping the mounted page is safe only while the authenticated identity is unchanged.
          // A different account can be established in another tab / the shared Next site while this
          // dashboard is still open. Replace the whole document at the new account's
          // own home so no old form/chat state or old persona URL survives the switch.
          if (user?.id != null && current.id != null && user.id !== current.id) {
            reloading = true;
            setIdentityPending(true);
            window.location.replace(resolveDashboardPath(current.role));
            return;
          }
          setAccess(getAccessToken());
          setRefresh(getRefreshToken());
          // Keep the same object when nothing changed, so effects keyed on `user` do not refetch on every focus.
          setUser((previous) => (previous && JSON.stringify(previous) === JSON.stringify(current) ? previous : current));
          setSessionError('');
        }
      } catch {
        // A failed background re-check keeps the current session on screen; the next focus or request retries.
        // After another tab's login the identity is unknown, so show the reconnect prompt instead.
        if (identityUnknown) setSessionError('Unable to connect to your account. Please retry.');
      } finally {
        inFlight = false;
        if (again && active) { again = false; void synchronizeSession(); }
        else if (!reloading) { identityUnknown = false; setIdentityPending(false); }
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void synchronizeSession(); };
    // Another tab signed in, maybe as someone else: hide this tab's private screens until the cookie's identity is checked.
    const stopWatching = watchSession((action, remote) => {
      if (!remote || action !== 'login') return;
      identityUnknown = true;
      setIdentityPending(true);
      void synchronizeSession();
    });
    window.addEventListener('focus', synchronizeSession);
    document.addEventListener('visibilitychange', onVisible);
    return () => { active = false; stopWatching(); window.removeEventListener('focus', synchronizeSession); document.removeEventListener('visibilitychange', onVisible); };
  }, [clearLocalAuthState, fetchSessionUser, user?.id]);
  useEffect(() => {
    if (!user) {
      setActivePersonaState("staff");
      setActiveAdminAssignmentId(null);
      return;
    }

    const storageKey = user.id !== undefined ? personaStorageKey(user.id) : null;
    const storedSelection = storageKey ? localStorage.getItem(storageKey) : null;

    const applyAdmin = (assignmentId: number | null) => {
      if (assignmentId == null) {
        return;
      }
      setActiveAdminAssignmentId((prev) => (prev === assignmentId ? prev : assignmentId));
      setActivePersonaState((prev) => (prev === "admin" ? prev : "admin"));
      if (storageKey) {
        localStorage.setItem(storageKey, `ADMIN:${assignmentId}`);
      }
    };

    const applyRole = (role: "PHARMACIST" | "OTHER_STAFF" | null) => {
      setActiveAdminAssignmentId((prev) => (prev === null ? prev : null));
      setActivePersonaState((prev) => (prev === "staff" ? prev : "staff"));
      if (!storageKey) {
        return;
      }
      if (role) {
        localStorage.setItem(storageKey, `ROLE:${role}`);
      } else {
        localStorage.removeItem(storageKey);
      }
    };

    const selection = resolvePersonaSelection(user, storedSelection);
    if (selection.mode === "admin" && selection.assignmentId != null) {
      applyAdmin(selection.assignmentId);
      return;
    }

    if (user.role === "PHARMACIST" || user.role === "OTHER_STAFF") {
      applyRole(user.role);
    } else {
      applyRole(null);
    }
  }, [user, adminPersonaAssignments]);

  const refreshUnreadCount = useCallback(() => {
    if (!user) {
      setUnreadCount(0);
      return;
    }
    getRooms()
      .then((res: any) => {
        const rooms: any[] = Array.isArray(res?.results) ? res.results : res;
        const totalUnread = rooms.reduce((sum, room) => sum + (room.unread_count || 0), 0);
        setUnreadCount(totalUnread);
      })
      .catch(() => setUnreadCount(0));
  }, [user]);

  useEffect(() => {
    refreshUnreadCount();
  }, [user, refreshUnreadCount]);

  const hasCapability = useCallback(
    (capability: AdminCapability, pharmacyId?: number) => {
      const sharedCapability = normalizeAdminCapability(capability);
      return sharedCapability != null && hasAdminCapability(user, sharedCapability, {
        pharmacyId,
        activeAdminAssignmentId,
      });
    },
    [activeAdminAssignmentId, user]
  );

  const selectRolePersona = useCallback(
    (role: "PHARMACIST" | "OTHER_STAFF") => {
      if (!user || user.role !== role) {
        return;
      }
      setActiveAdminAssignmentId(null);
      setActivePersonaState("staff");
      if (user.id) {
        localStorage.setItem(personaStorageKey(user.id), `ROLE:${role}`);
      }
    },
    [user]
  );

  const selectAdminPersona = useCallback(
    (assignmentId: number) => {
      const exists = adminPersonaAssignments.some((assignment) => assignment.id === assignmentId);
      if (!exists) {
        return;
      }
      setActivePersonaState("admin");
      setActiveAdminAssignmentId(assignmentId);
      if (user?.id) {
        localStorage.setItem(personaStorageKey(user.id), `ADMIN:${assignmentId}`);
      }
    },
    [adminPersonaAssignments, user?.id]
  );

  const setActivePersona = useCallback(
    (next: PersonaMode) => {
      if (next === "admin") {
        const fallbackId =
          activeAdminAssignmentId ??
          adminPersonaAssignments.find((assignment) => assignment.id != null)?.id ??
          null;
        if (fallbackId != null) {
          selectAdminPersona(fallbackId);
        }
      } else {
        if (user?.role === "PHARMACIST" || user?.role === "OTHER_STAFF") {
          selectRolePersona(user.role);
        } else {
          setActivePersonaState("staff");
          setActiveAdminAssignmentId(null);
          if (user?.id) {
            localStorage.removeItem(personaStorageKey(user.id));
          }
        }
      }
    },
    [
      activeAdminAssignmentId,
      adminPersonaAssignments,
      selectAdminPersona,
      selectRolePersona,
      user,
    ]
  );

  const login = (newAccess: string, newRefresh: string, userInfo: User, rememberMe?: boolean) => {
    claimUserBrowserStorage(userInfo.id);
    setTokens(newAccess, newRefresh, rememberMe);
    setAccess(newAccess);
    setRefresh(newRefresh);
    setActivePersonaState("staff");
    setActiveAdminAssignmentId(null);
    setUser(userInfo);
    // Broadcast Vite login and token-returning OTP sign-ins to already-open tabs.
    announceSession('login');
  };

  const logout = useCallback(async () => {
    setSessionError('');
    await logoutSession(API_BASE_URL);
    return true;
  }, []);

  useEffect(()=>{const sync=()=>{setAccess(getAccessToken());setRefresh(getRefreshToken());};window.addEventListener(AUTH_TOKENS_UPDATED_EVENT,sync);return()=>window.removeEventListener(AUTH_TOKENS_UPDATED_EVENT,sync);},[]);

  useEffect(() => {
    const handleTokensCleared = () => {
      const previousUserId = user?.id;
      clearLocalAuthState();
      if (previousUserId) {
        localStorage.removeItem(personaStorageKey(previousUserId));
      }
    };
    window.addEventListener(AUTH_TOKENS_CLEARED_EVENT, handleTokensCleared);
    return () => {
      window.removeEventListener(AUTH_TOKENS_CLEARED_EVENT, handleTokensCleared);
    };
  }, [clearLocalAuthState, user?.id]);

  return (
    <AuthContext.Provider
      value={{
        access,
        token: access,
        refresh,
        user,
        login,
        logout,
        isLoading,
        setUser,
        unreadCount,
        refreshUnreadCount,
        adminAssignments,
        hasCapability,
        isAdminUser,
        activePersona,
        activeAdminAssignmentId,
        activeAdminAssignment,
        activeAdminPharmacyId,
        selectRolePersona,
        selectAdminPersona,
        setActivePersona,
      }}
    >
      {sessionError?<Box sx={{ p: { xs: 2, sm: 3 }, maxWidth: 640, mx: 'auto' }}><DashboardContentState kind="error" title={sessionError} actionLabel="Reconnect" onAction={()=>window.location.reload()} /></Box>:<>{identityPending && <RouteLoadingState label="Checking your session…" />}<div style={{display:identityPending?'none':'contents'}}><AhpraProvider key={`${user?.id}:${user?.role}`} user={user}>{children}</AhpraProvider></div></>}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
