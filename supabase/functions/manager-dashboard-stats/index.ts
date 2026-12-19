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

    const period = ["today", "monthly", "yearly", "custom"].includes(String(body.period))
      ? String(body.period) : "today";
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(new Date());
    const anchor = period === "custom" && /^\d{4}-\d{2}-\d{2}$/.test(String(body.customDate || ""))
      ? String(body.customDate) : today;
    const [year, month, day] = anchor.split("-").map(Number);
    let startDate = anchor;
    let endDate = addDays(anchor, 1);
    if (period === "monthly") {
      startDate = `${year}-${String(month).padStart(2, "0")}-01`;
      endDate = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    } else if (period === "yearly") {
      startDate = `${year}-01-01`;
      endDate = `${year + 1}-01-01`;
    }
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
      return json({ agencyName: manager.agency_name, bookingCount: 0, totals: emptyTotals(), branches: [] });
    }

    const { data: operator, error: operatorError } = await db
      .from("operators")
      .select("id")
      .ilike("name", manager.agency_name || "")
      .maybeSingle();
    if (operatorError) throw operatorError;
    const agencyId = operator?.id || null;

    const [originTripsResult, assignedTripsResult] = await Promise.all([
      db.from("trips").select("id, price, total_seats, empty_seats, travel_date, departure_time, status, origin_branch_id, branch_id")
        .in("origin_branch_id", branchIds),
      db.from("trips").select("id, price, total_seats, empty_seats, travel_date, departure_time, status, origin_branch_id, branch_id")
        .in("branch_id", branchIds),
    ]);
    if (originTripsResult.error) throw originTripsResult.error;
    if (assignedTripsResult.error) throw assignedTripsResult.error;
    const allTripsById = new Map<string, any>();
    for (const trip of [...(originTripsResult.data || []), ...(assignedTripsResult.data || [])]) {
      if (trip?.id) allTripsById.set(trip.id, trip);
    }
    const allTrips = [...allTripsById.values()];
    const allTripIds = allTrips.map((trip) => trip.id);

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

    const countQueries = [
      loadPages((from, to) => db.from("bookings")
        .select("id, branch_id, agency_id, trip_id, created_at")
        .gte("created_at", start).lt("created_at", end)
        .in("branch_id", branchIds).range(from, to)),
      ...(allTripIds.length ? [loadPages((from, to) => db.from("bookings")
        .select("id, branch_id, agency_id, trip_id, created_at")
        .gte("created_at", start).lt("created_at", end)
        .in("trip_id", allTripIds).range(from, to))] : []),
      ...(agencyId ? [loadPages((from, to) => db.from("bookings")
        .select("id, branch_id, agency_id, trip_id, created_at")
        .gte("created_at", start).lt("created_at", end)
        .eq("agency_id", agencyId).range(from, to))] : []),
    ];
    const countResults = await Promise.all(countQueries);
    const uniqueBookings = new Map<string, any>();
    for (const rows of countResults) for (const booking of rows) {
      if (booking?.id) uniqueBookings.set(booking.id, booking);
    }
    const branchIdSet = new Set(branchIds);
    const tripIdSet = new Set(allTripIds);
    const bookingCount = [...uniqueBookings.values()].filter((booking) =>
      (booking.branch_id && branchIdSet.has(booking.branch_id)) ||
      (booking.trip_id && tripIdSet.has(booking.trip_id)) ||
      (!booking.branch_id && !booking.trip_id && agencyId && booking.agency_id === agencyId)
    ).length;

    const selectedTrips = allTrips.filter((trip) =>
      trip.status !== "cancelled" && trip.travel_date >= startDate && trip.travel_date < endDate
    );
    const selectedTripIds = selectedTrips.map((trip) => trip.id);
    const chartBookings = selectedTripIds.length
      ? await loadPages((from, to) => db.from("bookings")
        .select("id, trip_id, status, payment_status, fare_amount, total_amount, passenger_count")
        .in("trip_id", selectedTripIds).range(from, to))
      : [];

    const digitalByTrip = new Map<string, { passengers: number; revenue: number }>();
    for (const booking of chartBookings) {
      const status = String(booking.status || "").toLowerCase();
      if (status === "cancelled" || status === "rejected") continue;
      const payment = String(booking.payment_status || "").toLowerCase();
      if (!(status === "confirmed" || status === "boarded" || payment === "verified")) continue;
      const previous = digitalByTrip.get(booking.trip_id) || { passengers: 0, revenue: 0 };
      previous.passengers += Math.max(1, Number(booking.passenger_count) || 1);
      previous.revenue += Number(booking.fare_amount) || Number(booking.total_amount) || 0;
      digitalByTrip.set(booking.trip_id, previous);
    }

    const branchStats = new Map<string, any>();
    for (const branch of branchRows) {
      branchStats.set(branch.id, {
        branchId: branch.id, name: branch.name, passengers: 0, revenue: 0,
        urugendoPassengers: 0, urugendoRevenue: 0, paperPassengers: 0, paperRevenue: 0,
      });
    }

    const nowDate = new Date();
    for (const trip of selectedTrips) {
      const branchId = trip.origin_branch_id || trip.branch_id;
      const stats = branchStats.get(branchId);
      if (!stats) continue;
      const digital = digitalByTrip.get(trip.id) || { passengers: 0, revenue: 0 };
      const departure = parseDeparture(trip.travel_date, trip.departure_time);
      const departed = !!departure && nowDate.getTime() >= departure.getTime();
      const paperPassengers = departed
        ? Math.max(0, (Number(trip.total_seats) || 0) - (Number(trip.empty_seats) || 0) - digital.passengers)
        : 0;
      const paperRevenue = paperPassengers * (Number(trip.price) || 0);
      stats.urugendoPassengers += digital.passengers;
      stats.urugendoRevenue += digital.revenue;
      stats.paperPassengers += paperPassengers;
      stats.paperRevenue += paperRevenue;
      stats.passengers += digital.passengers + paperPassengers;
      stats.revenue += digital.revenue + paperRevenue;
    }

    const branchStatsRows = [...branchStats.values()];
    const totals = branchStatsRows.reduce((sum, row) => ({
      passengers: sum.passengers + row.passengers,
      revenue: sum.revenue + row.revenue,
      urugendoPassengers: sum.urugendoPassengers + row.urugendoPassengers,
      urugendoRevenue: sum.urugendoRevenue + row.urugendoRevenue,
      paperPassengers: sum.paperPassengers + row.paperPassengers,
      paperRevenue: sum.paperRevenue + row.paperRevenue,
    }), emptyTotals());

    return json({
      agencyName: manager.agency_name,
      period,
      startDate,
      endDate,
      bookingCount,
      totals,
      branches: branchStatsRows,
    });
  } catch (error: any) {
    console.error("manager-dashboard-stats failed:", error?.message || error);
    return json({ error: "Could not load agency dashboard data" }, 500);
  }
});

function emptyTotals() {
  return { passengers: 0, revenue: 0, urugendoPassengers: 0, urugendoRevenue: 0, paperPassengers: 0, paperRevenue: 0 };
}
function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
function parseDeparture(date: string, time: string | null) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) return null;
  const raw = String(time || "00:00").trim();
  let hours = 0;
  let minutes = 0;
  const ampm = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  const hm = raw.match(/(\d{1,2}):(\d{2})/);
  if (ampm) {
    hours = Number(ampm[1]);
    minutes = Number(ampm[2]);
    if (ampm[3].toUpperCase() === "PM" && hours < 12) hours += 12;
    if (ampm[3].toUpperCase() === "AM" && hours === 12) hours = 0;
  } else if (hm) {
    hours = Number(hm[1]);
    minutes = Number(hm[2]);
  }
  return new Date(`${date}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00+02:00`);
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
