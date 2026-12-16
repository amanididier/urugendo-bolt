"use client";

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { Language, Trip, Booking, PaymentMethod } from "@/lib/types";
import {
  sampleBookings,
  generateBookingId,
  fetchDatabaseBranches,
} from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { agencySupabase } from "@/lib/supabase-agency";
import { notifyUser } from "@/lib/notificationsService";
// Removed unused NotificationsPage import to prevent strict TS warnings

export type UserRole = "passenger" | "agent" | "manager";
export type AgentStatus = "approved" | "pending";

interface SearchState {
  from: string;
  to: string;
  date: string;
  passengers: number;
}

interface AppContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  userRole: UserRole;
  authReady: boolean;
  setUserRole: (role: UserRole) => void;
  agentStatus: AgentStatus;
  setAgentStatus: (status: AgentStatus) => void;
  search: SearchState;
  setSearch: (search: Partial<SearchState>) => void;
  selectedTrip: Trip | null;
  setSelectedTrip: (trip: Trip | null) => void;
  selectedSeat: string | null;
  setSelectedSeat: (seat: string | null) => void;
  paymentMethod: PaymentMethod;
  setPaymentMethod: (method: PaymentMethod) => void;
  bookings: Booking[];
  addBooking: (booking: Omit<Booking, "id">) => string;
  cityPickerOpen: boolean;
  setCityPickerOpen: (open: boolean) => void;
  cityPickerField: "from" | "to";
  setCityPickerField: (field: "from" | "to") => void;
  isLoggedIn: boolean;
  setIsLoggedIn: (loggedIn: boolean) => void;
  userName: string;
  setUserName: (name: string) => void;
  userEmail: string;
  setUserEmail: (email: string) => void;
  userPhone: string;
  setUserPhone: (phone: string) => void;
  userAvatarUrl: string;
  groupPassengers: string[];
  setGroupPassengers: (passengers: string[]) => void;
  branchNames: string[];
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isAgencySurface = pathname.startsWith("/agency") || pathname.startsWith("/manager");
  const [language, setLanguageState] = useState<Language>("EN");
  const [userRole, setUserRoleState] = useState<UserRole>("passenger");
  const [authReady, setAuthReady] = useState(false);
  const [agentStatus, setAgentStatusState] = useState<AgentStatus>("approved");
  const [isLoggedIn, setIsLoggedInState] = useState<boolean>(false);
  const [userName, setUserNameState] = useState<string>("");
  const [userEmail, setUserEmailState] = useState<string>("");
  const [userPhone, setUserPhoneState] = useState<string>("");
  const [userAvatarUrl, setUserAvatarUrl] = useState<string>("");
  const [groupPassengers, setGroupPassengers] = useState<string[]>([]);
  const [bookings, setBookings] = useState<Booking[]>(sampleBookings);
  const [branchNames, setBranchNames] = useState<string[]>([
    "Musanze",
    "Kigali",
    "Gicumbi",
    "Nyagatare",
    "Rubavu",
  ]);

  // Load shared preferences and branch data once, not on every route change.
  useEffect(() => {
    let active = true;
    fetchDatabaseBranches().then((branches) => {
      if (active && branches && branches.length > 0) setBranchNames(branches);
    });
    const savedLang = localStorage.getItem("urugendo_language");
    if (savedLang === "EN" || savedLang === "FR" || savedLang === "KIN") {
      setLanguageState(savedLang as Language);
    }
    const savedStatus = localStorage.getItem("urugendo_agent_status");
    if (savedStatus === "approved" || savedStatus === "pending") {
      setAgentStatusState(savedStatus as AgentStatus);
    }
    return () => { active = false; };
  }, []);

  useEffect(() => {
    // Batch 1: role is derived from the auth session, NOT from localStorage.
    // Reading "urugendo_role" here is intentionally removed so that a stale
    // role from a previous logout cannot grant the wrong permissions to the
    // next signed-in user. The session-driven effect below sets userRole
    // after we identify the user against profiles/agency_agents.
    const authClient = isAgencySurface ? agencySupabase : supabase;
    let active = true;
    setAuthReady(false);
    setIsLoggedInState(false);
    setUserNameState("");
    setUserEmailState("");
    setUserPhoneState("");
    setUserAvatarUrl("");
    if (!isAgencySurface) {
      setUserNameState("");
      setUserEmailState("");
      setUserPhoneState("");
      setUserRoleState("passenger");
    }

    authClient.auth.getSession().then(async ({ data: { session } }) => {
      if (!active) return;
      if (session?.user) {
        const meta = session.user.user_metadata;
        const resolvedName =
          meta?.full_name ||
          meta?.name ||
          session.user.email?.split("@")[0] ||
          "Traveler";
        const resolvedEmail = session.user.email || "";
        const resolvedPhone = meta?.phone || "";
        const resolvedAvatar = meta?.avatar_url || meta?.picture || meta?.photo_url || "";

        const userEmail = session.user.email || "";
        const [{ data: managerRow }, { data: profileRoleRow }] = await Promise.all([
          authClient.from("agency_managers").select("id").eq("email", userEmail).maybeSingle(),
          authClient.from("profiles").select("role").eq("id", session.user.id).maybeSingle(),
        ]);
        if (!active) return;
        const profileRole = String(profileRoleRow?.role || session.user.user_metadata?.account_type || session.user.user_metadata?.role || "").toLowerCase();
        const isManager = !!managerRow || profileRole === "manager";
        let isAgent = profileRole === "agent";
        if (!isManager && !isAgent) {
          const email = userEmail.trim().toLowerCase();
          if (email) {
            try {
              const { data: agentRow } = await authClient.from("agency_agents").select("id").eq("email", email).maybeSingle();
              isAgent = !!agentRow;
            } catch {}
          }
        }
        if (!active) return;
        const isAgencyAccount = isManager || isAgent;
        if (!isAgencySurface && isAgencyAccount) {
          await authClient.auth.signOut();
          setIsLoggedInState(false);
          setUserNameState("");
          setUserEmailState("");
          setUserPhoneState("");
          setUserAvatarUrl("");
          setUserRoleState("passenger");
          localStorage.removeItem("urugendo_is_logged_in");
          localStorage.removeItem("urugendo_user_name");
          localStorage.removeItem("urugendo_user_email");
          localStorage.removeItem("urugendo_user_phone");
        } else {
          setIsLoggedInState(true);
          setUserNameState(resolvedName);
          setUserEmailState(resolvedEmail);
          if (resolvedPhone) setUserPhoneState(resolvedPhone);
          setUserAvatarUrl(resolvedAvatar);
          if (isAgencySurface) {
            localStorage.setItem("urugendo_agency_is_logged_in", "true");
            localStorage.setItem("urugendo_agency_user_name", resolvedName);
            localStorage.setItem("urugendo_agency_user_email", resolvedEmail);
            if (resolvedPhone) localStorage.setItem("urugendo_agency_user_phone", resolvedPhone);
          } else {
            localStorage.setItem("urugendo_is_logged_in", "true");
            localStorage.setItem("urugendo_user_name", resolvedName);
            localStorage.setItem("urugendo_user_email", resolvedEmail);
            if (resolvedPhone) localStorage.setItem("urugendo_user_phone", resolvedPhone);
          }
          setUserRoleState(isManager ? "manager" : isAgent ? "agent" : "passenger");
        }
      } else if (pathname.startsWith("/manager") && localStorage.getItem("urugendo_manager_id") && localStorage.getItem("urugendo_manager_email")) {
        // Managers use the signed Edge Function session token rather than Supabase Auth.
        const managerName = localStorage.getItem("urugendo_manager_name") || "Manager";
        const managerEmail = localStorage.getItem("urugendo_manager_email") || "";
        setIsLoggedInState(true);
        setUserNameState(managerName);
        setUserEmailState(managerEmail);
        setUserRoleState("manager");
        localStorage.setItem("urugendo_agency_is_logged_in", "true");
        localStorage.setItem("urugendo_agency_user_name", managerName);
        localStorage.setItem("urugendo_agency_user_email", managerEmail);
      } else {
        // A localStorage display cache is never proof of passenger/agent authentication.
        setIsLoggedInState(false);
        setUserNameState("");
        setUserEmailState("");
        setUserPhoneState("");
        setUserAvatarUrl("");
        setUserRoleState("passenger");
        if (isAgencySurface) {
          localStorage.removeItem("urugendo_agency_is_logged_in");
          localStorage.removeItem("urugendo_agency_user_name");
          localStorage.removeItem("urugendo_agency_user_email");
          localStorage.removeItem("urugendo_agency_user_phone");
        } else {
          localStorage.removeItem("urugendo_is_logged_in");
          localStorage.removeItem("urugendo_user_name");
          localStorage.removeItem("urugendo_user_email");
          localStorage.removeItem("urugendo_user_phone");
        }
      }
      if (active) setAuthReady(true);
    }).catch((error) => {
      if (!active) return;
      console.error("[auth] failed to restore saved session:", error);
      setAuthReady(true);
    });

    const { data: authListener } = authClient.auth.onAuthStateChange(
      async (_event, _session) => {
        if (!active) return;
        if (_event === "SIGNED_OUT") {
          setIsLoggedInState(false);
          setUserRoleState("passenger");
          setUserNameState("");
          setUserEmailState("");
          setUserPhoneState("");
          setUserAvatarUrl("");
          if (isAgencySurface) {
            localStorage.removeItem("urugendo_agency_is_logged_in");
            localStorage.removeItem("urugendo_agency_user_name");
            localStorage.removeItem("urugendo_agency_user_email");
            localStorage.removeItem("urugendo_agency_user_phone");
          } else {
            localStorage.removeItem("urugendo_is_logged_in");
            localStorage.removeItem("urugendo_user_name");
            localStorage.removeItem("urugendo_user_email");
            localStorage.removeItem("urugendo_user_phone");
          }
        }
        // Session identity is exposed only after getSession() has resolved the account type.
        if (_event !== "INITIAL_SESSION") setAuthReady(true);
      },
    );

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [isAgencySurface]);

  useEffect(() => {
    const checkInterval = setInterval(() => {
      if (!bookings || bookings.length === 0) return;
      const now = new Date();

      bookings.forEach((booking) => {
        const bookingDate = booking.trip?.date || (booking as any).bookingDate;
        const bookingTime =
          booking.trip?.departureTime || (booking as any).time;
        if (!bookingDate || !bookingTime) return;

        const departureDateTime = new Date(`${bookingDate}T${bookingTime}`);
        if (isNaN(departureDateTime.getTime())) return;

        const diffMinutes =
          (departureDateTime.getTime() - now.getTime()) / 60000;

        if (diffMinutes > 59 && diffMinutes <= 60) {
          const notificationId = `urugendo_departure_notified_1hr_${booking.id}`;
          if (!localStorage.getItem(notificationId)) {
            localStorage.setItem(notificationId, "true");
            supabase.auth.getUser().then(({ data }) => {
              if (data.user && booking.userId) notifyUser({ userId: booking.userId, title: "⏰ Upcoming Trip Reminder", message: "⏰ Upcoming Trip: Today you have a trip to Kigali! Get your bags packed and ready so you don't miss your departure.", type: "reminder", actionUrl: `/ticket/${booking.id}` });
            });
          }
        }

        if (diffMinutes > 14 && diffMinutes <= 15) {
          const notificationId = `urugendo_departure_notified_15min_${booking.id}`;
          if (!localStorage.getItem(notificationId)) {
            localStorage.setItem(notificationId, "true");
            supabase.auth.getUser().then(({ data }) => {
              if (data.user && booking.userId) notifyUser({ userId: booking.userId, title: "🚌 Final Call", message: "🚌 Final Call: Your bus will depart in 15 minutes. Please head to the terminal gate for final ticket verification.", type: "reminder", actionUrl: `/ticket/${booking.id}` });
            });
          }
        }
      });
    }, 30000);

    return () => clearInterval(checkInterval);
  }, [bookings]);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem("urugendo_language", lang);
  }, []);

  const setUserRole = useCallback((role: UserRole) => {
    // Batch 1: role is now derived from the auth session. The setter is kept
    // (callers still call it) but it no longer persists to localStorage —
    // a stale role from a previous user must not survive a logout.
    setUserRoleState(role);
  }, []);

  const setAgentStatus = useCallback((status: AgentStatus) => {
    setAgentStatusState(status);
    localStorage.setItem("urugendo_agent_status", status);
  }, []);

  const setIsLoggedIn = useCallback((loggedIn: boolean) => {
    setIsLoggedInState(loggedIn);
    localStorage.setItem(pathname.startsWith("/agency") || pathname.startsWith("/manager") ? "urugendo_agency_is_logged_in" : "urugendo_is_logged_in", String(loggedIn));
  }, [pathname]);

  const setUserName = useCallback((name: string) => {
    setUserNameState(name);
    localStorage.setItem(pathname.startsWith("/agency") || pathname.startsWith("/manager") ? "urugendo_agency_user_name" : "urugendo_user_name", name);
  }, [pathname]);

  const setUserEmail = useCallback((email: string) => {
    setUserEmailState(email);
    localStorage.setItem(pathname.startsWith("/agency") || pathname.startsWith("/manager") ? "urugendo_agency_user_email" : "urugendo_user_email", email);
  }, [pathname]);

  const setUserPhone = useCallback((phone: string) => {
    setUserPhoneState(phone);
    localStorage.setItem(pathname.startsWith("/agency") || pathname.startsWith("/manager") ? "urugendo_agency_user_phone" : "urugendo_user_phone", phone);
  }, [pathname]);

  const [search, setSearchState] = useState<SearchState>({
    from: "",
    to: "",
    date: "",
    passengers: 1,
  });

  useEffect(() => {
    setSearchState((prev) => ({
      ...prev,
      date: prev.date || new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(new Date()),
    }));
  }, []);

  const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null);
  const [selectedSeat, setSelectedSeat] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("mtn");
  const [cityPickerOpen, setCityPickerOpen] = useState(false);
  const [cityPickerField, setCityPickerField] = useState<"from" | "to">("from");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("urugendo_passenger_search");
      if (!saved) return;
      const parsed = JSON.parse(saved) as Partial<SearchState>;
      if (parsed && typeof parsed === "object") {
        setSearchState((prev) => ({
          ...prev,
          ...parsed,
          from: typeof parsed.from === "string" ? parsed.from : prev.from,
          to: typeof parsed.to === "string" ? parsed.to : prev.to,
          date: typeof parsed.date === "string" && parsed.date ? parsed.date : prev.date,
          passengers: Number.isFinite(parsed.passengers) && Number(parsed.passengers) > 0 ? Number(parsed.passengers) : prev.passengers,
        }));
      }
    } catch (error) {
      console.warn("[search] unable to restore saved passenger search:", error);
    }
  }, []);

  const setSearch = useCallback((partial: Partial<SearchState>) => {
    setSearchState((prev) => {
      const next = { ...prev, ...partial };
      try {
        localStorage.setItem("urugendo_passenger_search", JSON.stringify(next));
      } catch (error) {
        console.warn("[search] unable to save passenger search:", error);
      }
      return next;
    });
  }, []);

  const addBooking = useCallback((booking: Omit<Booking, "id">): string => {
    const id = generateBookingId();
    const newBooking = { ...booking, id };
    setBookings((prev) => [newBooking, ...prev]);
    return id;
  }, []);

  return (
    <AppContext.Provider
      value={{
        language,
        setLanguage,
        userRole,
        authReady,
        setUserRole,
        agentStatus,
        setAgentStatus,
        search,
        setSearch,
        selectedTrip,
        setSelectedTrip,
        selectedSeat,
        setSelectedSeat,
        paymentMethod,
        setPaymentMethod,
        bookings,
        addBooking,
        cityPickerOpen,
        setCityPickerOpen,
        cityPickerField,
        setCityPickerField,
        isLoggedIn,
        setIsLoggedIn,
        userName,
        setUserName,
        userEmail,
        setUserEmail,
        userPhone,
        setUserPhone,
        userAvatarUrl,
        groupPassengers,
        setGroupPassengers,
        branchNames,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used within AppProvider");
  return context;
}
