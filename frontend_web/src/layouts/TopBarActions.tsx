import DestinationSpot, { destinationSpotName } from "../components/ui/DestinationSpot";
import { BRAND_COLORS } from "../constants/brandTheme";
import * as React from "react";
import Stack from "@mui/material/Stack";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Badge from "@mui/material/Badge";
import Avatar from "@mui/material/Avatar";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import Popover from "@mui/material/Popover";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Divider from "@mui/material/Divider";
import CircularProgress from "@mui/material/CircularProgress";
import Autocomplete, { createFilterOptions } from "@mui/material/Autocomplete";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
import Box from "@mui/material/Box";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { alpha, useTheme, type SxProps, type Theme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import { fetchWsTicket } from "../utils/tokenService";
import NotificationsNoneOutlinedIcon from "@mui/icons-material/NotificationsNoneOutlined";
import ChatBubbleOutlineOutlinedIcon from "@mui/icons-material/ChatBubbleOutlineOutlined";
import SearchIcon from "@mui/icons-material/Search";
import CloseIcon from "@mui/icons-material/Close";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import LogoutIcon from "@mui/icons-material/Logout";
import { useLocation, useNavigate } from "react-router-dom";
import { useColorMode } from "../theme/sleekTheme";
import { useAuth } from "../contexts/AuthContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import { useDashboardNavigation } from "../contexts/DashboardNavigationContext";
import { addDashboardScopeParams, normalizeDashboardSegment } from "./dashboardRouteScope";
import { fetchNotifications, markNotificationsRead, NotificationItem } from "../api/notifications";
import { fetchRooms, getOnboarding, getAlertById, hasOrganizationAccess } from "@chemisttasker/shared-core";
import { useLegalAgreementPrompt } from '../components/LegalAgreementsPanel';
import { getSessionGeneration } from '../../landing_next/shared/browser-session';
import { marketplaceAlertPath } from '../features/notifications/marketplaceNotification';
import { invoiceAlertDestination } from '../features/notifications/invoiceAlertDestination';
import { API_BASE_URL } from "../constants/api";
import { dashboardGreetingName } from "../utils/displayName";
import { adminAssignmentLabel, otherStaffRoleLabel, userRoleLabel } from "../utils/roleLabels";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import {
  type SearchOption,
  type PersonaMenuOption,
  type MessageSummary,
  ADMIN_STAFF_ROLE_LABELS,
  PROFILE_ROUTES,
  onboardingRoleForUserRole,
  profilePhotoFromSource,
  isMessageNotification,
  normalizeNotification,
} from "./TopBarActions.model";

dayjs.extend(utc);

export default function TopBarActions({
  hideSearch = false,
  hideThemeToggle = false,
  iconSx,
}: {
  hideSearch?: boolean;
  hideThemeToggle?: boolean;
  iconSx?: SxProps<Theme>;
} = {}) {
  const theme = useTheme();
  const { mode, toggleColorMode } = useColorMode();
  const {
    user,
    refreshUnreadCount,
    adminAssignments,
    activePersona,
    activeAdminAssignment,
    selectRolePersona,
    selectAdminPersona,
    setActivePersona,
    isAdminUser,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const dashboardNavigation = useDashboardNavigation();
  const { selectedPharmacyId } = useWorkspace();
  const notificationSession = getSessionGeneration();
  const alertScope = React.useRef({ user, selectedPharmacyId, activePersona, activeAdminAssignment, pathname: location.pathname });
  alertScope.current = { user, selectedPharmacyId, activePersona, activeAdminAssignment, pathname: location.pathname };
  const alertMounted = React.useRef(true);
  const pendingMarketplace = React.useRef(new Set<string>());
  const [notificationActionError, setNotificationActionError] = React.useState('');
  React.useEffect(() => { alertMounted.current = true; return () => { alertMounted.current = false; }; }, []);
  React.useEffect(() => { setNotificationActionError(''); }, [user, selectedPharmacyId, activePersona, activeAdminAssignment]);
  // Below xl the header (beside the full-height sidebar) cannot fit a readable field, so search opens in a dialog.
  const compactSearch = useMediaQuery(theme.breakpoints.down("xl"));
  const [query, setQuery] = React.useState("");
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const accountKey = String(user?.id ?? "signed-out");
  const accountScope = React.useRef(accountKey);
  const listGeneration = React.useRef(0);
  const receiptGeneration = React.useRef(0);
  // Invalidate prior auth requests on render, before account-change effects.
  if (accountScope.current !== accountKey) {
    accountScope.current = accountKey;
    listGeneration.current += 1;
    receiptGeneration.current += 1;
  }
  const [notificationOwner, setNotificationOwner] = React.useState(accountKey);
  const [storedNotifications, setNotifications] = React.useState<NotificationItem[]>([]);
  const [notificationsLoading, setNotificationsLoading] = React.useState(false);
  const [notificationAnchor, setNotificationAnchor] = React.useState<HTMLElement | null>(null);
  const [storedUnreadNotifications, setUnreadNotifications] = React.useState(0);
  // An account switch must not briefly render private rows from another user.
  const notifications = notificationOwner === accountKey ? storedNotifications : [];
  const unreadNotifications = notificationOwner === accountKey ? storedUnreadNotifications : 0;
  const [messageAnchor, setMessageAnchor] = React.useState<HTMLElement | null>(null);
  const [messageSummaries, setMessageSummaries] = React.useState<Record<number, MessageSummary>>({});
  const [unreadMessages, setUnreadMessages] = React.useState(0);
  const [profileAnchor, setProfileAnchor] = React.useState<HTMLElement | null>(null);
  const legalReview = useLegalAgreementPrompt(user?.id, Boolean(profileAnchor) && location.pathname !== '/dashboard/legal-agreements');
  const [onboardingProfile, setOnboardingProfile] = React.useState<any>(null);
  const wsRef = React.useRef<WebSocket | null>(null);
  const otherStaffRoleType =
    onboardingProfile?.role_type ??
    onboardingProfile?.roleType ??
    (user as any)?.other_staff_profile?.role_type ??
    (user as any)?.otherStaffProfile?.roleType ??
    null;
  const currentRoleLabel = userRoleLabel(user?.role, otherStaffRoleType);

  const filterOptions = React.useMemo(
    () =>
      createFilterOptions<SearchOption>({
        ignoreAccents: true,
        matchFrom: "any",
        stringify: (option) =>
          [option.label, option.description, ...(option.keywords || [])].filter(Boolean).join(" "),
      }),
    []
  );

  const personaOptions = React.useMemo<PersonaMenuOption[]>(() => {
    const options: PersonaMenuOption[] = [];
    if (user?.role === "PHARMACIST" || user?.role === "OTHER_STAFF" || user?.role === "OWNER" || user?.role === "EXPLORER") {
      options.push({
        key: `ROLE:${user.role}`,
        kind: "ROLE",
        role: user.role,
        label: user.role === "OTHER_STAFF" ? otherStaffRoleLabel(otherStaffRoleType) :
          user.role === "PHARMACIST" ? "Pharmacist" : user.role === "OWNER" ? "Owner" : "New to pharmacy",
        helper: "Original dashboard",
      });
    }

    if (hasOrganizationAccess(user)) {
      options.push({ key: 'ORG', kind: 'ORG', label: 'Organization', helper: 'Organization dashboard' });
    }

    adminAssignments.forEach((assignment) => {
      if (!assignment || assignment.id == null) {
        return;
      }
      // Skip pure owner-only records; the switcher is only for explicit admin personas.
      if (assignment.admin_level === "OWNER") {
        return;
      }
      const rawName = typeof assignment.pharmacy_name === "string" ? assignment.pharmacy_name.trim() : "";
      const pharmacyName = rawName || `Pharmacy #${assignment.pharmacy_id}`;
      const jobTitle = assignment.job_title?.trim();
      const levelLabel = adminAssignmentLabel(assignment.admin_level);
      const helperParts: string[] = [pharmacyName];
      if (jobTitle) {
        helperParts.push(jobTitle);
      } else {
        const staffRole = assignment.staff_role?.trim().toUpperCase();
        if (staffRole) {
          helperParts.push(ADMIN_STAFF_ROLE_LABELS[staffRole] ?? staffRole.replace(/_/g, " "));
        }
      }
      const helperText = helperParts.filter(Boolean).join(" - ") || undefined;

      options.push({
        key: `ADMIN:${assignment.id}`,
        kind: "ADMIN",
        assignmentId: assignment.id,
        label: levelLabel,
        helper: helperText,
      });
    });

    return options;
  }, [adminAssignments, otherStaffRoleType, user?.role]);

  const activePersonaKey = React.useMemo(() => {
    if (location.pathname.startsWith('/dashboard/organization/')) return 'ORG';
    if (activePersona === "admin") {
      const activeId =
        activeAdminAssignment?.id ??
        adminAssignments.find((assignment) => assignment.id != null)?.id ??
        null;
      return activeId != null ? `ADMIN:${activeId}` : null;
    }
    if (
      activePersona === "staff" &&
      (user?.role === "PHARMACIST" || user?.role === "OTHER_STAFF" || user?.role === "OWNER" || user?.role === "EXPLORER")
    ) {
      return `ROLE:${user.role}`;
    }
    return null;
  }, [activePersona, activeAdminAssignment?.id, adminAssignments, user?.role, location.pathname]);

  const showPersonaSwitcher =
    personaOptions.length > 0 && (isAdminUser || personaOptions.length > 1);

  const profileRoleKey = React.useMemo(() => String(user?.role || "DEFAULT").toUpperCase(), [user?.role]);
  const baseDashboardRoute =
    profileRoleKey === "OWNER"
      ? "/dashboard/owner/overview"
      : profileRoleKey === "PHARMACIST"
        ? "/dashboard/pharmacist/overview"
        : profileRoleKey === "OTHER_STAFF"
          ? "/dashboard/otherstaff/overview"
          : profileRoleKey === "EXPLORER"
            ? "/dashboard/explorer/overview"
            : "/dashboard";
  const isOrganizationWorkspace = location.pathname.startsWith("/dashboard/organization/");
  const activeAdminBase =
    activePersona === "admin" && activeAdminAssignment?.pharmacy_id
      ? `/dashboard/admin/${activeAdminAssignment.pharmacy_id}`
      : null;
  const dashboardRoute = isOrganizationWorkspace
    ? "/dashboard/organization/overview"
    : activeAdminBase
      ? `${activeAdminBase}/overview`
      : baseDashboardRoute;
  const profileRoute = PROFILE_ROUTES[profileRoleKey] ?? baseDashboardRoute;
  const displayFirstName = dashboardGreetingName(user);
  const avatarSrc = profilePhotoFromSource(onboardingProfile) || profilePhotoFromSource(user);
  const avatarInitials =
    displayFirstName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "CT";

  const loadNotifications = React.useCallback(async (options?: { showLoading?: boolean }) => {
    if (!user?.id || accountScope.current !== accountKey) return;
    const generation = ++listGeneration.current;
    const isCurrent = () => generation === listGeneration.current && accountScope.current === accountKey;
    if (options?.showLoading !== false) setNotificationsLoading(true);
    try {
      const response = await fetchNotifications();
      if (!isCurrent()) return;
      const rawList: NotificationItem[] = Array.isArray(response?.results) ? response.results : [];
      const list = rawList.filter((item) => !isMessageNotification(item));
      setNotifications(list);
      setNotificationOwner(accountKey);
      setUnreadNotifications(response.unread ?? list.filter((item) => !item.readAt).length);
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Failed to load notifications", error);
      setNotifications([]);
      setUnreadNotifications(0);
      setNotificationOwner(accountKey);
    } finally {
      if (isCurrent()) setNotificationsLoading(false);
    }
  }, [accountKey, user?.id]);

  React.useEffect(() => {
    const role = onboardingRoleForUserRole(user?.role);
    if (!user || !role) {
      setOnboardingProfile(null);
      return;
    }

    let cancelled = false;
    getOnboarding(role)
      .then((profile: any) => {
        if (!cancelled) {
          setOnboardingProfile(profile?.data ?? profile ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOnboardingProfile(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.role]);

  React.useEffect(() => {
    const handleProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail || typeof detail !== "object") {
        return;
      }
      setOnboardingProfile((prev: any) => ({ ...(prev ?? {}), ...detail }));
    };
    window.addEventListener("ct-profile-updated", handleProfileUpdated);
    return () => {
      window.removeEventListener("ct-profile-updated", handleProfileUpdated);
    };
  }, []);

  const handleCloseProfileMenu = React.useCallback(() => {
    setProfileAnchor(null);
  }, []);

  const handlePersonaSelect = React.useCallback(
    (option: PersonaMenuOption) => {
      if (option.key === activePersonaKey) {
        setProfileAnchor(null);
        return;
      }
      if (option.kind === "ROLE") {
        if (option.role === 'PHARMACIST' || option.role === 'OTHER_STAFF') selectRolePersona(option.role);
        else setActivePersona('staff');
        const targetPath = option.role === 'PHARMACIST'
          ? '/dashboard/pharmacist/overview'
          : option.role === 'OTHER_STAFF'
            ? '/dashboard/otherstaff/overview'
            : option.role === 'OWNER' ? '/dashboard/owner/overview' : '/dashboard/explorer/overview';
        navigate(targetPath);
      } else if (option.kind === 'ORG') {
        setActivePersona('staff');
        navigate('/dashboard/organization/overview');
      } else {
        selectAdminPersona(option.assignmentId);
        const assignment = adminAssignments.find((item) => item.id === option.assignmentId);
        if (assignment?.pharmacy_id != null) {
          navigate(`/dashboard/admin/${assignment.pharmacy_id}/overview`, { replace: true });
        }
      }
      setProfileAnchor(null);
    },
    [activePersonaKey, adminAssignments, navigate, selectAdminPersona, selectRolePersona, setActivePersona]
  );

  const handleLogout = React.useCallback(() => {
    handleCloseProfileMenu();
    // Enter the existing unguarded logout page before clearing the auth state.
    // A protected dashboard would otherwise redirect and interrupt revocation.
    const logoutRoute = dashboardRoute === "/dashboard"
      ? (hasOrganizationAccess(user) ? "/dashboard/organization/logout" : "/dashboard/explorer/logout")
      : dashboardRoute.replace(/\/overview$/, "/logout");
    navigate(logoutRoute, { replace: true });
  }, [dashboardRoute, handleCloseProfileMenu, navigate, user]);

  const options = React.useMemo<SearchOption[]>(() => {
    const collected: SearchOption[] = [];

    const visit = (items: any[], parentPath = "") => {
      items.forEach((item) => {
        if (!item || item.kind === "header" || item.kind === "divider" || !item.segment || !item.title) {
          return;
        }
        const path = normalizeDashboardSegment(parentPath, item);
        collected.push({
          label: String(item.title),
          path: addDashboardScopeParams(path, selectedPharmacyId),
          keywords: [String(item.title), "dashboard"],
        });
        if (Array.isArray(item.children)) {
          visit(item.children, path);
        }
      });
    };

    visit(dashboardNavigation as any[]);

    return Array.from(
      new Map(collected.map((option) => [option.path, option])).values()
    );
  }, [dashboardNavigation, selectedPharmacyId]);

  const searchFieldSx = React.useMemo(
    () => ({
      width: { xs: "100%", xl: 260 },
      flexShrink: 0,
      "& .MuiOutlinedInput-root": {
        borderRadius: "12px",
        backgroundColor: alpha(theme.palette.common.white, 0.04),
        transition: theme.transitions.create(["background-color", "box-shadow", "border-color"]),
        "&:hover": {
          backgroundColor: alpha(theme.palette.common.white, 0.08),
        },
        "&.Mui-focused": {
          backgroundColor: alpha(theme.palette.common.white, 0.1),
          boxShadow: theme.shadows[2],
        },
        "& fieldset": {
          borderColor: alpha(theme.palette.divider, 0.6),
        },
        "&:hover fieldset": {
          borderColor: alpha(theme.palette.primary.main, 0.4),
        },
        "&.Mui-focused fieldset": {
          borderColor: theme.palette.primary.main,
        },
      },
    }),
    [theme]
  );

  const closeMobile = React.useCallback(() => {
    setMobileOpen(false);
    setQuery("");
  }, []);

  const handleNavigate = React.useCallback(
    (option: SearchOption | null) => {
      if (!option) return;
      navigate(option.path);
      setQuery("");
      if (compactSearch) {
        closeMobile();
      }
    },
    [navigate, compactSearch, closeMobile]
  );

  const handleEnterSubmit = React.useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key !== "Enter" || !query.trim()) return;
      const matches = filterOptions(options, {
        inputValue: query,
        getOptionLabel: (option) => option.label,
      });
      const firstMatch = matches[0];
      if (firstMatch) {
        event.preventDefault();
        handleNavigate(firstMatch);
      }
    },
    [filterOptions, options, query, handleNavigate]
  );

  const chatRoute = React.useMemo(() => {
    if (isOrganizationWorkspace) return "/dashboard/organization/chat";
    if (activeAdminBase) return `${activeAdminBase}/chat`;
    if (profileRoleKey === "PHARMACIST") return "/dashboard/pharmacist/chat";
    if (profileRoleKey === "OTHER_STAFF") return "/dashboard/otherstaff/chat";
    if (profileRoleKey === "EXPLORER") return "/dashboard/explorer/chat";
    return "/dashboard/owner/chat";
  }, [activeAdminBase, isOrganizationWorkspace, profileRoleKey]);

  const unreadMessageEntries = React.useMemo(
    () => Object.values(messageSummaries).filter((entry) => entry.unread > 0),
    [messageSummaries]
  );

  const anyUnreadNotifications = React.useMemo(
    () => notifications.some((item) => !item.readAt),
    [notifications]
  );

  React.useEffect(() => {
    const total = Object.values(messageSummaries).reduce(
      (sum, item) => sum + (item.unread || 0),
      0
    );
    setUnreadMessages(total);
  }, [messageSummaries]);

  React.useEffect(() => {
    // Reset the previous account's rows and pending loading indicator together.
    listGeneration.current += 1;
    receiptGeneration.current += 1;
    setNotificationOwner(accountKey);
    setNotifications([]);
    setUnreadNotifications(0);
    setNotificationsLoading(false);
    setNotificationAnchor(null);
    if (user?.id != null) void loadNotifications();
    return () => {
      listGeneration.current += 1;
      receiptGeneration.current += 1;
    };
  }, [accountKey, user?.id, loadNotifications]);

  React.useEffect(() => {
    if (!user) {
      setMessageSummaries({});
      return;
    }
    let cancelled = false;

    fetchRooms()
      .then((rawRooms) => {
        if (cancelled) return;
        const next: Record<number, MessageSummary> = {};
        rawRooms.forEach((room: any) => {
          if (!room || typeof room.id !== "number") {
            return;
          }
          const unread = room.unread_count || 0;
          if (!unread) {
            return;
          }
          const lastMessage = (
            room.last_message ||
            room.latest_message ||
            room.most_recent_message ||
            room.recent_message ||
            {}
          ) as Record<string, any>;
          const senderName =
            lastMessage?.sender_name ||
            lastMessage?.sender?.name ||
            lastMessage?.sender?.user?.full_name ||
            lastMessage?.sender?.user?.email ||
            lastMessage?.sender?.user_details?.full_name ||
            lastMessage?.sender?.user_details?.email ||
            "";
          const body =
            (lastMessage?.body || lastMessage?.text || lastMessage?.preview || "").toString();
          next[room.id] = {
            conversation_id: room.id,
            conversation_title:
              room.title || room.name || room.display_name || room.conversation_title || "",
            sender_name: senderName,
            body_preview: body,
            unread,
          };
        });
        setMessageSummaries(next);
        refreshUnreadCount();
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("WebSocket error:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [user, refreshUnreadCount]);

  React.useEffect(() => {
    if (!user) return;
    const intervalId = window.setInterval(() => {
      loadNotifications({ showLoading: false }).then(() => null);
    }, 45000);
    return () => window.clearInterval(intervalId);
  }, [user, loadNotifications]);

  React.useEffect(() => {
    if (!user) return;

    let isCancelled = false;

    const connectWs = async () => {
      const ticket = await fetchWsTicket();
      if (isCancelled || !ticket) return;

      let wsUrl = "";
      try {
        const apiBase = (API_BASE_URL as string | undefined) ?? window.location.origin;
        const resolved = new URL(apiBase, window.location.origin);
        const wsProtocol = resolved.protocol === "https:" ? "wss:" : "ws:";
        const url = new URL(`${wsProtocol}//${resolved.host}/ws/notifications/`);
        url.searchParams.set("ticket", ticket);
        wsUrl = url.toString();
      } catch {
        const { protocol, host } = window.location;
        const wsProtocol = protocol === "https:" ? "wss:" : "ws:";
        const url = new URL(`${wsProtocol}//${host}/ws/notifications/`);
        url.searchParams.set("ticket", ticket);
        wsUrl = url.toString();
      }

      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onmessage = (event) => {
        if (isCancelled || accountScope.current !== accountKey) return;
        try {
          const payload = JSON.parse(event.data);
          switch (payload.type) {
            case "notification.counter":
              window.dispatchEvent(new Event("chemisttasker-alert-changed"));
              // Backend counter includes message notifications.
              // Web bell excludes chat notifications, so refresh the filtered list/count.
              loadNotifications({ showLoading: false }).then(() => null);
              break;
            case "notification.created":
              if (payload.notification) {
                const incoming = normalizeNotification(payload.notification);
                if (isMessageNotification(incoming)) {
                  break;
                }
                try {
                  window.dispatchEvent(
                    new CustomEvent("shift-slot-activity", {
                      detail: incoming,
                    })
                  );
                  window.dispatchEvent(
                    new CustomEvent("chemisttasker-notification-created", {
                      detail: incoming,
                    })
                  );
                } catch {
                  // ignore custom event failures
                }
                setNotifications((prev) => {
                  const next = [
                    incoming,
                    ...prev.filter((item) => item.id !== incoming.id),
                  ].slice(0, 25);
                  setUnreadNotifications(next.filter((item) => !item.readAt).length);
                  return next;
                });
              }
              break;
            case "notification.updated":
              if (payload.notification) {
                const incoming = normalizeNotification(payload.notification);
                if (isMessageNotification(incoming)) {
                  setNotifications((prev) => {
                    const next = prev.filter((item) => item.id !== incoming.id);
                    setUnreadNotifications(next.filter((item) => !item.readAt).length);
                    return next;
                  });
                  break;
                }
                setNotifications((prev) => {
                  const next = prev.map((item) =>
                    item.id === incoming.id
                      ? incoming
                      : item
                  );
                  setUnreadNotifications(next.filter((item) => !item.readAt).length);
                  return next;
                });
              }
              break;
            case "message.badge":
              if (payload.conversation_id) {
                setMessageSummaries((prev) => {
                  const next = { ...prev };
                  const existing = next[payload.conversation_id] || {
                    conversation_id: payload.conversation_id,
                    conversation_title: "",
                    sender_name: "",
                    body_preview: "",
                    unread: 0,
                  };
                  next[payload.conversation_id] = {
                    ...existing,
                    conversation_title:
                      payload.conversation_title ?? existing.conversation_title,
                    sender_name: payload.sender_name ?? existing.sender_name,
                    body_preview: payload.body_preview ?? existing.body_preview,
                    unread: typeof payload.unread === "number" ? payload.unread : existing.unread,
                  };
                  return next;
                });
                refreshUnreadCount();
              }
              break;
            case "message.read":
              if (payload.conversation_id) {
                setMessageSummaries((prev) => {
                  const next = { ...prev };
                  if (next[payload.conversation_id]) {
                    next[payload.conversation_id] = {
                      ...next[payload.conversation_id],
                      unread: 0,
                    };
                  }
                  return next;
                });
                refreshUnreadCount();
              }
              break;
            default:
              break;
          }
        } catch (error) {
          console.error("Failed to process websocket message", error);
        }
      };

      socket.onerror = (error) => {
        // Avoid noisy logs when the ticket is stale/invalid.
        console.warn("Notifications websocket error", error);
      };

      socket.onclose = () => {
        if (wsRef.current === socket) {
          wsRef.current = null;
        }
      };
    };

    connectWs();

    return () => {
      isCancelled = true;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [user, refreshUnreadCount, loadNotifications]);

  const markAllNotifications = React.useCallback(async () => {
    const unreadIds = notifications.filter((item) => !item.readAt).map((item) => item.id);
    if (!user?.id || !unreadIds.length || accountScope.current !== accountKey) return;
    const generation = ++receiptGeneration.current;
    const isCurrent = () => generation === receiptGeneration.current && accountScope.current === accountKey;
    try {
      const res = await markNotificationsRead(unreadIds);
      if (!isCurrent()) return;
      listGeneration.current += 1;
      setNotificationsLoading(false);
      const nowIso = new Date().toISOString();
      setUnreadNotifications(res.unread ?? 0);
      setNotifications((prev) =>
        prev.map((item) => unreadIds.includes(item.id) && !item.readAt ? { ...item, readAt: nowIso } : item)
      );
    } catch (error) {
      if (isCurrent()) console.error("Failed to mark notifications read", error);
    }
  }, [accountKey, notifications, user?.id]);

  const handleOpenNotifications = (event: React.MouseEvent<HTMLElement>) => {
    setNotificationAnchor(event.currentTarget);
    if (anyUnreadNotifications) {
      void markAllNotifications();
    }
  };

  const handleCloseNotifications = React.useCallback(() => {
    setNotificationAnchor(null);
  }, []);

  const handleOpenMessages = (event: React.MouseEvent<HTMLElement>) => {
    setMessageAnchor(event.currentTarget);
  };

  const handleCloseMessages = React.useCallback(() => {
    setMessageAnchor(null);
  }, []);

  const handleNotificationNavigate = React.useCallback(
    (item: NotificationItem) => {
      const payload: any = item.payload ?? {};
      const marketplace = marketplaceAlertPath(item.actionUrl, payload);
      if (marketplace !== undefined) {
        const session = notificationSession;
        const current = () => alertMounted.current && session === getSessionGeneration()
          && alertScope.current.user === user && alertScope.current.selectedPharmacyId === selectedPharmacyId
          && alertScope.current.activePersona === activePersona && alertScope.current.activeAdminAssignment === activeAdminAssignment
          && alertScope.current.pathname === location.pathname;
        if (!marketplace || !user?.id || !current() || !Number.isSafeInteger(item.id) || item.id <= 0) return;
        const key = `${session}:${user.id}:${item.id}`;
        if (pendingMarketplace.current.has(key)) return;
        pendingMarketplace.current.add(key);
        setNotificationActionError('');
        void (async () => {
          try {
            const alert = await getAlertById(item.id);
            if (!current() || alert.id !== item.id) return;
            const destination = marketplaceAlertPath(alert.action_url, alert.payload);
            if (!destination) { setNotificationActionError('This alert no longer has an available destination. Open Alerts to refresh.'); return; }
            void markNotificationsRead([item.id]).catch(() => undefined);
            handleCloseNotifications();
            window.location.assign(destination);
          } catch { if (current()) setNotificationActionError('This alert is no longer available. Open Alerts to refresh.'); }
          finally { pendingMarketplace.current.delete(key); }
        })();
        return;
      }
      const shiftId = payload.shift_id ?? payload.shiftId ?? null;
      const slotId =
        payload.slot_id ??
        payload.slotId ??
        (Array.isArray(payload.slot_ids) ? payload.slot_ids[0] : null) ??
        (Array.isArray(payload.slotIds) ? payload.slotIds[0] : null) ??
        null;
      const offerId = payload.offer_id ?? payload.offerId ?? null;
      const conversationId =
        payload.conversation_id ??
        payload.conversationId ??
        payload.roomId ??
        payload.room_id ??
        payload.chat_room_id ??
        null;
      const navigateToActionUrl = (actionUrl: string) => {
        try {
          const target = new URL(actionUrl, window.location.origin);
          target.searchParams.set("notification_id", String(item.id));
          target.searchParams.set("_ntf", String(Date.now()));
          if (shiftId != null) target.searchParams.set("shift_id", String(shiftId));
          if (slotId != null) target.searchParams.set("slot_id", String(slotId));
          if (offerId != null) target.searchParams.set("offer_id", String(offerId));
          if (target.origin === window.location.origin) {
            const ownerPharmacyId = payload.pharmacy_id ?? payload.pharmacyId ?? null;
            const adminMembershipPathMatch = target.pathname.match(/^\/dashboard\/admin\/(\d+)\/manage-pharmacies\/my-pharmacies\/?$/);
            if (String(user?.role || "").toUpperCase() === "OWNER" && adminMembershipPathMatch) {
              const pharmacyId = ownerPharmacyId ?? adminMembershipPathMatch[1];
              target.pathname = "/dashboard/owner/manage-pharmacies/my-pharmacies";
              target.searchParams.set("view", "detail");
              target.searchParams.set("pharmacyId", String(pharmacyId));
              navigate(`${target.pathname}${target.search}${target.hash}`);
              return;
            }
            navigate(`${target.pathname}${target.search}${target.hash}`);
          } else {
            window.location.href = target.toString();
          }
        } catch {
          const normalized = actionUrl.startsWith('/')
            ? actionUrl
            : `/${actionUrl}`;
          const [pathAndSearch, hash = ""] = normalized.split("#");
          const [path, search = ""] = pathAndSearch.split("?");
          const params = new URLSearchParams(search);
          params.set("notification_id", String(item.id));
          params.set("_ntf", String(Date.now()));
          if (shiftId != null) params.set("shift_id", String(shiftId));
          if (slotId != null) params.set("slot_id", String(slotId));
          if (offerId != null) params.set("offer_id", String(offerId));
          navigate(`${path}?${params.toString()}${hash ? `#${hash}` : ""}`);
        }
      };
      const financeDestination = invoiceAlertDestination(item.actionUrl, payload, user?.role);
      if (financeDestination) {
        navigateToActionUrl(financeDestination);
      } else if (conversationId) {
        navigate(`${chatRoute}?conversationId=${conversationId}`);
      } else if (offerId || shiftId) {
        const role = String(user?.role || "").toUpperCase();
        const isWorkerRole = role === "PHARMACIST" || role === "OTHER_STAFF" || role === "EXPLORER";
        if (isWorkerRole) {
          const rolePath =
            role === "PHARMACIST"
              ? "pharmacist"
              : role === "OTHER_STAFF"
                ? "otherstaff"
                : "explorer";
          if (offerId != null) {
            const params = new URLSearchParams();
            params.set("tab", "accepted");
            if (shiftId != null) params.set("shift_id", String(shiftId));
            if (slotId != null) params.set("slot_id", String(slotId));
            params.set("offer_id", String(offerId));
            params.set("notification_id", String(item.id));
            params.set("_ntf", String(Date.now()));
            navigate(`/dashboard/${rolePath}/shifts?${params.toString()}`);
          } else if (shiftId != null) {
            const params = new URLSearchParams();
            if (slotId != null) params.set("slot_id", String(slotId));
            params.set("notification_id", String(item.id));
            params.set("_ntf", String(Date.now()));
            navigate(`/dashboard/${rolePath}/shifts/${shiftId}?${params.toString()}`);
          } else if (item.actionUrl) {
            navigateToActionUrl(item.actionUrl);
          }
        } else if (shiftId != null) {
          const params = new URLSearchParams();
          if (slotId != null) params.set("slot_id", String(slotId));
          if (offerId != null) params.set("offer_id", String(offerId));
          params.set("notification_id", String(item.id));
          params.set("_ntf", String(Date.now()));
          if (activePersona === "admin" && activeAdminAssignment?.pharmacy_id) {
            navigate(`/dashboard/admin/${activeAdminAssignment.pharmacy_id}/shifts/${shiftId}?${params.toString()}`);
          } else if (role === "OWNER") {
            navigate(`/dashboard/owner/shifts/${shiftId}?${params.toString()}`);
          } else {
            navigate(`/dashboard/organization/shifts/${shiftId}?${params.toString()}`);
          }
        } else if (item.actionUrl) {
          navigateToActionUrl(item.actionUrl);
        } else {
          handleCloseNotifications();
          return;
        }
      } else if (item.actionUrl) {
        navigateToActionUrl(item.actionUrl);
      } else {
        handleCloseNotifications();
        return;
      }
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((existing) =>
          existing.id === item.id ? { ...existing, readAt: existing.readAt ?? nowIso } : existing
        )
      );
      if (!item.readAt) {
        setUnreadNotifications((prev) => Math.max(0, prev - 1));
      }
      void markNotificationsRead([item.id]).catch((error) =>
        console.error('Failed to mark notification read', error)
      );
      handleCloseNotifications();
    },
    [chatRoute, handleCloseNotifications, navigate, user, selectedPharmacyId, activePersona, activeAdminAssignment, location.pathname, notificationSession]
  );
  const handleMessageNavigate = React.useCallback(
    (summary: MessageSummary) => {
      handleCloseMessages();
      setMessageSummaries((prev) => {
        const next = { ...prev };
        if (next[summary.conversation_id]) {
          next[summary.conversation_id] = { ...next[summary.conversation_id], unread: 0 };
        }
        return next;
      });
      refreshUnreadCount();
      navigate(chatRoute, { state: { conversationId: summary.conversation_id } });
    },
    [chatRoute, handleCloseMessages, navigate, refreshUnreadCount]
  );

  const renderSearchField = React.useCallback(
    (autoFocus = false) => (
      <Autocomplete
        sx={searchFieldSx}
        options={options}
        filterOptions={filterOptions}
        autoComplete
        autoHighlight
        includeInputInList
        clearOnBlur={false}
        openOnFocus
        value={null}
        onChange={(_, value) => handleNavigate(value)}
        inputValue={query}
        onInputChange={(_, value) => setQuery(value)}
        getOptionLabel={(option) => option.label}
        isOptionEqualToValue={(option, value) => option.path === value.path}
        noOptionsText={query ? "No matches found" : "Start typing to search pages"}
        renderOption={(props, option) => (
          <Box component="li" {...props} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            {destinationSpotName(option.path) && <DestinationSpot route={option.path} size={20} />}
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" fontWeight={600}>{option.label}</Typography>
              {option.description && (
                <Typography variant="caption" color="text.secondary">{option.description}</Typography>
              )}
            </Box>
          </Box>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            autoFocus={autoFocus}
            placeholder="Search pages..."
            size="small"
            onKeyDown={handleEnterSubmit}
            InputProps={{
              ...params.InputProps,
              startAdornment: (
                <InputAdornment position="start" sx={{ color: "text.secondary" }}>
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
        )}
      />
    ),
    [filterOptions, handleEnterSubmit, handleNavigate, options, query, searchFieldSx]
  );

  return (
    <Stack
      direction="row"
      spacing={{ xs: 0.25, sm: 1.25 }}
      alignItems="center"
      useFlexGap
      flexWrap="nowrap"
      sx={{
        justifyContent: "flex-end",
        minWidth: 0,
        width: "100%",
      }}
    >
      {!hideSearch && (compactSearch ? (
        <>
          <Tooltip title="Search">
            <IconButton color="inherit" size="small" aria-label="open search" onClick={() => setMobileOpen(true)} sx={iconSx}>
              <SearchIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Dialog open={mobileOpen} onClose={closeMobile} fullWidth maxWidth="sm">
            <DialogTitle
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                pr: 1,
              }}
            >
              <Typography variant="subtitle1" fontWeight={600}>
                Search pages
              </Typography>
              <IconButton size="small" onClick={closeMobile} aria-label="close search dialog">
                <CloseIcon fontSize="small" />
              </IconButton>
            </DialogTitle>
            <DialogContent sx={{ pt: 0, pb: 2 }}>{renderSearchField(true)}</DialogContent>
          </Dialog>
        </>
      ) : (
        renderSearchField()
      ))}

      <Tooltip title="Notifications">
        <IconButton
          color="inherit"
          size="small"
          aria-label="notifications"
          onClick={handleOpenNotifications}
          sx={iconSx}
        >
          <Badge
            color="error"
            overlap="circular"
            badgeContent={unreadNotifications}
          >
            <NotificationsNoneOutlinedIcon fontSize="small" />
          </Badge>
        </IconButton>
      </Tooltip>

      <Tooltip title="Messages">
        <IconButton
          color="inherit"
          size="small"
          aria-label="messages"
          onClick={handleOpenMessages}
          sx={iconSx}
        >
          <Badge color="error" overlap="circular" badgeContent={unreadMessages}>
            <ChatBubbleOutlineOutlinedIcon fontSize="small" />
          </Badge>
        </IconButton>
      </Tooltip>

      <Popover
        open={Boolean(notificationAnchor)}
        anchorEl={notificationAnchor}
        onClose={handleCloseNotifications}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        PaperProps={{ sx: { width: { xs: "calc(100vw - 24px)", sm: 360 }, maxWidth: 360, maxHeight: 420, p: 0.5 } }}
      >
        <Button onClick={() => { handleCloseNotifications(); navigate("/dashboard/alerts"); }}>See all alerts</Button>
        {notificationActionError && <Typography color="error" role="alert" sx={{ px: 2, py: 1 }}>{notificationActionError}</Typography>}
        {notificationsLoading ? (
          <Box sx={{ p: 2, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <CircularProgress size={20} />
          </Box>
        ) : notifications.length === 0 ? (
          <Box sx={{ p: 2, textAlign: "center" }}>
            <Typography variant="body2" color="text.secondary">
              No notifications
            </Typography>
          </Box>
        ) : (
          <List dense disablePadding>
            {notifications.map((item, index) => (
              <React.Fragment key={item.id}>
                <ListItem disablePadding alignItems="flex-start">
                  <ListItemButton
                    onClick={() => handleNotificationNavigate(item)}
                    sx={{
                      alignItems: "flex-start",
                      bgcolor: item.readAt ? "transparent" : alpha(theme.palette.primary.main, 0.08),
                    }}
                  >
                    <ListItemText
                      primary={item.title}
                      secondary={item.body || dayjs.utc(item.createdAt).local().toDate().toLocaleString()}
                      primaryTypographyProps={{ fontWeight: item.readAt ? 500 : 700 }}
                      secondaryTypographyProps={{ color: "text.secondary" }}
                    />
                  </ListItemButton>
                </ListItem>
                {index < notifications.length - 1 && <Divider component="li" />}
              </React.Fragment>
            ))}
            {anyUnreadNotifications && (
              <>
                <Divider component="li" />
                <ListItem disablePadding>
                  <ListItemButton onClick={() => void markAllNotifications()}>
                    <ListItemText
                      primary="Mark all as read"
                      primaryTypographyProps={{ align: "center", fontWeight: 600 }}
                    />
                  </ListItemButton>
                </ListItem>
              </>
            )}
          </List>
        )}
      </Popover>

      <Popover
        open={Boolean(messageAnchor)}
        anchorEl={messageAnchor}
        onClose={handleCloseMessages}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        PaperProps={{ sx: { width: { xs: "calc(100vw - 24px)", sm: 360 }, maxWidth: 360, maxHeight: 420, p: 0.5 } }}
      >
        {unreadMessageEntries.length === 0 ? (
          <Box sx={{ p: 2, textAlign: "center" }}>
            <Typography variant="body2" color="text.secondary">
              No new messages
            </Typography>
          </Box>
        ) : (
          <List dense disablePadding>
            {unreadMessageEntries.map((msg, index) => {
              const title = msg.sender_name
                ? `${msg.sender_name} messaged you`
                : msg.conversation_title
                  ? `New messages in ${msg.conversation_title}`
                  : "New messages";
              const preview = msg.body_preview || "Open chat to read";
              return (
                <React.Fragment key={msg.conversation_id}>
                  <ListItem disablePadding alignItems="flex-start">
                    <ListItemButton onClick={() => handleMessageNavigate(msg)}>
                      <ListItemText
                        primary={title}
                        secondary={preview}
                        primaryTypographyProps={{ fontWeight: 600 }}
                      />
                      <Badge color="error" badgeContent={msg.unread} />
                    </ListItemButton>
                  </ListItem>
                  {index < unreadMessageEntries.length - 1 && <Divider component="li" />}
                </React.Fragment>
              );
            })}
          </List>
        )}
      </Popover>

      {!hideThemeToggle && (
        <Tooltip title={mode === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
          <IconButton color="inherit" size="small" onClick={toggleColorMode} aria-label="toggle theme" sx={iconSx}>
            {mode === "dark" ? <LightModeOutlinedIcon fontSize="small" /> : <DarkModeOutlinedIcon fontSize="small" />}
          </IconButton>
        </Tooltip>
      )}

      <Paper
        component="button"
        type="button"
        aria-label="profile menu"
        elevation={0}
        onClick={(event: React.MouseEvent<HTMLButtonElement>) => setProfileAnchor(event.currentTarget)}
        sx={{
          display: { xs: "none", md: "flex" },
          alignItems: "center",
          gap: 1.5,
          height: { xs: 48, md: 58 },
          px: 1.25,
          borderRadius: { xs: "14px", md: "18px" },
          border: "1px solid var(--ct-border-color)",
          bgcolor: "var(--ct-surface-bg)",
          color: "var(--ct-text-primary)",
          cursor: "pointer",
          font: "inherit",
          textAlign: "left",
          minWidth: 0,
          width: { md: 210, lg: 230, xl: 240 },
          flexShrink: 0,
          "&:hover": {
            bgcolor: "var(--ct-hover-bg)",
            borderColor: "var(--ct-dashboard-accent)",
          },
        }}
      >
        <Avatar
          src={avatarSrc || undefined}
          sx={{
            width: { xs: 34, md: 40 },
            height: { xs: 34, md: 40 },
            fontSize: { xs: 12, md: 14 },
            fontWeight: 900,
            background: `linear-gradient(135deg, ${BRAND_COLORS.purple}, #3C18A8)`, color: "primary.contrastText",
          }}
        >
          {avatarInitials}
        </Avatar>
        <Box sx={{ minWidth: 0 }}>
          <Typography noWrap sx={{ maxWidth: 142, fontSize: 14, fontWeight: 900, color: "var(--ct-text-primary)" }}>
            {displayFirstName}
          </Typography>
          <Typography sx={{ fontSize: 12, fontWeight: 800, color: "var(--ct-text-secondary)", textTransform: activePersona === "admin" ? "none" : "uppercase" }}>
            {activePersona === "admin"
              ? adminAssignmentLabel(activeAdminAssignment?.admin_level)
              : currentRoleLabel}
          </Typography>
        </Box>
        <KeyboardArrowDownIcon
          sx={{
            ml: "auto",
            fontSize: 18,
            color: "var(--ct-text-secondary)",
            transform: profileAnchor ? "rotate(180deg)" : "none",
            transition: "transform .18s",
          }}
        />
      </Paper>

      <Tooltip title="Profile">
        <IconButton
          color="inherit"
          size="small"
          aria-label="profile menu"
          onClick={(event) => setProfileAnchor(event.currentTarget)}
          sx={{ display: { xs: "inline-flex", md: "none" }, ...iconSx }}
        >
          <Avatar
            src={avatarSrc || undefined}
            sx={{ width: 30, height: 30, fontSize: 11, fontWeight: 900, background: `linear-gradient(135deg, ${BRAND_COLORS.purple}, #3C18A8)`, color: "primary.contrastText" }}
          >
            {avatarInitials}
          </Avatar>
        </IconButton>
      </Tooltip>

      <Menu
        anchorEl={profileAnchor}
        open={Boolean(profileAnchor)}
        onClose={handleCloseProfileMenu}
        slotProps={{
          paper: {
            sx: {
              mt: 1,
              width: 300,
              maxWidth: "calc(100vw - 24px)",
              borderRadius: 3,
              border: "1px solid var(--ct-border-color)",
              boxShadow: "0 22px 58px rgba(2,18,44,0.18)",
              overflow: "hidden",
            },
          },
        }}
      >
        <Box sx={{ px: 2, py: 1.75, display: "flex", alignItems: "center", gap: 1.5 }}>
          <Avatar
            src={avatarSrc || undefined}
            sx={{ width: 46, height: 46, fontWeight: 900, background: `linear-gradient(135deg, ${BRAND_COLORS.purple}, #3C18A8)`, color: "primary.contrastText" }}
          >
            {avatarInitials}
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography noWrap sx={{ fontWeight: 900, color: "var(--ct-text-primary)" }}>
              {displayFirstName}
            </Typography>
            <Typography noWrap sx={{ fontSize: 12, fontWeight: 700, color: "var(--ct-text-secondary)" }}>
              {user?.email || currentRoleLabel}
            </Typography>
          </Box>
        </Box>
        <Divider />
        <MenuItem
          onClick={() => {
            handleCloseProfileMenu();
            navigate(dashboardRoute);
          }}
        >
          <ListItemIcon><DashboardOutlinedIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Dashboard" />
        </MenuItem>
        <MenuItem
          onClick={() => {
            handleCloseProfileMenu();
            navigate(profileRoute);
          }}
        >
          <ListItemIcon><PersonOutlineIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Profile & onboarding" />
        </MenuItem>
        {user?.id != null && <MenuItem onClick={() => {
          handleCloseProfileMenu();
          navigate('/dashboard/legal-agreements');
        }}>
          <ListItemIcon><PersonOutlineIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Legal agreements" secondary={legalReview ? 'Please review your Terms of Service and Privacy Policy.' : undefined} />
        </MenuItem>}
        {showPersonaSwitcher && [
            <Divider key="persona-divider" />,
            <Box key="persona-label" sx={{ px: 2, pt: 1, pb: 0.5 }}>
              <Typography sx={{ fontSize: 11, fontWeight: 900, letterSpacing: "0.12em", textTransform: "uppercase", color: "text.secondary" }}>
                Switch role
              </Typography>
            </Box>,
            ...personaOptions.map((option) => (
              <MenuItem
                key={option.key}
                selected={option.key === activePersonaKey}
                onClick={() => handlePersonaSelect(option)}
                sx={option.kind === "ADMIN" ? { minHeight: 44, whiteSpace: "normal", overflowWrap: "anywhere" } : undefined}
              >
                <ListItemIcon>
                  {option.kind === "ADMIN" ? <DashboardOutlinedIcon fontSize="small" /> : <PersonOutlineIcon fontSize="small" />}
                </ListItemIcon>
                <ListItemText primary={option.label} secondary={option.helper} sx={option.kind === "ADMIN" ? { minWidth: 0 } : undefined} />
              </MenuItem>
            )),
        ]}
        <Divider />
        <MenuItem onClick={handleLogout}>
          <ListItemIcon><LogoutIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Logout" />
        </MenuItem>
      </Menu>
    </Stack>
  );
}



