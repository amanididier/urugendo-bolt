"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus,
  Clock,
  Ticket,
  MapPin,
  TrendingUp,
  DollarSign,
  Search,
  CheckCircle,
  Save,
  Phone,
  User,
  AlertCircle,
  ArrowUpRight,
  ArrowDownLeft,
  FileSpreadsheet,
  CheckCircle2,
  Armchair,
  Users,
  ShieldCheck,
  Bell,
  ChevronRight,
  Bus,
  ScanLine,
  X,
  Loader2,
} from "lucide-react";
import {
  fetchTripsByDate,
  fetchBookingsByBranch,
  fetchBookingById,
  updateTripStatus,
  updateTripEmptySeats,
} from "@/lib/api";
import type { PeriodStats } from "@/lib/branchService";
import { getRwandaToday } from "@/lib/dateUtils";
import {
  bookingTripId,
  computePaperPassengers,
  hasTripDeparted,
  isVerifiedDigitalBooking,
} from "@/lib/manifestMath";
import { notifyPassengersOnTrip, notifyUser } from "@/lib/notificationsService";
import {
  markPaymentVerified,
  markPaymentRejected,
} from "@/lib/paymentProvider";
import { supabase } from "@/lib/supabase-agency";
import type { Trip, Booking, AgencyBranch } from "@/lib/types";
import { DualArc } from "@/components/loading-ui/dual-arc";

export interface ExtendedBooking extends Omit<Partial<Booking>, "status"> {
  id: string;
  passengerName?: string;
  passengerPhone?: string;
  seatNumber?: string;
  totalAmount?: number;
  status?: string;
  payment_status?: string;
  userId?: string;
  trip?: any;
  momoName?: string;
  momoNumber?: string;
  shortCode?: string;
  createdAt?: string;
}

interface PendingMoMoPayment {
  id: string;
  momoName: string;
  momoNumber: string;
  passengerName: string;
  tripRoute: string;
  date: string;
  status: "pending" | "confirmed";
  shortCode: string;
  totalAmount: number;
  currency: string;
  tripShortcut: string;
}

interface ManifestTrip {
  id: string;
  tripId: string;
  busPlate: string;
  driverName: string;
  from: string;
  to: string;
  time: string;
  capacity: number;
  price: number;
  urugendoPassengers: number;
  status: string;
}

const getBranchName = (branch: AgencyBranch | string): string =>
  typeof branch === "string" ? branch : branch?.name || "Musanze";

const cleanStationName = (name: string) =>
  name
    .toLowerCase()
    .replace(/branch|station/g, "")
    .trim();

