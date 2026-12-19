import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const ticketFields = "id, booking_code, short_code, passenger_name, passenger_phone, momo_name, momo_number, seat_label, branch_id, status, payment_status, total_amount, fare_amount, booking_date, created_at, trip:trips(id, route_from, route_to, departure_time, travel_date, operator:operators(name))";

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
    if (!token) return NextResponse.json({ error: "Agent sign-in required." }, { status: 401 });

    const body = await request.json();
    const action = body?.action === "search" ? "search" : "scan";
    const rawCode = body?.code;
    const code = typeof rawCode === "string" ? rawCode.trim().toUpperCase() : "";
    const searchTerm = typeof body?.query === "string" ? body.query.trim().slice(0, 80) : "";

    if (action === "scan" && !/^[A-Z0-9-]{4,40}$/.test(code)) {
      return NextResponse.json({ error: "Enter a valid Urugendo booking code." }, { status: 400 });
    }
    if (action === "search" && searchTerm.length < 2) {
      return NextResponse.json({ error: "Enter at least 2 characters to search." }, { status: 400 });
    }

    const authClient = createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user?.email) {
      return NextResponse.json({ error: "Your agent session is invalid. Sign in again." }, { status: 401 });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: agent, error: agentError } = await admin
      .from("agency_agents")
      .select("id, user_id, status, is_approved, branch_id")
      .ilike("email", user.email)
      .maybeSingle();

    if (agentError || !agent || agent.status !== "approved" || agent.is_approved !== true || !agent.branch_id || (agent.user_id && agent.user_id !== user.id)) {
      return NextResponse.json({ error: "Only an approved branch agent can access tickets." }, { status: 403 });
    }

    if (action === "search") {
      const searchableFields = ["booking_code", "short_code", "passenger_name", "passenger_phone", "momo_name", "momo_number", "seat_label"];
      const searches = await Promise.all(searchableFields.map((field) =>
        admin.from("bookings")
          .select(ticketFields)
          .eq("branch_id", agent.branch_id)
          .ilike(field, `%${searchTerm}%`)
          .order("created_at", { ascending: false })
          .limit(15)
      ));
      const failed = searches.find((result) => result.error);
      if (failed?.error) {
        console.error("[agency/scan-ticket] branch search failed:", failed.error.message);
        return NextResponse.json({ error: "Tickets could not be searched right now." }, { status: 500 });
      }
      const unique = new Map<string, any>();
      for (const result of searches) {
        for (const row of result.data || []) unique.set(row.id, row);
      }
      const bookings = Array.from(unique.values())
        .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
        .slice(0, 30);
      return NextResponse.json({ success: true, bookings });
    }

    let query = admin.from("bookings").select(ticketFields).eq("booking_code", code);
    let { data: booking, error: bookingError } = await query.maybeSingle();
    if (!booking && !bookingError) {
      const fallback = await admin.from("bookings").select(ticketFields).eq("short_code", code).maybeSingle();
      booking = fallback.data;
      bookingError = fallback.error;
    }
    if (bookingError || !booking) return NextResponse.json({ error: "No ticket was found for that code." }, { status: 404 });
    if (booking.branch_id !== agent.branch_id) {
      return NextResponse.json({ error: "This ticket belongs to another branch. It has not been changed." }, { status: 403 });
    }
    if (booking.status === "boarded" || booking.status === "used") {
      return NextResponse.json({ error: "This ticket has already been scanned and used." }, { status: 409 });
    }
    if (booking.status !== "confirmed" || booking.payment_status !== "verified") {
      return NextResponse.json({ error: "This ticket is not active. Its payment must be approved first." }, { status: 409 });
    }

    const { data: updated, error: updateError } = await admin
      .from("bookings")
      .update({ status: "boarded" })
      .eq("id", booking.id)
      .eq("branch_id", agent.branch_id)
      .eq("status", "confirmed")
      .eq("payment_status", "verified")
      .select(ticketFields)
      .maybeSingle();

    if (updateError) {
      console.error("[agency/scan-ticket] update failed:", updateError.message);
      return NextResponse.json({ error: "The ticket could not be marked as used. Please try again." }, { status: 500 });
    }
    if (!updated) return NextResponse.json({ error: "This ticket has already changed or been scanned. Refresh and check its status." }, { status: 409 });

    return NextResponse.json({ success: true, booking: updated });
  } catch (error) {
    console.error("[agency/scan-ticket] unexpected error:", error);
    return NextResponse.json({ error: "Unable to verify this ticket right now." }, { status: 500 });
  }
}
