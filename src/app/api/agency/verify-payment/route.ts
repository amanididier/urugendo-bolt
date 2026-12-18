import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization");
    const token = authorization?.startsWith("Bearer ")
      ? authorization.slice(7)
      : null;
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authClient = createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(token);
    if (authError || !user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { bookingId } = await request.json();
    if (typeof bookingId !== "string" || !bookingId.trim()) {
      return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: agent, error: agentError } = await admin
      .from("agency_agents")
      .select("id, user_id, status, is_approved, branch_id")
      .eq("email", user.email)
      .maybeSingle();

    if (agentError || !agent || agent.status !== "approved" || agent.is_approved !== true || !agent.branch_id || (agent.user_id && agent.user_id !== user.id)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: booking, error: bookingError } = await admin
      .from("bookings")
      .select("id, payment_status, user_id, branch_id")
      .eq("id", bookingId)
      .maybeSingle();
    if (bookingError || !booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (booking.branch_id !== agent.branch_id) {
      return NextResponse.json({ error: "This booking belongs to another branch." }, { status: 403 });
    }
    if (booking.payment_status !== "submitted") {
      return NextResponse.json(
        { error: "Booking is not awaiting payment verification" },
        { status: 409 },
      );
    }

    const { data: confirmedRow, error: updateError } = await admin
      .from("bookings")
      .update({ payment_status: "verified", status: "confirmed" })
      .eq("id", bookingId)
      .eq("branch_id", agent.branch_id)
      .eq("payment_status", "submitted")
      .select("id")
      .maybeSingle();
    if (updateError) {
      return NextResponse.json({ error: "Payment verification failed" }, { status: 500 });
    }
    if (!confirmedRow) {
      return NextResponse.json({ error: "This booking has already been verified or is no longer awaiting verification." }, { status: 409 });
    }

    // Agent verification is the normal ticket-confirmation path. Send the SMS here.
    let confirmationSmsStatus = "pending";
    let confirmationSmsError: string | undefined;
    try {
      const { data: confirmedBooking, error: bookingLoadError } = await admin
        .from("bookings")
        .select("id, booking_code, short_code, passenger_name, passenger_phone, passenger_count, total_amount, fare_amount, confirmation_sms_status, trip:trips(route_from, route_to, travel_date, date, departure_time, currency, operator:operators(name))")
        .eq("id", bookingId)
        .maybeSingle();
      if (bookingLoadError || !confirmedBooking) throw new Error("Could not load the confirmed ticket details.");

      const username = process.env.AFRICASTALKING_USERNAME;
      const apiKey = process.env.AFRICASTALKING_API_KEY;
      const baseUrl = (process.env.AFRICASTALKING_BASE_URL || "https://api.sandbox.africastalking.com").replace(/\\/$/, "");
      const senderId = process.env.AFRICASTALKING_SENDER_ID;
      if (!username || !apiKey) throw new Error("Africa's Talking credentials are not configured on the application server.");

      const claim = await admin.from("bookings").update({
        confirmation_sms_status: "sending",
        confirmation_sms_error: null,
      }).eq("id", bookingId)
        .or("confirmation_sms_status.is.null,confirmation_sms_status.eq.failed")
        .select("id").maybeSingle();

      if (claim.error) throw new Error("Could not reserve the confirmation SMS send.");
      if (claim.data) {
        const trip: any = confirmedBooking.trip || {};
        const agency = trip.operator?.name || "Fasta";
        const ticketCode = confirmedBooking.booking_code || confirmedBooking.short_code || bookingId;
        const message = `${String(agency).toUpperCase()} - TICKET CONFIRMED\\nThank you for travelling with ${agency}!\\nTicket: ${ticketCode}.\\nPassenger: ${confirmedBooking.passenger_name || "Passenger"}.\\nRoute: ${trip.route_from || ""} to ${trip.route_to || ""}.\\nDate: ${trip.travel_date || trip.date || ""}.\\nDeparture: ${String(trip.departure_time || "").slice(0, 5)}.\\nPassengers: ${confirmedBooking.passenger_count || 1}.\\nAmount paid: ${confirmedBooking.total_amount ?? confirmedBooking.fare_amount ?? 0} ${trip.currency || "RWF"}.\\nPlease arrive early and keep this message for boarding. Enjoy your ride!`;
        const form = new URLSearchParams({ username, to: confirmedBooking.passenger_phone, message });
        if (senderId) form.set("from", senderId);
        const smsResponse = await fetch(`${baseUrl}/version1/messaging`, {
          method: "POST",
          headers: { apiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
          body: form.toString(),
        });
        const responseText = await smsResponse.text();
        if (!smsResponse.ok) throw new Error(`Africa's Talking SMS failed (${smsResponse.status}): ${responseText.slice(0, 300)}`);
        await admin.from("bookings").update({
          confirmation_sms_status: "sent",
          confirmation_sms_sent_at: new Date().toISOString(),
          confirmation_sms_error: null,
        }).eq("id", bookingId);
        confirmationSmsStatus = "sent";
      } else {
        confirmationSmsStatus = confirmedBooking.confirmation_sms_status || "sending";
      }
    } catch (smsError: any) {
      confirmationSmsStatus = "failed";
      confirmationSmsError = String(smsError?.message || "SMS delivery failed").slice(0, 500);
      await admin.from("bookings").update({
        confirmation_sms_status: "failed",
        confirmation_sms_error: confirmationSmsError,
      }).eq("id", bookingId);
      console.error("Agent-confirmed ticket SMS failed:", confirmationSmsError);
    }

    if (booking.user_id) {
      await admin.from("notifications").insert({
        user_id: booking.user_id,
        title: "Payment confirmed",
        message: "Your payment has been verified. Your ticket is ready.",
        type: "booking",
        action_url: "/tickets",
      });
    }

    return NextResponse.json({ success: true, confirmationSmsStatus, ...(confirmationSmsError ? { confirmationSmsError } : {}) });
  } catch {
    return NextResponse.json({ error: "Payment verification failed" }, { status: 500 });
  }
}
