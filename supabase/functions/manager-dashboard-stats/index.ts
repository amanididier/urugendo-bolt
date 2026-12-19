import { createClient } from "https://esm.sh/@supabase/supabase-js@2.103.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};
const db = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { autoRefreshToken: false, persistSession: false } },
);

type Period = "today" | "weekly" | "monthly";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json();
    const sessionToken = String(body.sessionToken || "");
    if (!/^[a-f0-9]{64}$/i.test(sessionToken)) return json({ error: "Manager session required" }, 401);

    const tokenHash = await sha256(sessionToken);
    const now = new Date().toISOString();
    const { data: session, error: sessionError } = await db
      .from("agency_manager_sessions")
      .select("manager_id")
      .eq("token_hash", tokenHash)
      .is("revoked_at", null)
      .gt("expires_at", now)
      .maybeSingle();
    if (sessionError || !session) return json({ error: "Manager session expired. Please sign in again." }, 401);

    const { data: manager, error: managerError } = await db
      .from("agency_managers")
      .select("id, agency_name, is_active")
      .eq("id", session.manager_id)
      .maybeSingle();
    if (managerError || !manager || manager.is_active === false) {
      return json({ error: "Manager account is inactive" }, 403);
    }

    const period: Period = ["today", "weekly", "monthly"].includes(String(body.period))
      ? body.period as Period : "today";
    const { startDate, endDate } = getKigaliPeriodBounds(period, new Date());
    const start = new Date(`${startDate}T00:00:00+02:00`).toISOString();
    const end = new Date(`${endDate}T00:00:00+02:00`).toISOString();

    const { data: branches, error: branchesError } = await db
      .from("branches")
      .select("id, name, location")
      .ilike("agency_name", manager.agency_name || "");
    if (branchesError) throw branchesError;

    const branchRows = branches || [];
    const branchIds = branchRows.map((branch: any) => branch.id).filter(Boolean);
    if (!branchIds.length) {
      return json({
        agencyName: manager.agency_name, period, startDate, endDate,
        bookingCount: 0, verifiedBookingCount: 0, totals: emptyTotals(), branches: [],
      });
    }

    const { data: operator, error: operatorError } = await db
      .from("operators")
      .select("id")
      .ilike("name", manager.agency_name || "")
      .maybeSingle();
    if (operatorError) throw operatorError;
    const agencyId = operator?.id || null;

    const loadPages = async (makeQuery: (from: number, to: number) => any) => {
      const rows: any[] = [];
      let offset = 0;
      const pageSize = 1000;
      while (true) {
        const { data, error } = await makeQuery(offset, offset + pageSize - 1);
        if (error) throw error;
        rows.push(...(data || []));
        if (!data || data.length < pageSize) break;
        offset += pageSize;
      }
      return rows;
    };

    // Load trips only to resolve older bookings that predate branch_id on bookings.
    const [originTrips, assignedTrips] = await Promise.all([
      loadPages((from, to) => db.from("trips")
        .select("id, origin_branch_id, branch_id")
        .in("origin_branch_id", branchIds).range(from, to)),
      loadPages((from, to) => db.from("trips")
        .select("id, origin_branch_id, branch_id")
        .in("branch_id", branchIds).range(from, to)),
    ]);
    const tripById = new Map<string, any>();
    for (const trip of [...originTrips, ...assignedTrips]) if (trip?.id) tripById.set(trip.id, trip);
    const tripIds = [...tripById.keys()];

    // Query by agency, branch, and trip to include older records with incomplete
    // foreign keys, then deduplicate by booking ID before aggregating.
    const bookingQueries = [
      loadPages((from, to) => db.from("bookings")
        .select("id, branch_id, agency_id, trip_id, agency_branch, status, payment_status, passenger_count, fare_amount, total_amount, created_at")
        .gte("created_at", start).lt("created_at", end)
        .in("branch_id", branchIds).range(from, to)),
      ...(agencyId ? [loadPages((from, to) => db.from("bookings")
        .select("id, branch_id, agency_id, trip_id, agency_branch, status, payment_status, passenger_count, fare_amount, total_amount, created_at")
        .gte("created_at", start).lt("created_at", end)
        .eq("agency_id", agencyId).range(from, to))] : []),
      ...(tripIds.length ? [loadPages((from, to) => db.from("bookings")
        .select("id, branch_id, agency_id, trip_id, agency_branch, status, payment_status, passenger_count, fare_amount, total_amount, created_at")
        .gte("created_at", start).lt("created_at", end)
        .in("trip_id", tripIds).range(from, to))] : []),
    ];
    const bookingResults = await Promise.all(bookingQueries);
    const uniqueBookings = new Map<string, any>();
    for (const rows of bookingResults) {
      for (const booking of rows) if (booking?.id) uniqueBookings.set(booking.id, booking);
    }

    const branchIdSet = new Set(branchIds);
    const branchByName = new Map<string, string>();
    const branchStats = new Map<string, any>();
    for (const branch of branchRows) {
      branchStats.set(branch.id, {
        branchId: branch.id,
        name: branch.name,
        passengers: 0,
        revenue: 0,
        urugendoPassengers: 0,
        urugendoRevenue: 0,
        paperPassengers: 0,
        paperRevenue: 0,
        verifiedBookings: 0,
      });
      for (const name of [branch.name, branch.location]) {
        const normalized = normalizeBranchName(name);
        if (normalized && !branchByName.has(normalized)) branchByName.set(normalized, branch.id);
      }
    }

    let verifiedBookingCount = 0;
    for (const booking of uniqueBookings.values()) {
      let branchId = booking.branch_id && branchIdSet.has(booking.branch_id)
        ? booking.branch_id : null;
      if (!branchId && booking.trip_id) {
        const trip = tripById.get(booking.trip_id);
        const candidate = trip?.origin_branch_id || trip?.branch_id;
        if (candidate && branchIdSet.has(candidate)) branchId = candidate;
      }
      if (!branchId && booking.agency_branch) {
        branchId = branchByName.get(normalizeBranchName(booking.agency_branch)) || null;
      }

      const status = String(booking.status || "").toLowerCase();
      const paymentStatus = String(booking.payment_status || "").toLowerCase();
      const verified = paymentStatus === "verified" && status !== "cancelled" && status !== "rejected";
      if (!verified) continue;

      // Exclude bookings that cannot safely be attributed to one of this agency's branches.
      const stats = branchId ? branchStats.get(branchId) : null;
      if (!stats) continue;

      const passengers = Math.max(1, Number(booking.passenger_count) || 1);
      const revenue = Math.max(0, Number(booking.fare_amount) || Number(booking.total_amount) || 0);
      stats.passengers += passengers;
      stats.revenue += revenue;
      stats.urugendoPassengers += passengers;
      stats.urugendoRevenue += revenue;
      stats.verifiedBookings += 1;
      verifiedBookingCount += 1;
    }

    const branchStatsRows = [...branchStats.values()];
    const totals = branchStatsRows.reduce((sum, row) => ({
      passengers: sum.passengers + row.passengers,
      revenue: sum.revenue + row.revenue,
      urugendoPassengers: sum.urugendoPassengers + row.urugendoPassengers,
      urugendoRevenue: sum.urugendoRevenue + row.urugendoRevenue,
      paperPassengers: 0,
      paperRevenue: 0,
      verifiedBookings: sum.verifiedBookings + row.verifiedBookings,
    }), emptyTotals());

    return json({
      agencyName: manager.agency_name,
      period,
      startDate,
      endDate,
      bookingCount: uniqueBookings.size,
      verifiedBookingCount,
      totals,
      branches: branchStatsRows,
    });
  } catch (error: any) {
    console.error("manager-dashboard-stats failed:", error?.message || error);
    return json({ error: "Could not load agency dashboard data" }, 500);
  }
});

function emptyTotals() {
  return {
    passengers: 0, revenue: 0, urugendoPassengers: 0, urugendoRevenue: 0,
    paperPassengers: 0, paperRevenue: 0, verifiedBookings: 0,
  };
}
function normalizeBranchName(value: unknown) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}
function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
function getKigaliPeriodBounds(period: Period, now: Date) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(now);
  const [year, month, day] = today.split("-").map(Number);
  if (period === "weekly") {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const mondayOffset = (weekday + 6) % 7;
    const startDate = addDays(today, -mondayOffset);
    return { startDate, endDate: addDays(startDate, 7) };
  }
  if (period === "monthly") {
    const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
    const endDate = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    return { startDate, endDate };
  }
  return { startDate: today, endDate: addDays(today, 1) };
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
