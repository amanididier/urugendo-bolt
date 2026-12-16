import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
    if (!token) return NextResponse.json({ error: "Agent sign-in required." }, { status: 401 });

    const { code: rawCode } = await request.json();
    const code = typeof rawCode === "string" ? rawCode.trim().toUpperCase() : "";
    if (!/^[A-Z0-9-]{4,40}$/.test(code)) {
      return NextResponse.json({ error: "Enter a valid Urugendo booking code." }, { status: 400 });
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

    if (agentError || !agent || !(agent.status === "approved" || agent.is_approved === true) || !agent.branch_id || (agent.user_id && agent.user_id !== user.id)) {
      return NextResponse.json({ error: "Only an approved branch agent can scan tickets." }, { status: 403 });
    }

    let query = admin.from("bookings").select("id, booking_code, short_code, passenger_name, passenger_phone, seat_label, branch_id, status, payment_status, trip:trips(id, route_from, route_to)").eq("booking_code", code);
    let { data: booking, error: bookingError } = await query.maybeSingle();
    if (!booking && !bookingError) {
      const fallback = await admin.from("bookings").select("id, booking_code, short_code, passenger_name, passenger_phone, seat_label, branch_id, status, payment_status, trip:trips(id, route_from, route_to)").eq("short_code", code).maybeSingle();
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
      .select("id, booking_code, short_code, passenger_name, passenger_phone, seat_label, branch_id, status, payment_status, trip:trips(id, route_from, route_to)")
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