export default function AgencyDashboard() {
  const router = useRouter();
  const [sessionVerified, setSessionVerified] = useState(false);

  // Keep direct dashboard visits safe and restore approved agents after a browser/app restart.
  useEffect(() => {
    let active = true;
    const verifyAgencySession = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!active) return;
        if (!session?.user) {
          router.replace("/agency/agency-login");
          return;
        }
        // The Supabase client restores this persisted session locally.
        // Account/approval records are not re-fetched on every app opening.
        setSessionVerified(true);
      } catch (error) {
        console.error("[agency] could not verify the saved session:", error);
        if (active) router.replace("/agency/agency-login");
      }
    };
    verifyAgencySession();
    return () => { active = false; };
  }, [router]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [bookings, setBookings] = useState<ExtendedBooking[]>([]);
  const [manifestBookings, setManifestBookings] = useState<ExtendedBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [manifestSubTab, setManifestSubTab] = useState<"incoming" | "outgoing">(
    "incoming",
  );

  const [searchSeat, setSearchSeat] = useState("");
  const [verifyResult, setVerifyResult] = useState<{
    found: boolean;
    booking?: ExtendedBooking;
  } | null>(null);
  const [verifyMatches, setVerifyMatches] = useState<ExtendedBooking[]>([]);
  const [verifying, setVerifying] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerOutcome, setScannerOutcome] = useState<"idle" | "valid" | "invalid">("idle");
  const scannerOutcomeRef = useRef<"idle" | "valid" | "invalid">("idle");
  const [scanError, setScanError] = useState("");
  const [scanMessage, setScanMessage] = useState("");
  const scannerVideoRef = useRef<HTMLVideoElement>(null);
  const scanInProgressRef = useRef(false);

  const [agentBranch, setAgentBranch] = useState("Musanze");
  // Batch 2: branch_id (FK) of the logged-in agent's branch.
  // Used for branch-isolated queries (bookings, trips, revenue).
  const [agentBranchId, setAgentBranchId] = useState<string | null>(null);
  const [, setOperatorId] = useState("");
  // Batch 2: real revenue loaded from the bookings table for the "today" stat card.
  const [todayRevenueData, setTodayRevenueData] = useState<PeriodStats>({
    passengers: 0,
    revenue: 0,
    urugendoPassengers: 0,
    urugendoRevenue: 0,
    paperPassengers: 0,
    paperRevenue: 0,
  });

  const [emptySeats, setEmptySeats] = useState<Record<string, number>>({});
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [approvingPaymentId, setApprovingPaymentId] = useState<string | null>(null);
  const [approvedPaymentId, setApprovedPaymentId] = useState<string | null>(null);
  const [paymentApprovalFeedback, setPaymentApprovalFeedback] = useState<string | null>(null);
  const approvalToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Added states for real-time agent verification status checks & Apple-designed pending modals
  const [agentStatus, setAgentStatus] = useState<string>("approved");
  const [showApprovalModal, setShowApprovalModal] = useState(false);

  const [unreadCount, setUnreadCount] = useState(0);
  const [agencyLabel, setAgencyLabel] = useState<string>("");

  useEffect(() => {
    let mounted = true;
    let ch: any = null;
    supabase.auth.getSession().then(async ({ data }) => {
      const uid = data?.session?.user?.id;
      if (!uid) {
        if (mounted) setUnreadCount(0);
        return;
      }
      try {
        const { count } = await supabase
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", uid)
          .eq("read", false);
        if (mounted && typeof count === "number") setUnreadCount(count);
        // live badge — no refresh needed
        ch = supabase
          .channel(`agent-notif-bell-${uid}`)
          .on(
            "postgres_changes" as any,
            {
              event: "*",
              schema: "public",
              table: "notifications",
              filter: `user_id=eq.${uid}`,
            },
            async () => {
              const { count: c } = await supabase
                .from("notifications")
                .select("id", { count: "exact", head: true })
                .eq("user_id", uid)
                .eq("read", false);
              if (mounted && typeof c === "number") setUnreadCount(c);
            },
          )
          .subscribe();
      } catch {}
    });
    return () => {
      mounted = false;
      if (ch) supabase.removeChannel(ch);
    };
  }, []);

  // Restore agency and branch labels from values saved at first login.
  useEffect(() => {
    setAgencyLabel(localStorage.getItem("urugendo_agency") || "");
    setAgentBranch(localStorage.getItem("urugendo_branch") || "Musanze");
    const branchId = localStorage.getItem("urugendo_branch_id");
    if (branchId) setAgentBranchId(branchId);
  }, []);

  // Added Supabase Real-Time Agent Approval Listener & Session Guard
  useEffect(() => {
    let channel: any = null;

    async function checkAgentApprovalStatus() {
      try {
        const storedAgentEmail =
          localStorage.getItem("urugendo_agent_email") ||
          localStorage.getItem("urugendo_user_email");
        if (!storedAgentEmail) return;

        // Reuse the branch context saved at first login. Do not query the
        // agent account again on every app opening; Supabase auth restores locally.
        const cachedBranchId = localStorage.getItem("urugendo_branch_id");
        const cachedBranchName = localStorage.getItem("urugendo_branch") || "Musanze";
        if (cachedBranchId) setAgentBranchId(cachedBranchId);
        setAgentBranch(cachedBranchName);

        // Setup real-time subscription for instant manager approval feedback
        channel = supabase
          .channel(`agent-status-${storedAgentEmail}`)
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "agency_agents",
              filter: `email=eq.${storedAgentEmail}`,
            },
            (payload: any) => {
              const updated = payload.new;
              if (updated && updated.status) {
                setAgentStatus(updated.status);
                if (updated.status === "approved") {
                  setShowApprovalModal(false);
                } else if (updated.status === "pending") {
                  setShowApprovalModal(true);
                }
              }
            },
          )
          .subscribe();
      } catch (err) {
        console.error("Error checking agent status:", err);
      }
    }

    checkAgentApprovalStatus();

    return () => {
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, []);

  // Batch 4: every 5 minutes while the agent has pending MoMo bookings in
  // their branch, send a reminder notification. The interval is set up once
  // on mount and torn down on unmount; no per-tick re-query to Supabase.
  const bookingsRef = useRef(bookings);
  useEffect(() => {
    bookingsRef.current = bookings;
  }, [bookings]);

  useEffect(() => {
    const FIVE_MIN_MS = 5 * 60 * 1000;
    const interval = setInterval(async () => {
      const currentBookings = bookingsRef.current || [];
      const pending = currentBookings.filter(
        (b) => b.status === "pending" || b.status === "payment_submitted",
      );
      if (pending.length === 0) return;
      const { data: authData } = await supabase.auth.getSession();
      if (!authData.session?.user) return;
      await notifyUser({
        userId: authData.session.user.id,
        title: "Pending MoMo Reminder",
        message: `You have ${pending.length} unverified MoMo payment${pending.length === 1 ? "" : "s"} at ${agentBranch}. Tap to review.`,
        type: "reminder",
        actionUrl: "/agency?tab=verify",
      });
    }, FIVE_MIN_MS);
    return () => clearInterval(interval);
  }, [agentBranch]);
  useEffect(() => {
    let isMounted = true;

    const defaultBranch = localStorage.getItem("urugendo_branch") || "Musanze";
    const opId = localStorage.getItem("urugendo_operator_id") || "";
    setAgentBranch(defaultBranch);
    setOperatorId(opId);

    async function loadDashboardData() {
      setLoading(true);
      try {
        // Reuse the branch identifier persisted at first login.
        const resolvedBranchId = localStorage.getItem("urugendo_branch_id");
        const cachedAgency = localStorage.getItem("urugendo_agency") || "";
        if (cachedAgency) setAgencyLabel(cachedAgency);

        setAgentBranch(defaultBranch);

        const todayStr = getRwandaToday();
        const [todayTrips, branchBookingsRaw] = await Promise.all([
          fetchTripsByDate(todayStr, resolvedBranchId || undefined),
          resolvedBranchId ? fetchBookingsByBranch(resolvedBranchId) : Promise.resolve([] as any),
        ]);
        
                if (!isMounted) return;
                setAgentBranchId(resolvedBranchId);
                const branchTrips = (todayTrips || []).filter(
                  (t: any) =>
                    t.origin_branch_id === resolvedBranchId ||
                    t.branch_id === resolvedBranchId,
                );
                setTrips(branchTrips);
                setBookings((branchBookingsRaw as ExtendedBooking[]) || []);
                // Manifest data is intentionally not loaded during Phase 1.
                setManifestBookings([]);
                const urugendoCount = (branchBookingsRaw || []).filter(isVerifiedDigitalBooking).length;
                setTodayRevenueData({
                  passengers: urugendoCount,
                  revenue: 0,
                  urugendoPassengers: urugendoCount,
                  urugendoRevenue: 0,
                  paperPassengers: 0,
                  paperRevenue: 0,
                });
        // empty seats live on trips.empty_seats — the DB is the source of truth
        setEmptySeats(
          Object.fromEntries(
            branchTrips.map((t: any) => [t.id, Number(t.emptySeats) || 0]),
          ),
        );
      } catch (error) {
        console.error("Failed to fetch agency dashboard data:", error);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadDashboardData();

    return () => {
      isMounted = false;
    };
  }, []);

  const revenueRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const scheduleRevenueRefresh = useCallback((branchId: string) => {
    if (revenueRefreshTimer.current) clearTimeout(revenueRefreshTimer.current);
    revenueRefreshTimer.current = setTimeout(async () => {
      const refreshedBookings = await fetchBookingsByBranch(branchId);
      setBookings(refreshedBookings as ExtendedBooking[]);
      const count = refreshedBookings.filter(isVerifiedDigitalBooking).length;
      setTodayRevenueData({ passengers: count, revenue: 0, urugendoPassengers: count, urugendoRevenue: 0, paperPassengers: 0, paperRevenue: 0 });
    }, 250);
  }, []);

  useEffect(() => {
    return () => {
      if (revenueRefreshTimer.current) clearTimeout(revenueRefreshTimer.current);
    };
  }, []);

  // Live realtime: bookings + trips for this branch (no refresh needed)
  useEffect(() => {
    if (!agentBranchId) return;
    // Use the agency-authenticated client so Realtime receives the same
    // persisted agent session and RLS permissions as the dashboard queries.
    const sb = supabase;
    const chBookings = sb
      .channel(`agency-bookings-${agentBranchId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "bookings",
          filter: `branch_id=eq.${agentBranchId}`,
        },
        (payload: any) => {
          const row = payload.new;
          if (payload.eventType === "DELETE") {
            setBookings((prev) =>
              prev.filter((b) => b.id !== payload.old?.id),
            );
            scheduleRevenueRefresh(agentBranchId);
            return;
          }
          if (!row) return;
          // ---> ADD THIS NATIVE NOTIFICATION TRIGGER <---
          if (
            payload.eventType === "INSERT" &&
            (row.status === "pending" || row.status === "payment_submitted")
          ) {
            if (
              typeof window !== "undefined" &&
              "Notification" in window &&
              Notification.permission === "granted"
            ) {
              new Notification("New Payment Submitted! 📱", {
                body: `A new booking requires verification. Tap to review.`,
                icon: "/urugendo-agency-app-icon.svg",
              });
            }
          }
          // ----------------------------------------------
          // Map row -> ExtendedBooking shape (light), merge into list
          const mapped: any = {
            id: row.id,
            status: row.status,
            payment_status: row.payment_status ?? row.paymentStatus,
            passengerName: row.passenger_name,
            passengerPhone: row.passenger_phone,
            momoName: row.momo_name,
            momoNumber: row.momo_number,
            shortCode: row.booking_code || row.short_code,
            seat: row.seat_label || row.seat_id,
            totalAmount: row.fare_amount ?? row.total_amount,
            createdAt: row.created_at,
            trip: row.trip_id ? { id: row.trip_id } : undefined,
            branchId: row.branch_id,
          };
          setBookings((prev) => {
            if (payload.eventType === "INSERT") return [mapped, ...prev];
            if (payload.eventType === "UPDATE")
              return prev.map((b) =>
                b.id === row.id ? { ...b, ...mapped } : b,
              );
            if (payload.eventType === "DELETE")
              return prev.filter((b) => b.id !== (payload.old?.id ?? row.id));
            return prev;
          });
          scheduleRevenueRefresh(agentBranchId);
        },
      )
      .subscribe((status) => {
        // Reconcile once the socket is live; this closes the gap between the
        // initial dashboard fetch and Realtime subscription establishment.
        if (status === "SUBSCRIBED") {
          void fetchBookingsByBranch(agentBranchId).then((latest) => {
            setBookings((latest as ExtendedBooking[]) || []);
          });
        }
      });
    const chTrips = sb
      .channel(`agency-trips-${agentBranchId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "trips" },
        (payload: any) => {
          const row = payload.new;
          const oldRow = payload.old;
          scheduleRevenueRefresh(agentBranchId);
          // Only care about trips for this agent's branch
          const matches = row
            ? row.origin_branch_id === agentBranchId ||
              row.branch_id === agentBranchId
            : false;
          const oldMatches = oldRow
            ? oldRow.origin_branch_id === agentBranchId ||
              oldRow.branch_id === agentBranchId
            : false;
          if (payload.eventType === "INSERT" && matches) {
            // Trigger a light reload of trips (keeps operator join correct) — cheap, no bookings reload
            fetchTripsByDate(getRwandaToday(), agentBranchId).then((all) => {
              setTrips((prev) => {
                const filtered = all.filter(
                  (t: any) =>
                    t.origin_branch_id === agentBranchId ||
                    t.branch_id === agentBranchId,
                );
                // merge by id to avoid duplicates
                const byId = new Map(prev.map((t) => [t.id, t]));
                for (const t of filtered) byId.set(t.id, t);
                return Array.from(byId.values());
              });
            });
            return;
          }
          if (payload.eventType === "UPDATE" && (matches || oldMatches)) {
            setTrips((prev) =>
              prev.map((t) =>
                t.id === row.id
                  ? {
                      ...t,
                      status: row.status,
                      departureTime: row.departure_time ?? t.departureTime,
                      arrivalTime: row.arrival_time ?? t.arrivalTime,
                      emptySeats:
                        row.empty_seats != null
                          ? Number(row.empty_seats)
                          : t.emptySeats,
                      totalSeats:
                        row.total_seats != null
                          ? Number(row.total_seats)
                          : t.totalSeats,
                      price:
                        row.price != null ? Number(row.price) : t.price,
                    }
                  : t,
              ),
            );
            if (row.empty_seats != null) {
              setEmptySeats((prev) => ({
                ...prev,
                [row.id]: Number(row.empty_seats) || 0,
              }));
            }
          }
          if (payload.eventType === "DELETE" && oldMatches) {
            setTrips((prev) => prev.filter((t) => t.id !== oldRow.id));
          }
        },
      )
      .subscribe();
    return () => {
      sb.removeChannel(chBookings);
      sb.removeChannel(chTrips);
    };
  }, [agentBranchId, agentBranch, scheduleRevenueRefresh]);

  const currentStationKey = cleanStationName(agentBranch);

  const verifiedBookings = manifestBookings.filter(isVerifiedDigitalBooking);
  const isTripDeparted = (trip: Trip) =>
    hasTripDeparted((trip as any).date, trip.departureTime);
  const displayTripStatus = (trip: Trip) => {
    if (trip.status === "delayed") return "delayed";
    if (trip.status === "cancelled") return "cancelled";
    if (trip.status === "departed" || trip.status === "arrived")
      return trip.status;
    return isTripDeparted(trip) ? "departed" : "pending";
  };

  // Threshold-based batching: notify agent at 5 pending, or at 5min if 1-4 still pending (no spam per-tx)
  const batchNotifRef = useRef<{
    lastCount: number;
    timer: ReturnType<typeof setTimeout> | null;
    lastBatchAt: number;
  }>({ lastCount: 0, timer: null, lastBatchAt: 0 });

  useEffect(() => {
    const pending = bookings.filter(
      (b) =>
        b.status === "pending" ||
        b.status === "payment_submitted" ||
        (b as any).payment_status === "submitted",
    ).length;

    const ref = batchNotifRef.current;

    // Trigger immediate batch alert if we cross into 5+ pending from a lower number
    if (pending >= 5 && ref.lastCount < 5) {
      ref.lastCount = 5; // Lock it to 5 so it cleanly resets only when it drops below 5
      ref.lastBatchAt = Date.now();
      if (ref.timer) {
        clearTimeout(ref.timer);
        ref.timer = null;
      }
      supabase.auth.getSession().then(async ({ data }) => {
        const uid = data?.session?.user?.id;
        if (!uid) return;
        const { supabase: sb } = await import("@/lib/supabase");
        await sb.from("notifications").insert({
          user_id: uid,
          title: "MoMo queue — 5 pending",
          message: `You have ${pending} unconfirmed MoMo payments awaiting verification.`,
          type: "reminder",
        } as any);
      });
      return;
    }

    // Handle 1 to 4 pending items with a 5-minute debounce timer
    if (pending > 0 && pending < 5) {
      ref.lastCount = pending;
      if (ref.timer) clearTimeout(ref.timer);

      ref.timer = setTimeout(
        () => {
          if (Date.now() - ref.lastBatchAt < 4 * 60 * 1000) return;
          ref.lastBatchAt = Date.now();
          supabase.auth.getSession().then(async ({ data }) => {
            const uid = data?.session?.user?.id;
            if (!uid) return;
            const { supabase: sb } = await import("@/lib/supabase");
            await sb.from("notifications").insert({
              user_id: uid,
              title: "Pending MoMo reminder",
              message: `You have ${pending} pending payment(s) waiting ≥5 min — please verify.`,
              type: "reminder",
            } as any);
          });
        },
        5 * 60 * 1000,
      );

      return () => {
        if (ref.timer) {
          clearTimeout(ref.timer);
          ref.timer = null;
        }
      };
    }

    // Reset completely if there are no pending bookings
    if (pending === 0) {
      if (ref.timer) {
        clearTimeout(ref.timer);
        ref.timer = null;
      }
      ref.lastCount = 0;
    }
  }, [bookings]);
  const stationIncoming: ManifestTrip[] = trips
    .filter((t) => cleanStationName(t.to || "").includes(currentStationKey))
    .map((t, idx) => ({
      id: `inc-${t.id || idx}`,
      tripId: t.id,
      busPlate: t.plateNumber || "RAC 112D",
      driverName: t.driverName || "Station Driver",
      from: t.from,
      to: getBranchName(agentBranch),
      time: t.arrivalTime || t.departureTime,
      capacity: t.totalSeats || 29,
      price: t.price || 0,
      urugendoPassengers: verifiedBookings.filter(
        (b) => bookingTripId(b) === t.id,
      ).length,
      status: t.status || "In Transit",
    }));
  const stationOutgoing: ManifestTrip[] = trips
    .filter((t) => cleanStationName(t.from || "").includes(currentStationKey))
    .map((t, idx) => ({
      id: `out-${t.id || idx}`,
      tripId: t.id,
      busPlate: t.plateNumber || "RAD 882D",
      driverName: t.driverName || "Station Driver",
      from: getBranchName(agentBranch),
      to: t.to,
      time: t.departureTime,
      capacity: t.totalSeats || 29,
      price: t.price || 0,
      urugendoPassengers: verifiedBookings.filter(
        (b) => bookingTripId(b) === t.id,
      ).length,
      status: displayTripStatus(t),
    }));

  const handleSaveEmptySeats = async (tripId: string) => {
    const value = emptySeats[tripId] ?? 0;
    const saved = await updateTripEmptySeats(tripId, value);
    if (!saved) return;
    setTrips((prev) =>
      prev.map((t) => (t.id === tripId ? { ...t, emptySeats: value } : t)),
    );
    if (agentBranchId) {
      const count = bookings.filter(isVerifiedDigitalBooking).length;
      setTodayRevenueData({ passengers: count, revenue: 0, urugendoPassengers: count, urugendoRevenue: 0, paperPassengers: 0, paperRevenue: 0 });
    }
    setSavedFeedback(tripId);
    setTimeout(() => setSavedFeedback(null), 2500);
  };

  const exportStyledExcelReport = () => {
    const branchName = getBranchName(agentBranch);
    const isIncoming = manifestSubTab === "incoming";
    const activeList = isIncoming ? stationIncoming : stationOutgoing;

    const tableHeaders = isIncoming
      ? [
          "State",
          "Bus Plate",
          "Driver Name",
          "From",
          "Destination",
          "ETA",
          "Capacity",
          "Urugendo App Pass",
          "Paper Tickets",
          "Status",
        ]
      : [
          "State",
          "Bus Plate",
          "Driver Name",
          "From",
          "To",
          "Departure Time",
          "Capacity",
          "Urugendo App Pass",
          "Empty Seats",
          "Paper Tickets",
          "Total Onboard",
          "Status",
        ];

    const tableRows = isIncoming
      ? activeList
          .map((trip, idx) => {
            const sourceTrip = trips.find((t) => t.id === trip.tripId);
            const paperTickets = computePaperPassengers(
              trip.capacity,
              emptySeats[trip.tripId] ?? 0,
              trip.urugendoPassengers,
              sourceTrip ? isTripDeparted(sourceTrip) : true,
            );
            const bg = idx % 2 === 0 ? "#FFFFFF" : "#F8FAFC";
            return `
            <Row ss:Height="22" style="background-color: ${bg}; font-size: 11px;">
              <Cell style="background-color: #ECFDF5; color: #059669; font-weight: bold; text-align: center;"><Data ss:Type="String">INCOMING</Data></Cell>
              <Cell style="font-weight: bold;"><Data ss:Type="String">${trip.busPlate}</Data></Cell>
              <Cell><Data ss:Type="String">${trip.driverName}</Data></Cell>
              <Cell><Data ss:Type="String">${trip.from}</Data></Cell>
              <Cell><Data ss:Type="String">${branchName}</Data></Cell>
              <Cell style="font-weight: bold; color: #00B14F;"><Data ss:Type="String">${trip.time}</Data></Cell>
              <Cell style="text-align: center;"><Data ss:Type="Number">${trip.capacity}</Data></Cell>
              <Cell style="text-align: center; font-weight: bold; color: #00B14F;"><Data ss:Type="Number">${trip.urugendoPassengers}</Data></Cell>
              <Cell style="text-align: center;"><Data ss:Type="Number">${paperTickets}</Data></Cell>
              <Cell style="text-align: center;"><Data ss:Type="String">${trip.status}</Data></Cell>
            </Row>`;
          })
          .join("")
      : activeList
          .map((trip, idx) => {
            const empty = emptySeats[trip.tripId] ?? 0;
            const sourceTrip = trips.find((t) => t.id === trip.tripId);
            const paperTickets = computePaperPassengers(
              trip.capacity,
              empty,
              trip.urugendoPassengers,
              sourceTrip ? isTripDeparted(sourceTrip) : trip.status !== "pending",
            );
            const totalOnboard = trip.urugendoPassengers + paperTickets;
            const bg = idx % 2 === 0 ? "#FFFFFF" : "#F8FAFC";
            const stateLabel =
              (trip as any).status === "pending" ? "PENDING" : "DEPARTED";
            const stateBg =
              (trip as any).status === "pending" ? "#ECFDF5" : "#FEF2F2";
            const stateFg =
              (trip as any).status === "pending" ? "#059669" : "#DC2626";
            return `
            <Row ss:Height="22" style="background-color: ${bg}; font-size: 11px;">
              <Cell style="background-color: ${stateBg}; color: ${stateFg}; font-weight: bold; text-align: center;"><Data ss:Type="String">${stateLabel}</Data></Cell>
              <Cell style="font-weight: bold;"><Data ss:Type="String">${trip.busPlate}</Data></Cell>
              <Cell><Data ss:Type="String">${trip.driverName}</Data></Cell>
              <Cell><Data ss:Type="String">${branchName}</Data></Cell>
              <Cell><Data ss:Type="String">${trip.to}</Data></Cell>
              <Cell style="font-weight: bold;"><Data ss:Type="String">${trip.time}</Data></Cell>
              <Cell style="text-align: center;"><Data ss:Type="Number">${trip.capacity}</Data></Cell>
              <Cell style="text-align: center; font-weight: bold; color: #00B14F;"><Data ss:Type="Number">${trip.urugendoPassengers}</Data></Cell>
              <Cell style="text-align: center; color: #D97706; font-weight: bold;"><Data ss:Type="Number">${empty}</Data></Cell>
              <Cell style="text-align: center;"><Data ss:Type="Number">${paperTickets}</Data></Cell>
              <Cell style="text-align: center; font-weight: bold;"><Data ss:Type="String">${totalOnboard}/${trip.capacity}</Data></Cell>
              <Cell style="text-align: center;"><Data ss:Type="String">${trip.status}</Data></Cell>
            </Row>`;
          })
          .join("");

    const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
      <?mso-application progid="Excel.Sheet"?>
      <Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
        xmlns:o="urn:schemas-microsoft-com:office:office"
        xmlns:x="urn:schemas-microsoft-com:office:excel"
        xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
        xmlns:html="http://www.w3.org/TR/REC-html40">
        <Styles>
          <Style ss:ID="Header">
            <Font ss:FontName="Segoe UI" ss:Size="11" ss:Color="#FFFFFF" ss:Bold="1"/>
            <Interior ss:Color="#00B14F" ss:Pattern="Solid"/>
            <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
          </Style>
        </Styles>
        <Worksheet ss:Name="Manifest Report">
          <Table ss:ExpandedColumnCount="${tableHeaders.length}" ss:FullColumns="1" ss:FullRows="1" ss:DefaultColumnWidth="110" ss:DefaultRowHeight="20">
            <Row ss:Height="26">
              <Cell ss:StyleID="Header" ss:MergeAcross="${tableHeaders.length - 1}">
                <Data ss:Type="String">BUS OPERATOR — STATION MANIFEST (${manifestSubTab.toUpperCase()})</Data>
              </Cell>
            </Row>
            <Row ss:Height="18">
              <Cell><Data ss:Type="String">Branch: ${branchName} | Generated: ${new Date().toLocaleString()}</Data></Cell>
            </Row>
            <Row ss:Height="24">
              ${tableHeaders
                .map(
                  (header) =>
                    `<Cell ss:StyleID="Header"><Data ss:Type="String">${header}</Data></Cell>`,
                )
                .join("")}
            </Row>
            ${tableRows}
          </Table>
        </Worksheet>
      </Workbook>`;

    const blob = new Blob([xmlContent], { type: "application/vnd.ms-excel" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute(
      "download",
      `manifest-${manifestSubTab}-${branchName.toLowerCase()}-${new Date()
        .toISOString()
        .slice(0, 10)}.xls`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // The queue is sourced only from this logged-in agent's departure branch.
  // fetchBookingsByBranch and the realtime subscription are branch-scoped too;
  // this extra FK check prevents a stale/mixed booking from appearing here.
  const pendingMoMoPayments: PendingMoMoPayment[] = bookings
    .filter((booking) =>
      Boolean(agentBranchId) &&
      booking.branchId === agentBranchId &&
      booking.payment_status === "submitted" &&
      booking.status !== "cancelled" &&
      booking.status !== "rejected"
    )
    .map((b) => {
      const tripObj = b.trip && typeof b.trip === "object" ? b.trip : null;
      const from = String(tripObj?.from || agentBranch || "Branch");
      const to = String(tripObj?.to || "Destination");
      const code = (place: string) => {
        const normalized = place.trim().toLowerCase();
        const known: Record<string, string> = {
          musanze: "MSZ", kigali: "KGL", rubavu: "RUB",
          huye: "HYE", nyagatare: "NYA", rusizi: "RSZ",
          karere: "KRE", muhanga: "MHG", nyanza: "NYZ",
        };
        return known[normalized] || place.replace(/[^a-z]/gi, "").slice(0, 3).toUpperCase() || "LOC";
      };

      return {
        id: b.id,
        momoName: b.momoName || b.momoAccountName || "",
        momoNumber: b.momoNumber || b.momoPhoneNumber || b.passengerPhone || "—",
        passengerName: b.passengerName || "Passenger",
        tripRoute: `${from} → ${to}`,
        tripShortcut: `${code(from)}–${code(to)}`,
        totalAmount: Number(b.totalAmount || 0),
        currency: String(tripObj?.currency || "RWF"),
        date: b.createdAt || "",
        status: "pending",
        shortCode: b.shortCode || b.id.substring(0, 6).toUpperCase(),
      };
    });
  const activeBookings = bookings.filter((b) => b.status !== "cancelled");
  const todayOnlineBookingCount = bookings.filter((booking) => {
    const createdDate = booking.createdAt ? new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(new Date(booking.createdAt)) : "";
    return createdDate === getRwandaToday() && !["cancelled", "rejected"].includes(String(booking.status || "").toLowerCase());
  }).length;
  // Phase 1: dashboard metrics count verified Urugendo bookings only.
  // todayRevenueData is loaded in loadDashboardData — falls back to 0 when
  // the query returns no rows (real zero, not a placeholder).
  const stats = {
    todayBookings: todayRevenueData.passengers,
    todayRevenue: todayRevenueData.revenue,
    digitalBookings: todayRevenueData.urugendoPassengers ?? 0,
    digitalRevenue: todayRevenueData.urugendoRevenue ?? 0,
    paperBookings: todayRevenueData.paperPassengers ?? 0,
    paperRevenue: todayRevenueData.paperRevenue ?? 0,
    totalBuses: new Set(trips.map((t) => t.plateNumber || t.id).filter(Boolean))
      .size,
    activeRoutes: new Set(
      trips.map(
        (t) =>
          `${cleanStationName(t.from || "")}-${cleanStationName(t.to || "")}`,
      ),
    ).size,
  };

  const [verifySuggestions, setVerifySuggestions] = useState<ExtendedBooking[]>(
    [],
  );
  const [verifyFocused, setVerifyFocused] = useState(false);
  const verifyWrapRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (
        verifyWrapRef.current &&
        !verifyWrapRef.current.contains(e.target as Node)
      ) {
        setVerifyFocused(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  useEffect(() => {
    const q = searchSeat.trim().toLowerCase();
    if (!q) {
      setVerifySuggestions([]);
      return;
    }
    const hits = bookings
      .filter((b) => {
        const hay = [
          b.momoName,
          b.momoNumber,
          b.momoAccountName as any,
          b.momoPhoneNumber as any,
          b.passengerName,
          b.passengerPhone,
          b.shortCode,
          (b as any).seat,
          b.seatNumber,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
    setVerifySuggestions(hits);
  }, [searchSeat, bookings]);

  const handleVerifySearch = async (override?: string) => {
    const raw = (override ?? searchSeat).trim();
    if (!raw) {
      setVerifyResult(null);
      setVerifyMatches([]);
      return;
    }
    setVerifying(true);
    setVerifyResult(null);
    setVerifyMatches([]);
    setVerifyFocused(false);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Your agent session has expired. Please sign in again.");
      const response = await fetch("/api/agency/scan-ticket", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "search", query: raw }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Tickets could not be searched.");
      const matches: ExtendedBooking[] = (result.bookings || []).map((row: any) => ({
        id: row.id,
        shortCode: row.booking_code || row.short_code || "",
        status: row.status,
        payment_status: row.payment_status,
        passengerName: row.passenger_name || "Passenger",
        passengerPhone: row.passenger_phone || "",
        momoName: row.momo_name || "",
        momoNumber: row.momo_number || "",
        seatNumber: row.seat_label || "",
        seat: row.seat_label || "",
        branchId: row.branch_id,
        totalAmount: Number(row.fare_amount ?? row.total_amount ?? 0),
        createdAt: row.created_at,
        trip: row.trip ? {
          id: row.trip.id,
          from: row.trip.route_from,
          to: row.trip.route_to,
          departureTime: row.trip.departure_time,
          date: row.trip.travel_date,
          operator: row.trip.operator?.name || "",
        } : undefined,
      }));
      setVerifyMatches(matches);
      setVerifyResult(matches.length ? { found: true, booking: matches[0] } : { found: false });
    } catch (error) {
      setVerifyResult({ found: false });
      setScanError(error instanceof Error ? error.message : "Tickets could not be searched.");
    } finally {
      setVerifying(false);
    }
  };

  const handleScanQrCode = async (rawValue: string) => {
    if (scanInProgressRef.current || scannerOutcomeRef.current !== "idle") return;
    scanInProgressRef.current = true;
    setVerifying(true);
    setScanError("");
    try {
      let code = rawValue.trim();
      try {
        const parsed = JSON.parse(code);
        if (parsed && typeof parsed === "object") code = String(parsed.code || parsed.bookingCode || parsed.shortCode || "");
      } catch {}
      if (!code) throw new Error("This QR code does not contain a Urugendo booking code.");

      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Your agent session has expired. Please sign in again.");

      const response = await fetch("/api/agency/scan-ticket", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Ticket could not be verified.");

      const row = result.booking;
      const mapped: ExtendedBooking = {
        id: row.id,
        shortCode: row.booking_code || row.short_code || code,
        status: row.status,
        payment_status: row.payment_status,
        passengerName: row.passenger_name,
        passengerPhone: row.passenger_phone,
        seatNumber: row.seat_label,
        branchId: row.branch_id,
        trip: row.trip ? { id: row.trip.id, from: row.trip.route_from, to: row.trip.route_to } : undefined,
      };
      setBookings((previous) => previous.map((item) => item.id === mapped.id ? { ...item, ...mapped } : item));
      setVerifyResult({ found: true, booking: mapped });
      setVerifyMatches([mapped]);
      setSearchSeat(code);
      setScanMessage("Ticket verified for this branch and marked as used.");
      scannerOutcomeRef.current = "valid";
      setScannerOutcome("valid");
    } catch (error) {
      scannerOutcomeRef.current = "invalid";
      setScannerOutcome("invalid");
      setScanError(error instanceof Error ? error.message : "Unable to scan this ticket.");
    } finally {
      setVerifying(false);
      scanInProgressRef.current = false;
    }
  };

  useEffect(() => {
    if (!scannerOpen) return;
    let active = true;
    let stream: MediaStream | null = null;
    let frame = 0;
    let detecting = false;
    let lastScanAt = 0;

    const startScanner = async () => {
      try {
        setScanError("");
        if (!window.isSecureContext) {
          throw new Error("Camera access requires a secure connection. Open Urugendo over HTTPS.");
        }
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("This browser cannot open the camera. Open the installed Urugendo PWA in Chrome and allow camera access.");
        }

        const Detector = (window as any).BarcodeDetector;
        if (!Detector) {
          throw new Error("QR scanning is not available in this browser. Open Urugendo in the latest Chrome browser or use the booking-code search.");
        }
        const supportedFormats = typeof Detector.getSupportedFormats === "function"
          ? await Detector.getSupportedFormats()
          : ["qr_code"];
        if (!supportedFormats.includes("qr_code")) {
          throw new Error("This browser does not support QR scanning. Please use the booking-code search.");
        }

        const detector = new Detector({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });

        if (!active || !scannerVideoRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        const video = scannerVideoRef.current;
        video.setAttribute("playsinline", "true");
        video.muted = true;
        video.srcObject = stream;
        await video.play();

        const scanFrame = async (timestamp: number) => {
          if (!active) return;
          if (timestamp - lastScanAt >= 110 && !detecting && scannerOutcomeRef.current === "idle" && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
            lastScanAt = timestamp;
            detecting = true;
            try {
              const codes = await detector.detect(video);
              const value = codes?.find((code: { rawValue?: string }) => code.rawValue)?.rawValue;
              if (value && active && scannerOutcomeRef.current === "idle") {
                await handleScanQrCode(value);
              }
            } catch (error) {
              console.warn("[Urugendo scanner] QR frame could not be decoded:", error);
            } finally {
              detecting = false;
            }
          }
          if (active && scannerOutcomeRef.current === "idle") {
            frame = requestAnimationFrame(scanFrame);
          }
        };
        frame = requestAnimationFrame(scanFrame);
      } catch (error) {
        if (active) {
          const message = error instanceof Error ? error.message : "Could not start the camera.";
          const cameraError = error as DOMException;
          if (cameraError?.name === "NotAllowedError" || cameraError?.name === "PermissionDeniedError") {
            setScanError("Camera permission is blocked. Allow camera access for Urugendo in your browser or phone settings, then reopen the scanner.");
          } else if (cameraError?.name === "NotFoundError") {
            setScanError("No camera was found on this device.");
          } else if (cameraError?.name === "NotReadableError") {
            setScanError("The camera is already being used by another app. Close it and try again.");
          } else {
            setScanError(message);
          }
        }
      }
    };

    void startScanner();
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      if (scannerVideoRef.current) {
        scannerVideoRef.current.pause();
        scannerVideoRef.current.srcObject = null;
      }
    };
  }, [scannerOpen]);


  const handleConfirmMoMoPayment = async (bookingId: string) => {
    if (approvingPaymentId) return;
    setApprovingPaymentId(bookingId);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Your agent session has expired. Please sign in again.");

      const response = await fetch("/api/agency/verify-payment", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ bookingId }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.success !== true) {
        throw new Error([result?.error, result?.details].filter(Boolean).join(": ") || "Payment could not be verified. Please try again.");
      }

      // The API has already verified branch ownership and atomically changed
      // submitted -> verified/confirmed. Updating local state removes this row
      // from the pending list and lets the remaining rows animate upward.
      setApprovedPaymentId(bookingId);
      await new Promise((resolve) => setTimeout(resolve, 900));
      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? { ...b, status: "confirmed", payment_status: "verified" }
            : b,
        ),
      );

      // The privileged guest-checkout function creates the passenger's
      // notification using the booking's linked user_id. Do not try to write
      // into the passenger inbox from the agent's browser session.
      if (result.notificationStatus === "failed") {
        console.error("Ticket confirmed, but passenger notification could not be saved.");
      }

      setPaymentApprovalFeedback("Payment approved · Ticket confirmed");
      if (approvalToastTimer.current) clearTimeout(approvalToastTimer.current);
      approvalToastTimer.current = setTimeout(() => setPaymentApprovalFeedback(null), 3200);
    } catch (error) {
      setPaymentApprovalFeedback(error instanceof Error ? error.message : "Payment approval failed.");
      if (approvalToastTimer.current) clearTimeout(approvalToastTimer.current);
      approvalToastTimer.current = setTimeout(() => setPaymentApprovalFeedback(null), 4200);
    } finally {
      setApprovingPaymentId(null);
      setApprovedPaymentId(null);
    }
  };


  const handleMarkDelayed = async (tripId: string) => {
    const success = await updateTripStatus(tripId, "delayed" as any);
    if (success) {
      const targetTrip = trips.find((t) => t.id === tripId);
      const destination = targetTrip?.to || "Rubavu";
      setTrips((prev) =>
        prev.map((t) =>
          t.id === tripId ? { ...t, status: "delayed" as Trip["status"] } : t,
        ),
      );
      // Batch 4: write real DB-backed delay notifications to every passenger
      // booked on this trip, plus a confirmation to the agent themselves.
      const sent = await notifyPassengersOnTrip(tripId, {
        title: "⚠️ Trip Alert",
        message: `Your trip to ${destination} has been delayed for 15 minutes due to heavy rainfall on the road. We appreciate your patience!`,
        type: "delay",
      });
      // Confirmation to the agent: "your delay alert went out to N passengers".
      const { data: authData } = await supabase.auth.getSession();
      if (authData.session?.user) {
        await notifyUser({
          userId: authData.session.user.id,
          title: "Delay Alert Sent",
          message: `Delay notification sent to ${sent} passenger${sent === 1 ? "" : "s"} booked on the ${destination} trip.`,
          type: "general",
        });
      }
      // Local toast is NOT used — DB notification is real and shown on agency-notifications page
    }
  };

  const getStatusColor = (status: string) => {
    switch (status.toLowerCase()) {
      case "pending":
        return "bg-emerald-100 text-emerald-700 border-emerald-200";
      case "boarding":
        return "bg-green-100 text-green-700";
      case "scheduled":
        return "bg-blue-100 text-blue-700";
      case "departed":
        return "bg-red-50 text-red-700 border-red-200";
      case "arrived":
        return "bg-green-100 text-green-700";
      case "delayed":
        return "bg-orange-100 text-orange-700";
      default:
        return "bg-gray-100 text-gray-600";
    }
  };

  if (!sessionVerified || loading) {
    return (
      <div className="bg-surface-secondary pb-[88px] min-h-screen flex flex-col gap-3 items-center justify-center">
        <DualArc className="size-14 text-primary" />
        <p className="text-text-muted text-[13px] font-semibold">Loading station dashboard...</p>
      </div>
    );
  }

  return (
    <div className="bg-surface-secondary pb-[88px] min-h-screen font-sans relative">
      {/* Apple-designed Glassmorphism Pending Status Guard Modal */}
      <AnimatePresence>
        {agentStatus === "pending" && showApprovalModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/40 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white/90 backdrop-blur-xl border border-white/40 shadow-2xl rounded-3xl p-6 max-w-sm w-full text-center space-y-4"
            >
              <div className="w-16 h-16 bg-emerald-500/10 text-emerald-600 rounded-full flex items-center justify-center mx-auto animate-pulse">
                <Clock size={32} />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-slate-900">
                  Approval Pending
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Your account has been submitted to the agency management. Wait
                  for approval. You may exit the app; we&apos;ll notify you when
                  you&apos;re approved.
                </p>
              </div>
              <div className="pt-2 flex flex-col gap-2">
                <button
                  onClick={() => router.push("/")}
                  className="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-xl text-xs transition-all cursor-pointer"
                >
                  Exit to Home
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="bg-primary pt-[40px] px-5 pb-7 rounded-b-[32px] relative overflow-hidden print:hidden">
        <div className="absolute -top-20 -right-16 w-56 h-56 rounded-full bg-white/8" />
        <div className="absolute -bottom-12 -left-10 w-40 h-40 rounded-full bg-white/5" />
        <div className="relative flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center p-1.5 shadow-sm overflow-hidden">
              <img src="/urugendo-transparent-brand-logo.svg" alt="Urugendo" className="w-full h-full object-contain" />
            </div>
            <div>
              <h1 className="text-[22px] font-extrabold text-white tracking-tight">Urugendo<span className="text-accent">.</span></h1>
              <p className="text-[12px] text-white/75 font-medium">{agencyLabel || "Agency"} · {agentBranch}</p>
            </div>
          </div>
          <button onClick={() => router.push("/agency/agency-notifications")} className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center relative ring-1 ring-white/20 active:scale-90 transition-transform cursor-pointer" aria-label="Notifications">
            <Bell size={20} className="text-white" />
            {unreadCount > 0 && <span className="absolute top-1.5 right-1.5 min-w-2.5 h-2.5 rounded-full bg-accent border-2 border-primary" />}
          </button>
        </div>
        <div className="relative">
          <p className="text-[14px] text-white/70 mb-0.5">Welcome back</p>
          <h2 className="text-[28px] font-extrabold text-white tracking-tight">Your station, at a glance.</h2>
        </div>
      </div>

      <div className="px-4 -mt-5 relative z-10 space-y-4 print:hidden">
        <div className="bg-white rounded-[24px] p-3 border border-border shadow-card-lg">
          <div className="flex items-center gap-2">
            <div className="flex-1 relative">
              <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={searchSeat}
                onChange={(event) => { setSearchSeat(event.target.value); setScanMessage(""); setVerifyResult(null); setVerifyMatches([]); setScanError(""); }}
                onKeyDown={(event) => event.key === "Enter" && handleVerifySearch()}
                placeholder="Search name, phone or 4-digit ticket code"
                className="w-full h-12 pl-10 pr-3 rounded-2xl bg-surface-secondary border border-border text-[13px] text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/20"
                aria-label="Search booking code"
              />
            </div>
            <button onClick={() => handleVerifySearch()} disabled={verifying || !searchSeat.trim()} className="h-12 px-4 rounded-2xl bg-primary text-white text-[12px] font-bold disabled:opacity-50 active:scale-95 transition-transform">
              {verifying ? <Loader2 size={16} className="animate-spin" /> : "Search"}
            </button>
            <button onClick={() => { setScanError(""); scannerOutcomeRef.current = "idle"; setScannerOutcome("idle"); setScannerOpen(true); }} className="w-12 h-12 shrink-0 rounded-2xl bg-emerald-50 text-primary border border-emerald-100 flex items-center justify-center active:scale-95 transition-transform" aria-label="Scan passenger QR code">
              <ScanLine size={21} />
            </button>
          </div>
          {scanMessage && <p className="mt-2 px-1 text-[11px] font-semibold text-emerald-700">{scanMessage}</p>}
          {(verifyMatches.length > 0 || (verifyResult && !verifyResult.found)) && (
            <div className="mt-3 space-y-2">
              {verifyMatches.length > 0 ? verifyMatches.map((booking) => {
                const isUsed = booking.status === "boarded" || booking.status === "used";
                const isValid = booking.status === "confirmed" && booking.payment_status === "verified" && !isUsed;
                const tone = isValid ? "bg-emerald-50 border-emerald-200" : isUsed ? "bg-slate-100 border-slate-300" : "bg-amber-50 border-amber-200";
                const statusLabel = isUsed ? "Ticket already used" : isValid ? "Valid ticket · ready for boarding" : booking.payment_status === "submitted" ? "Payment awaiting approval" : "Not valid for boarding";
                return (
                  <div key={booking.id} className={`rounded-2xl border p-3 ${tone}`}>
                    {isValid && (
                      <div className="flex justify-center -mt-1 mb-2">
                        <img src="/Tick%20Market.svg" alt="Valid ticket" className="h-14 w-14 object-contain" />
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-slate-900 truncate">{booking.passengerName || "Passenger"}</p>
                        <p className="text-[11px] font-mono font-bold text-slate-700 mt-0.5">{booking.shortCode} · {booking.seatNumber || "Seat pending"}</p>
                        <p className="text-[11px] text-slate-600 mt-1">{booking.trip?.from || "Origin"} → {booking.trip?.to || "Destination"}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">{booking.trip?.date || "Date unavailable"} · {booking.trip?.departureTime || "--:--"} · {booking.passengerPhone || "No phone"}</p>
                        <p className={`text-[10px] font-extrabold uppercase mt-1 ${isValid ? "text-emerald-700" : isUsed ? "text-slate-700" : "text-amber-700"}`}>{statusLabel}</p>
                      </div>
                      <div className="text-right shrink-0">
                        {isValid ? <CheckCircle2 size={22} className="text-emerald-600 ml-auto" /> : isUsed ? <CheckCircle2 size={22} className="text-slate-600 ml-auto" /> : <AlertCircle size={22} className="text-amber-600 ml-auto" />}
                        <p className="text-[11px] font-bold text-slate-800 mt-2 tabular-nums">{Number(booking.totalAmount || 0).toLocaleString("en-RW")} RWF</p>
                      </div>
                    </div>
                  </div>
                );
              }) : (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3">
                  <p className="text-[12px] font-semibold text-rose-700">{scanError || "No ticket found for this passenger at your branch."}</p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="bg-gradient-to-r from-emerald-600 to-primary rounded-[24px] p-5 text-white shadow-sm">
          <p className="text-[12px] font-semibold text-white/75 uppercase tracking-wider">Today</p>
          <div className="mt-1 flex items-end justify-between gap-3">
            <div>
              <p className="text-[34px] leading-none font-extrabold tabular-nums">{todayOnlineBookingCount.toLocaleString()}</p>
              <p className="mt-2 text-[12px] font-semibold text-white/90">Total online bookings</p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center"><Ticket size={23} /></div>
          </div>
        </div>

        <section className="pb-5">
          <div className="flex items-center justify-between px-0.5 mb-3">
            <h3 className="text-[17px] font-extrabold tracking-tight text-text-primary">Pending payments</h3>
            <span className="text-[12px] font-semibold text-text-muted tabular-nums">
              {pendingMoMoPayments.length > 0 ? `${pendingMoMoPayments.length} to review` : "View all"}
            </span>
          </div>

          {pendingMoMoPayments.length === 0 ? (
            <div className="py-7 text-center">
              <p className="text-[13px] font-medium text-slate-500">No pending payments</p>
              <p className="mt-1 text-[11px] text-slate-400">New submissions from {agentBranch} will appear here.</p>
            </div>
          ) : (
            <div className="w-full">
              <AnimatePresence initial={false}>
                {pendingMoMoPayments.map((booking, index) => (
                  <motion.div
                    key={booking.id}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -12, height: 0, paddingTop: 0, paddingBottom: 0 }}
                    transition={{ layout: { type: "spring", stiffness: 460, damping: 38 }, opacity: { duration: 0.16 } }}
                    className={`relative flex items-center justify-between gap-2 py-[13px] pr-4 ${index < pendingMoMoPayments.length - 1 ? "border-b border-slate-200/80" : ""}`}
                  >
                    <div className="min-w-0 max-w-[43%]">
                      <p className="truncate text-[14px] leading-[18px] font-semibold tracking-[-0.02em] text-slate-900">{booking.passengerName}</p>
                      <p className="mt-[3px] truncate text-[12px] leading-[16px] font-normal text-slate-400">{booking.momoNumber}</p>
                    </div>
                    <div className="pointer-events-none absolute left-1/2 top-1/2 w-[42%] -translate-x-1/2 -translate-y-1/2 text-center">
                      <p className="truncate whitespace-nowrap text-[13px] leading-[18px] font-semibold tracking-[-0.02em] text-slate-900 tabular-nums">{booking.totalAmount.toLocaleString("en-RW")} {booking.currency}</p>
                      <p className="mt-[3px] text-[12px] leading-[16px] text-slate-400 font-mono">{booking.tripShortcut}</p>
                    </div>
                    <motion.button
                      type="button"
                      onClick={() => handleConfirmMoMoPayment(booking.id)}
                      disabled={Boolean(approvingPaymentId) || Boolean(approvedPaymentId)}
                      whileTap={{ scale: 0.88 }}
                      aria-label={`Approve payment for ${booking.passengerName}`}
                      className={`ml-auto h-[24px] w-[24px] shrink-0 rounded-full border flex items-center justify-center transition-all duration-200 ${approvedPaymentId === booking.id ? "border-transparent bg-transparent" : "border-[#202124] bg-transparent text-[#202124]"} disabled:opacity-70`}
                    >
                      {approvingPaymentId === booking.id ? (
                        <DualArc className="h-3 w-3 border-[1.5px] text-current" style={{ "--duration": "0.75s" } as React.CSSProperties} />
                      ) : approvedPaymentId === booking.id ? (
                        <motion.img
                          key={booking.id}
                          src="/Tick%20Market.svg"
                          alt="Payment confirmed"
                          initial={{ opacity: 0, scale: 0.55 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ type: "spring", stiffness: 420, damping: 20 }}
                          className="h-6 w-6 object-contain"
                        />
                      ) : null}
                    </motion.button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </section>
      </div>

      <AnimatePresence>
        {paymentApprovalFeedback && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className={`fixed bottom-[calc(env(safe-area-inset-bottom)+82px)] left-1/2 -translate-x-1/2 z-[120] flex items-center gap-2 rounded-full px-4 py-3 shadow-[0_10px_35px_rgba(15,23,42,0.18)] whitespace-nowrap ${paymentApprovalFeedback.startsWith("Payment approved") ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"}`}
            role="status"
            aria-live="polite"
          >
            <CheckCircle2 size={18} strokeWidth={2.7} />
            <span className="text-[12px] font-bold">{paymentApprovalFeedback}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {scannerOpen && (
        <div className="fixed inset-0 z-[100] bg-slate-950 text-white flex flex-col">
          <div className="flex items-center justify-between px-5 pt-[max(20px,env(safe-area-inset-top))] pb-4">
            <div>
              <p className="text-[11px] text-white/60 font-semibold uppercase tracking-wider">Ticket scanner</p>
              <h2 className="text-[20px] font-extrabold">Scan at {agentBranch}</h2>
            </div>
            <button onClick={() => { setScannerOpen(false); scannerOutcomeRef.current = "idle"; setScannerOutcome("idle"); }} className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center" aria-label="Close scanner"><X size={21} /></button>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center px-5 pb-10">
            <div className="relative w-full max-w-[560px] aspect-[16/10] min-h-[250px] max-h-[min(68vh,460px)] rounded-[28px] overflow-hidden border border-white/10 bg-black shadow-[0_0_0_999px_rgba(0,0,0,0.35)]">
              <video ref={scannerVideoRef} className="absolute inset-0 w-full h-full object-cover" playsInline muted />
              {verifying && <div className="absolute inset-0 bg-black/45 flex items-center justify-center"><DualArc className="h-10 w-10 border-[5px] text-white" /></div>}
              {scannerOutcome !== "idle" && (
                <div className={`absolute inset-x-4 bottom-4 rounded-xl px-3 py-2 text-center text-[12px] font-extrabold ${scannerOutcome === "valid" ? "bg-emerald-500 text-white" : "bg-rose-600 text-white"}`}>
                  {scannerOutcome === "valid" ? "VALID TICKET · CHECKED IN" : "TICKET NOT VALID"}
                </div>
              )}
            </div>
            {scannerOutcome === "valid" && verifyMatches[0] && (
              <div className="mt-4 w-full max-w-xl rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-center">
                <img src="/Tick%20Market.svg" alt="Ticket verified" className="mx-auto h-16 w-16 object-contain" />
                <p className="mt-1 text-[14px] font-extrabold text-emerald-300">{verifyMatches[0].passengerName || "Passenger"}</p>
                <p className="mt-1 text-[12px] font-semibold text-white/90">{verifyMatches[0].trip?.from || "Origin"} → {verifyMatches[0].trip?.to || "Destination"}</p>
                <p className="mt-1 text-[11px] text-white/65">Ticket {verifyMatches[0].shortCode || ""}{verifyMatches[0].seatNumber ? ` · Seat ${verifyMatches[0].seatNumber}` : ""}</p>
              </div>
            )}
            <p className="mt-5 text-[13px] font-semibold text-white/85 text-center">Keep the passenger&apos;s QR code anywhere in the camera view. It scans automatically.</p>
            <p className="mt-1 text-[11px] text-white/55 text-center">Only verified tickets for {agentBranch} can be checked in.</p>
            {scanError && <div className="mt-4 w-full max-w-xl bg-rose-500/15 border border-rose-400/30 text-rose-100 rounded-xl p-3 text-[12px]">{scanError}</div>}
            <button onClick={() => { setScannerOpen(false); scannerOutcomeRef.current = "idle"; setScannerOutcome("idle"); }} className="mt-6 w-full max-w-xl h-12 rounded-2xl bg-white text-slate-900 font-bold text-[13px]">{scannerOutcome === "idle" ? "Close scanner" : "Done"}</button>
          </div>
        </div>
      )}

    </div>
  );
}
