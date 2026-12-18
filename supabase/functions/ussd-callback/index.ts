import { createClient } from "https://esm.sh/@supabase/supabase-js@2.103.0";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Trip = {
  id: string;
  route_from: string;
  route_to: string;
  travel_date: string;
  departure_time: string | null;
  price: number | string;
  currency: string | null;
  total_seats: number;
  status: string;
  operator?: { name?: string } | null;
};

function ussd(text: string, status = 200) {
  return new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function kigaliNow() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kigali", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

function isUpcoming(trip: Trip, today: string, time: string) {
  if (trip.travel_date > today) return true;
  if (trip.travel_date < today) return false;
  const departure = String(trip.departure_time ?? "");
  return !/^([01]\\d|2[0-3]):[0-5]\\d/.test(departure) || departure.slice(0, 5) > time;
}

function short(value: unknown, max = 15) {
  const valueText = String(value ?? "").replace(/[\\r\\n]/g, " ").trim();
  return valueText.length > max ? valueText.slice(0, max - 1) + "…" : valueText;
}

function money(value: unknown, currency: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `${Math.round(amount).toLocaleString("en-US")} ${String(currency || "RWF")}` : "Fare unavailable";
}

async function getUpcomingTrips(): Promise<Trip[]> {
  if (!supabaseUrl || !serviceRoleKey) throw new Error("USSD database connection is not configured.");
  const { date, time } = kigaliNow();
  const { data, error } = await db.from("trips")
    .select("id,route_from,route_to,travel_date,departure_time,price,currency,total_seats,status,operator:operators(name)")
    .eq("status", "scheduled").gte("travel_date", date)
    .order("travel_date", { ascending: true }).order("departure_time", { ascending: true }).limit(100);
  if (error) {
    console.error("USSD trip lookup failed:", error.message);
    throw new Error("Could not load trips.");
  }
  return (data ?? []).filter((trip: Trip) => isUpcoming(trip, date, time));
}

function groupRoutes(trips: Trip[]) {
  const routes: Array<{ from: string; to: string }> = [];
  const seen = new Set<string>();
  for (const trip of trips) {
    const key = `${trip.route_from.toLowerCase()}::${trip.route_to.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      routes.push({ from: trip.route_from, to: trip.route_to });
    }
  }
  return routes;
}

async function checkTicket(reference: string) {
  if (!/^[a-z0-9-]{6,32}$/i.test(reference)) return null;
  const { data: byCode, error: codeError } = await db.from("bookings")
    .select("status,payment_status").eq("booking_code", reference.toUpperCase())
    .limit(1).maybeSingle();
  if (codeError) {
    console.error("USSD ticket lookup failed:", codeError.message);
    throw new Error("Could not check ticket.");
  }
  if (byCode) return byCode;
  const { data: byShortCode, error: shortError } = await db.from("bookings")
    .select("status,payment_status").eq("short_code", reference.toUpperCase())
    .limit(1).maybeSingle();
  if (shortError) {
    console.error("USSD short-code lookup failed:", shortError.message);
    throw new Error("Could not check ticket.");
  }
  return byShortCode;
}

async function handleUssd(text: string): Promise<string> {
  const parts = text === "" ? [] : text.split("*").map((part) => part.trim());

  if (parts.length === 0) return "CON Welcome to Urugendo\n1. Find trips\n2. Check ticket\n3. Help";

  if (parts[0] === "1" && parts.length === 1) {
    const routes = groupRoutes(await getUpcomingTrips()).slice(0, 5);
    if (!routes.length) return "END No upcoming trips are available. Please try again later.";
    return "CON Select route:\n" + routes.map((route, index) =>
      `${index + 1}. ${short(route.from, 13)} to ${short(route.to, 13)}`).join("\n");
  }

  if (parts[0] === "1" && parts.length === 2) {
    const routeIndex = Number(parts[1]) - 1;
    if (!Number.isInteger(routeIndex) || routeIndex < 0 || routeIndex > 4) return "END Invalid route selection.";
    const trips = await getUpcomingTrips();
    const route = groupRoutes(trips).slice(0, 5)[routeIndex];
    if (!route) return "END This route is no longer available.";
    const routeTrips = trips.filter((trip) =>
      trip.route_from.toLowerCase() === route.from.toLowerCase() &&
      trip.route_to.toLowerCase() === route.to.toLowerCase()).slice(0, 4);
    if (!routeTrips.length) return "END No upcoming departures for this route.";
    return "CON Select departure:\n" + routeTrips.map((trip, index) =>
      `${index + 1}. ${short(trip.departure_time, 5)} ${short(trip.operator?.name || "Agency", 9)} ${money(trip.price, trip.currency)}`).join("\n");
  }

  if (parts[0] === "1" && parts.length === 3) {
    const routeIndex = Number(parts[1]) - 1;
    const tripIndex = Number(parts[2]) - 1;
    if (!Number.isInteger(routeIndex) || routeIndex < 0 || routeIndex > 4 ||
        !Number.isInteger(tripIndex) || tripIndex < 0 || tripIndex > 3) return "END Invalid departure selection.";
    const trips = await getUpcomingTrips();
    const route = groupRoutes(trips).slice(0, 5)[routeIndex];
    if (!route) return "END This route is no longer available.";
    const routeTrips = trips.filter((trip) =>
      trip.route_from.toLowerCase() === route.from.toLowerCase() &&
      trip.route_to.toLowerCase() === route.to.toLowerCase()).slice(0, 4);
    const trip = routeTrips[tripIndex];
    if (!trip) return "END This departure is no longer available.";

    const { data: bookings, error } = await db.from("bookings")
      .select("passenger_count").eq("trip_id", trip.id)
      .not("status", "in", '("rejected","cancelled","expired","past")');
    if (error) {
      console.error("USSD availability check failed:", error.message);
      return "END Could not check seat availability. Please try again.";
    }
    const reserved = (bookings ?? []).reduce((sum: number, booking: { passenger_count: number | null }) =>
      sum + Math.max(1, Number(booking.passenger_count || 1)), 0);
    const available = Math.max(0, Number(trip.total_seats || 0) - reserved);
    return "END " + short(trip.route_from, 12) + " to " + short(trip.route_to, 12) +
      "\n" + trip.travel_date + " " + short(trip.departure_time, 5) +
      "\nFare: " + money(trip.price, trip.currency) +
      "\nSeats available: " + available +
      "\nBook via Urugendo app or agency.";
  }

  if (parts[0] === "2" && parts.length === 1) return "CON Enter your ticket reference:";
  if (parts[0] === "2" && parts.length === 2) {
    const booking = await checkTicket(parts[1]);
    if (!booking) return "END Ticket not found. Check the reference and try again.";
    const paid = ["verified", "success"].includes(String(booking.payment_status).toLowerCase());
    const confirmed = String(booking.status).toLowerCase() === "confirmed" && paid;
    return confirmed ? "END Ticket: CONFIRMED\nPayment: PAID" :
      "END Booking: " + short(booking.status, 14) + "\nPayment: " + short(booking.payment_status || "unknown", 14);
  }
  if (parts[0] === "3" && parts.length === 1) {
    return "END Urugendo helps you find trips and check ticket status. Contact your booking agency for assistance.";
  }
  return "END Invalid selection. Please dial again.";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.method === "GET") return ussd("Urugendo USSD callback is online.");
  if (req.method !== "POST") return ussd("END Method not allowed.", 405);

  try {
    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.includes("application/x-www-form-urlencoded") && !contentType.includes("multipart/form-data")) {
      return ussd("END Unsupported request format.", 415);
    }
    const form = await req.formData();
    const sessionId = String(form.get("sessionId") ?? "");
    const serviceCode = String(form.get("serviceCode") ?? "");
    const text = String(form.get("text") ?? "");
    if (text.length > 240 || sessionId.length > 128 || serviceCode.length > 40) return ussd("END Invalid USSD request.");
    return ussd(await handleUssd(text));
  } catch (error) {
    console.error("Urugendo USSD callback error:", error instanceof Error ? error.message : "Unknown error");
    return ussd("END Urugendo is temporarily unavailable. Please try again.");
  }
});
