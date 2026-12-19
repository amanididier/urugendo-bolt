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
  return /^([01]\d|2[0-3]):[0-5]\d/.test(departure) && departure.slice(0, 5) > time;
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
    .eq("status", "scheduled").eq("operator_id", "db4a09c6-8613-4d1d-8804-e38148c6e353").gte("travel_date", date)
    .order("travel_date", { ascending: true }).order("departure_time", { ascending: true }).limit(100);
  if (error) {
    console.error("USSD trip lookup failed:", error.message);
    throw new Error("Could not load trips.");
  }
  return (data ?? []).filter((trip: Trip) => isUpcoming(trip, date, time));
}

const ROUTES = [
  { from: "Kigali", to: "Musanze", label: "KGL to MSZ", fare: 3821 },
  { from: "Musanze", to: "Kigali", label: "MSZ to KGL", fare: 3821 },
  { from: "Kigali", to: "Rubavu", label: "KGL to RBV", fare: 4200 },
  { from: "Musanze", to: "Rubavu", label: "MSZ to RBV", fare: 3500 },
];
const DEPARTURE_TIMES = ["08:00", "09:00", "09:30", "10:00"];

function selectedRoute(index: number) {
  return Number.isInteger(index) && index >= 0 && index < ROUTES.length ? ROUTES[index] : null;
}

function routeTrips(trips: Trip[], routeIndex: number) {
  const route = selectedRoute(routeIndex);
  if (!route) return [];
  return trips.filter((trip) =>
    trip.route_from.toLowerCase() === route.from.toLowerCase() &&
    trip.route_to.toLowerCase() === route.to.toLowerCase() &&
    trip.operator?.name?.toLowerCase().includes("international")
  ).sort((a, b) => String(a.departure_time).localeCompare(String(b.departure_time)))
   .filter((trip) => DEPARTURE_TIMES.includes(String(trip.departure_time ?? "").slice(0, 5)))
   .slice(0, 4);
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
  if (parts.length === 0) return "CON Welcome to International Express\n1. Find trips\n2. Check ticket\n3. Help";
  if (parts[0] === "1" && parts.length === 1) {
    return "CON Select your route:\n" + ROUTES.map((route, index) => (index + 1) + ". " + route.label).join("\n");
  }
  if (parts[0] === "1" && parts.length === 2) {
    const routeIndex = Number(parts[1]) - 1;
    const route = selectedRoute(routeIndex);
    if (!route) return "END Invalid route selection.";
    const trips = routeTrips(await getUpcomingTrips(), routeIndex);
    if (!trips.length) return "END No International Express departures are available for this route.";
    return "CON " + route.label + " - Select departure:\n" + trips.map((trip, index) =>
      (index + 1) + ". " + String(trip.departure_time).slice(0, 5) + " - " + money(route.fare, "RWF")).join("\n");
  }
  if (parts[0] === "1" && parts.length === 3) {
    const routeIndex = Number(parts[1]) - 1;
    const departureIndex = Number(parts[2]) - 1;
    const route = selectedRoute(routeIndex);
    if (!route || !Number.isInteger(departureIndex) || departureIndex < 0 || departureIndex > 3) return "END Invalid departure selection.";
    const trips = routeTrips(await getUpcomingTrips(), routeIndex);
    const trip = trips[departureIndex];
    if (!trip) return "END This departure is no longer available.";
    return "CON DEMO PAYMENT ONLY\n" + route.label + " at " + String(trip.departure_time).slice(0, 5) +
      "\nFare: " + money(route.fare, "RWF") +
      "\nEnter any 4-digit DEMO PIN to simulate confirmation.\nDo NOT enter your real MoMo PIN.";
  }
  if (parts[0] === "1" && parts.length === 4) {
    const routeIndex = Number(parts[1]) - 1;
    const departureIndex = Number(parts[2]) - 1;
    const demoPin = parts[3];
    const route = selectedRoute(routeIndex);
    if (!route || !/^\d{4}$/.test(demoPin)) return "END Enter a 4-digit demo PIN. No real PIN is required.";
    const trips = routeTrips(await getUpcomingTrips(), routeIndex);
    const trip = trips[departureIndex];
    if (!trip) return "END This departure is no longer available.";
    return "END DEMO BOOKING SUCCESSFUL\nInternational Express\n" + route.label +
      "\nDeparture: " + String(trip.departure_time).slice(0, 5) +
      "\nFare: " + money(route.fare, "RWF") +
      "\nReference: INT-DEMO\nNo payment was collected. This is a test only.\nEnjoy your ride!";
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
  if (parts[0] === "3" && parts.length === 1) return "END International Express booking help. Contact your nearest International Express office.";
  return "END Invalid selection. Please dial again.";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.method === "GET") return ussd("International Express USSD callback is online.");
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
    console.error("International Express USSD callback error:", error instanceof Error ? error.message : "Unknown error");
    return ussd("END International Express is temporarily unavailable. Please try again.");
  }
});
