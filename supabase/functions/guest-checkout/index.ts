import { createClient } from "https://esm.sh/@supabase/supabase-js@2.103.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const TARGET_ENV = Deno.env.get("MTN_TARGET_ENV") || "sandbox";
const MTN_BASE = Deno.env.get("MTN_BASE_URL") || (TARGET_ENV === "sandbox" ? "https://sandbox.momodeveloper.mtn.com" : "");
const SUBSCRIPTION_KEY = Deno.env.get("MTN_COLLECTION_SUBSCRIPTION_KEY");
const API_USER_ID = Deno.env.get("MTN_API_USER_ID");
const API_KEY = Deno.env.get("MTN_API_KEY");
const AFRICASTALKING_BASE_URL = Deno.env.get("AFRICASTALKING_BASE_URL") || "https://api.africastalking.com";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST for guest checkout." }, 405);
  try {
    const url = new URL(req.url);
    const action = url.searchParams.get("action") || "initiate";
    const body = await req.json();
    if (action === "trips") return await listPublicTrips(body);
    if (action === "ticket") return await getGuestTicket(body, req);
    if (action === "status") return await getGuestPaymentStatus(body);
    if (action === "agent-verify-payment") {
      const authorization = req.headers.get("authorization") || "";
      const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
      if (!token) return json({ error: "Agent sign-in is required." }, 401);

      const { data: authData, error: authError } = await supabase.auth.getUser(token);
      const user = authData?.user;
      if (authError || !user?.email) return json({ error: "Your agent session is invalid. Please sign in again." }, 401);

      const bookingId = String(body.bookingId || "").trim();
      if (!bookingId) return json({ error: "bookingId is required." }, 400);

      let { data: agent, error: agentError } = await supabase.from("agency_agents")
        .select("id, user_id, status, is_approved, branch_id")
        .eq("user_id", user.id).maybeSingle();
      if (!agent && !agentError) {
        const fallback = await supabase.from("agency_agents")
          .select("id, user_id, status, is_approved, branch_id")
          .eq("email", user.email).maybeSingle();
        agent = fallback.data;
        agentError = fallback.error;
      }
      if (agentError || !agent || agent.status !== "approved" || agent.is_approved !== true || !agent.branch_id || (agent.user_id && agent.user_id !== user.id)) {
        console.error("Agent payment approval identity check failed:", agentError);
        return json({ error: "This account is not linked to an approved branch agent." }, 403);
      }

      const { data: booking, error: bookingError } = await supabase.from("bookings")
        .select("id, payment_status, status, user_id, branch_id")
        .eq("id", bookingId).maybeSingle();
      if (bookingError || !booking) return json({ error: "Booking not found." }, 404);
      if (booking.branch_id !== agent.branch_id) return json({ error: "This booking belongs to another branch." }, 403);

      const alreadyVerified = booking.payment_status === "verified" && booking.status === "confirmed";
      if (!alreadyVerified && booking.payment_status !== "submitted") {
        return json({ error: "This booking is not awaiting payment verification." }, 409);
      }

      if (!alreadyVerified) {
        const { data: updated, error: updateError } = await supabase.from("bookings")
          .update({ payment_status: "verified", status: "confirmed" })
          .eq("id", bookingId)
          .eq("branch_id", agent.branch_id)
          .eq("payment_status", "submitted")
          .select("id").maybeSingle();
        if (updateError) {
          console.error("Agent payment approval update failed:", updateError);
          return json({ error: "The payment record could not be updated. Please try again." }, 500);
        }
        if (!updated) {
          const { data: latest } = await supabase.from("bookings")
            .select("payment_status, status, branch_id").eq("id", bookingId).maybeSingle();
          if (latest?.branch_id !== agent.branch_id || latest?.payment_status !== "verified" || latest?.status !== "confirmed") {
            return json({ error: "The booking changed before approval completed. Refresh and try again." }, 409);
          }
        }
      }

      const { data: confirmedBooking, error: confirmedBookingError } = await supabase.from("bookings")
        .select("id, booking_code, short_code, passenger_name, passenger_phone, passenger_count, total_amount, confirmation_sms_status, status, payment_status, trip:trips(route_from,route_to,departure_time,travel_date,date,currency,operator:operators(name))")
        .eq("id", bookingId).maybeSingle();
      if (confirmedBookingError || !confirmedBooking) return json({ error: "Payment was verified, but the confirmed ticket could not be loaded." }, 500);

      await sendBookingConfirmationSms(confirmedBooking);

      // Create the passenger notification on the service-role client. The
      // agency browser session cannot safely write into another user's inbox.
      // Store booking_id so retries can be idempotent and the notification
      // always links back to the exact confirmed ticket.
      let notificationStatus: "sent" | "already_sent" | "not_available" | "failed" = "not_available";
      if (booking.user_id) {
        const { data: existingNotification, error: lookupNotificationError } = await supabase
          .from("notifications")
          .select("id")
          .eq("user_id", booking.user_id)
          .eq("booking_id", bookingId)
          .eq("type", "verification")
          .limit(1)
          .maybeSingle();

        if (lookupNotificationError) {
          console.error("Could not check existing payment notification:", lookupNotificationError.message);
          notificationStatus = "failed";
        } else if (existingNotification) {
          notificationStatus = "already_sent";
        } else {
          const { error: notificationError } = await supabase.from("notifications").insert({
            user_id: booking.user_id,
            booking_id: bookingId,
            title: "Payment verified · Ticket confirmed",
            message: "Your payment has been verified by the agency. Your ticket is now confirmed and ready for travel.",
            type: "verification",
            action_url: `/ticket/${bookingId}`,
            read: false,
          });
          if (notificationError) {
            console.error("Payment verification notification insert failed:", notificationError.message);
            notificationStatus = "failed";
          } else {
            notificationStatus = "sent";
          }
        }
      }

      const { data: smsState } = await supabase.from("bookings")
        .select("confirmation_sms_status, confirmation_sms_error").eq("id", bookingId).maybeSingle();
      return json({
        success: true,
        notificationStatus,
        confirmationSmsStatus: smsState?.confirmation_sms_status || "pending",
        ...(smsState?.confirmation_sms_error ? { confirmationSmsError: smsState.confirmation_sms_error } : {}),
      });
    }
    if (action === "agent-confirmed-sms") {
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
      const authorization = req.headers.get("authorization") || "";
      if (!serviceRoleKey || authorization !== `Bearer ${serviceRoleKey}`) return json({ error: "Unauthorized" }, 401);
      const bookingId = String(body.bookingId || "");
      if (!bookingId) return json({ error: "bookingId is required." }, 400);
      const { data: confirmedBooking, error: confirmedBookingError } = await supabase.from("bookings")
        .select("id, booking_code, short_code, passenger_name, passenger_phone, passenger_count, total_amount, confirmation_sms_status, status, payment_status, trip:trips(route_from,route_to,departure_time,travel_date,date,currency,operator:operators(name))")
        .eq("id", bookingId).maybeSingle();
      if (confirmedBookingError || !confirmedBooking) return json({ error: "Confirmed booking not found." }, 404);
      if (confirmedBooking.status !== "confirmed" || confirmedBooking.payment_status !== "verified") return json({ error: "Ticket must be confirmed and payment verified before sending SMS." }, 409);
      await sendBookingConfirmationSms(confirmedBooking);
      const { data: smsState } = await supabase.from("bookings")
        .select("confirmation_sms_status, confirmation_sms_error")
        .eq("id", bookingId).maybeSingle();
      return json({
        success: smsState?.confirmation_sms_status === "sent",
        confirmationSmsStatus: smsState?.confirmation_sms_status || "pending",
        ...(smsState?.confirmation_sms_error ? { confirmationSmsError: smsState.confirmation_sms_error } : {}),
      });
    }
    if (action !== "initiate") return json({ error: "Unknown checkout action." }, 400);
    return await initiateGuestCheckout(body, req);
  } catch (error: any) {
    console.error("guest-checkout error:", error?.message || error);
    return json({ error: error?.message || "Guest checkout failed." }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function normalizePhone(value: unknown) {
  const digits = String(value || "").replace(/\D/g, "");
  if (/^4673312345[0-9]$/.test(digits) || /^4673312346[0-4]$/.test(digits)) return digits;
  if (/^250[7-8]\d{8}$/.test(digits)) return digits;
  if (/^0[7-8]\d{8}$/.test(digits)) return "250" + digits.slice(1);
  if (/^[7-8]\d{8}$/.test(digits)) return "250" + digits;
  return null;
}
async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function mtnAccessToken() {
  if (!MTN_BASE) throw new Error("Set MTN_BASE_URL for non-sandbox MTN environments after MTN confirms your production endpoint.");
  if (!SUBSCRIPTION_KEY || !API_USER_ID || !API_KEY) throw new Error("MTN MoMo credentials are not configured on the server.");
  const response = await fetch(`${MTN_BASE}/collection/token/`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": SUBSCRIPTION_KEY,
      "X-Target-Environment": TARGET_ENV,
      Authorization: `Basic ${btoa(`${API_USER_ID}:${API_KEY}`)}`,
      "Content-Length": "0",
    },
  });
  if (!response.ok) throw new Error(`MTN token request failed (${response.status}).`);
  return (await response.json()).access_token as string;
}

async function listPublicTrips(body: any) {
  const from = String(body.from || "").trim();
  const to = String(body.to || "").trim();
  const date = String(body.date || "").trim();
  let query = supabase.from("trips")
    .select("id,route_from,route_to,travel_date,date,departure_time,arrival_time,price,currency,total_seats,available_seats,status,operator:operators(name)")
    .eq("status", "scheduled")
    .gte("travel_date", new Date().toISOString().slice(0, 10))
    .order("travel_date", { ascending: true }).limit(100);
  if (from) query = query.ilike("route_from", `%${from}%`);
  if (to) query = query.ilike("route_to", `%${to}%`);
  if (date && /^\\d{4}-\\d{2}-\\d{2}$/.test(date)) query = query.eq("travel_date", date);
  const { data: trips, error } = await query;
  if (error) throw new Error("Could not load available trips.");
  if (!trips?.length) return json({ trips: [] });
  const ids = trips.map((trip: any) => trip.id);
  const { data: bookings, error: bookingError } = await supabase.from("bookings")
    .select("trip_id,passenger_count,status")
    .in("trip_id", ids)
    .not("status", "in", '("rejected","cancelled","expired","past")');
  if (bookingError) throw new Error("Could not calculate seat availability.");
  const reserved = new Map<string, number>();
  for (const booking of bookings || []) reserved.set(booking.trip_id, (reserved.get(booking.trip_id) || 0) + Math.max(1, Number(booking.passenger_count || 1)));
  return json({ trips: trips.map((trip: any) => ({
    id: trip.id, from: trip.route_from, to: trip.route_to,
    date: trip.travel_date || trip.date, departureTime: trip.departure_time,
    arrivalTime: trip.arrival_time, price: Number(trip.price || 0),
    currency: trip.currency || "RWF", totalSeats: Number(trip.total_seats || 0),
    availableSeats: Math.max(0, Number(trip.total_seats || 0) - (reserved.get(trip.id) || 0)),
    operatorName: trip.operator?.name || "Bus operator",
  })) });
}

async function initiateGuestCheckout(body: any, req: Request) {
  // Preserve account ownership for signed-in passengers even though this
  // checkout also supports guests with a private ticket-access token.
  let passengerUserId: string | null = null;
  const authorization = req.headers.get("authorization") || "";
  const bearerToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (bearerToken) {
    const { data: authData, error: authError } = await supabase.auth.getUser(bearerToken);
    if (!authError && authData.user) passengerUserId = authData.user.id;
  }

  const passengerName = String(body.passengerName || "").trim();
  const passengerPhone = normalizePhone(body.passengerPhone);
  const momoName = String(body.momoName || "").trim();
  const momoNumber = normalizePhone(body.momoNumber);
  const passengerCount = Math.floor(Number(body.passengerCount || 1));
  const tripId = String(body.tripId || "");
  if (!tripId || !passengerName || !passengerPhone || !momoName || !momoNumber) return json({ error: "Enter passenger name, passenger phone, MoMo account name and MoMo number." }, 400);
  if (!Number.isInteger(passengerCount) || passengerCount < 1 || passengerCount > 10) return json({ error: "Choose between 1 and 10 passengers." }, 400);
  if ((passengerPhone.startsWith("467") || momoNumber.startsWith("467")) && TARGET_ENV !== "sandbox") return json({ error: "MTN sandbox test numbers cannot be used in production." }, 400);

  // Server-side rate limits store hashes only; raw phone/IP values are not retained in this table.
  const nowIso = new Date().toISOString();
  const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const ipAddress = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  const phoneHash = await sha256("guest-phone:" + momoNumber);
  if (ipAddress) {
    const ipHash = await sha256("guest-ip:" + ipAddress);
    const { count: ipCount } = await supabase.from("security_rate_limit_events").select("id", { count: "exact", head: true })
      .eq("bucket", "guest_ip").eq("subject_hash", ipHash).gte("created_at", cutoff);
    if ((ipCount || 0) >= 8) return json({ error: "Too many checkout attempts from this connection. Please wait 15 minutes." }, 429);
    await supabase.from("security_rate_limit_events").insert({ bucket: "guest_ip", subject_hash: ipHash, created_at: nowIso });
  }
  const { count: phoneAttempts } = await supabase.from("security_rate_limit_events").select("id", { count: "exact", head: true })
    .eq("bucket", "guest_phone").eq("subject_hash", phoneHash).gte("created_at", cutoff);
  if ((phoneAttempts || 0) >= 3) return json({ error: "Too many checkout attempts for this MoMo number. Please wait 15 minutes." }, 429);
  await supabase.from("security_rate_limit_events").insert({ bucket: "guest_phone", subject_hash: phoneHash, created_at: nowIso });

  // Basic server-side abuse guard: limit repeated pending reservations for the same payer.
  const { count: recentCount, error: rateError } = await supabase.from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("passenger_phone", passengerPhone)
    .in("payment_status", ["pending", "submitted"])
    .gte("created_at", new Date(Date.now() - 15 * 60 * 1000).toISOString());
  if (!rateError && (recentCount || 0) >= 3) return json({ error: "Too many pending bookings for this number. Check your previous request or try again in 15 minutes." }, 429);

  const guestToken = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
  const guestTokenHash = await sha256(guestToken);
  const { data: tripForReference, error: tripReferenceError } = await supabase
    .from("trips")
    .select("operator:operators(name)")
    .eq("id", tripId)
    .maybeSingle();
  if (tripReferenceError || !tripForReference) {
    return json({ error: "Could not identify the bus agency for this booking." }, 400);
  }
  // Four-digit ticket codes are unique across all current and historical codes.
  // The database unique indexes remain the final guard against concurrent bookings.
  let booking: any = null;
  let bookingError: any = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    const bookingCode = String(random[0] % 10000).padStart(4, "0");

    const [{ data: existingBookingCode }, { data: existingShortCode }] = await Promise.all([
      supabase.from("bookings").select("id").eq("booking_code", bookingCode).maybeSingle(),
      supabase.from("bookings").select("id").eq("short_code", bookingCode).maybeSingle(),
    ]);
    if (existingBookingCode || existingShortCode) continue;

    const result = await supabase.rpc("create_guest_passenger_booking", {
      p_trip_id: tripId,
      p_passenger_name: passengerName,
      p_passenger_phone: passengerPhone,
      p_passenger_count: passengerCount,
      p_momo_name: momoName,
      p_momo_number: momoNumber,
      p_booking_code: bookingCode,
      p_guest_token_hash: guestTokenHash,
    });
    booking = result.data;
    bookingError = result.error;
    if (!bookingError && booking) break;
    if (bookingError?.code === "23505") continue;
    return json({ error: bookingError?.message || "Could not reserve seats for this trip." }, bookingError?.code === "P0001" ? 409 : 400);
  }
  if (bookingError || !booking) {
    return json({ error: "A unique ticket number could not be generated. Please try booking again." }, 503);
  }
  const saved = Array.isArray(booking) ? booking[0] : booking;
  if (passengerUserId) {
    const { error: linkUserError } = await supabase.from("bookings")
      .update({ user_id: passengerUserId })
      .eq("id", saved.id)
      .is("user_id", null);
    if (linkUserError) {
      console.error("Could not link signed-in passenger to guest checkout booking:", linkUserError.message);
    }
  }
  // The passenger has paid the branch directly and is only submitting the claim.
  // The booking remains pending until an agent at the departure branch verifies it.
  const { data: submittedBooking, error: submitError } = await supabase.from("bookings")
    .update({ status: "pending", payment_status: "submitted" })
    .eq("id", saved.id)
    .eq("payment_status", "pending")
    .select("id")
    .maybeSingle();

  if (submitError || !submittedBooking) {
    await supabase.from("bookings")
      .update({ status: "rejected", payment_status: "failed" })
      .eq("id", saved.id)
      .eq("payment_status", "pending");
    return json({ error: "Your payment submission could not be recorded. Please contact the branch before trying again." }, 500);
  }

  return json({
    bookingId: saved.id,
    bookingCode: saved.booking_code,
    guestToken,
    paymentStatus: "submitted",
    totalAmount: Number(saved.total_amount),
    message: "Payment submitted. Your ticket will become valid only after an agent at the departure branch verifies the payment.",
  }, 202);
}

async function verifyGuest(body: any) {
  const bookingId = String(body.bookingId || "");
  const guestToken = String(body.guestToken || "");
  if (!bookingId || guestToken.length < 40) return { error: "Ticket access is invalid." };
  const hash = await sha256(guestToken);
  const { data: booking, error } = await supabase.from("bookings")
    .select("id, guest_token_hash, user_id, booking_code, short_code, passenger_name, passenger_phone, passenger_count, seat_label, total_amount, fare_amount, status, payment_status, confirmation_sms_status, booking_date, created_at, trip_id, branch_id, agency_id, agency_branch, momo_name, trip:trips(id,route_from,route_to,departure_time,arrival_time,travel_date,date,price,currency,plate_number,bus_type,operator:operators(name))")
    .eq("id", bookingId).maybeSingle();
  if (error || !booking || !booking.guest_token_hash || booking.guest_token_hash !== hash) return { error: "Ticket not found or access token is invalid." };
  return { booking };
}
async function getGuestTicket(body: any, req: Request) {
  const result = await verifyGuest(body);
  if (result.error) return json({ error: result.error }, 404);
  const b = result.booking;

  // If a signed-in passenger opens a valid guest ticket, associate that ticket
  // with their account. The guest token proves ticket access; an existing
  // account owner is never replaced.
  const authorization = req.headers.get("authorization") || "";
  const bearerToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (bearerToken) {
    const { data: authData, error: authError } = await supabase.auth.getUser(bearerToken);
    const passenger = !authError ? authData.user : null;
    if (passenger) {
      let ownerUserId = b.user_id || null;
      if (!ownerUserId) {
        const { data: linked, error: linkError } = await supabase.from("bookings")
          .update({ user_id: passenger.id })
          .eq("id", b.id)
          .is("user_id", null)
          .select("user_id")
          .maybeSingle();
        if (linkError) {
          console.error("Could not link opened guest ticket to passenger account:", linkError.message);
        } else if (linked?.user_id === passenger.id) {
          ownerUserId = passenger.id;
        } else {
          const { data: latestOwner } = await supabase.from("bookings")
            .select("user_id").eq("id", b.id).maybeSingle();
          ownerUserId = latestOwner?.user_id || null;
        }
      }

      // Backfill a missed confirmation notice for this exact ticket, once.
      if (ownerUserId === passenger.id && b.status === "confirmed" && b.payment_status === "verified") {
        const { data: existing, error: existingError } = await supabase.from("notifications")
          .select("id")
          .eq("user_id", passenger.id)
          .eq("booking_id", b.id)
          .eq("type", "verification")
          .limit(1)
          .maybeSingle();
        if (!existingError && !existing) {
          const { error: insertError } = await supabase.from("notifications").insert({
            user_id: passenger.id,
            booking_id: b.id,
            title: "Payment verified · Ticket confirmed",
            message: "Your payment has been verified by the agency. Your ticket is now confirmed and ready for travel.",
            type: "verification",
            action_url: `/ticket/${b.id}`,
            read: false,
          });
          if (insertError) console.error("Could not backfill payment verification notification:", insertError.message);
        }
      }
    }
  }

  return json({ booking: {
    id: b.id, bookingCode: b.booking_code, shortCode: b.short_code,
    passengerName: b.passenger_name, passengerPhone: b.passenger_phone,
    passengerCount: b.passenger_count, seatLabel: b.seat_label,
    totalAmount: b.total_amount, status: b.status, paymentStatus: b.payment_status,
    bookingDate: b.booking_date, createdAt: b.created_at, branchId: b.branch_id,
    momoAccountName: b.momo_name,
    trip: b.trip ? {
      id: b.trip.id, from: b.trip.route_from, to: b.trip.route_to,
      departureTime: b.trip.departure_time, arrivalTime: b.trip.arrival_time,
      date: b.trip.travel_date || b.trip.date, price: b.trip.price,
      currency: b.trip.currency, plateNumber: b.trip.plate_number,
      busType: b.trip.bus_type, operator: b.trip.operator,
    } : null,
  }});
}
async function sendBookingConfirmationSms(booking: any) {
  const username = Deno.env.get("AFRICASTALKING_USERNAME");
  const apiKey = Deno.env.get("AFRICASTALKING_API_KEY");
  const senderId = Deno.env.get("AFRICASTALKING_SENDER_ID");
  if (!username || !apiKey) {
    await supabase.from("bookings").update({
      confirmation_sms_status: "failed",
      confirmation_sms_error: "Africa's Talking credentials are not configured.",
    }).eq("id", booking.id);
    return;
  }
  const claim = await supabase.from("bookings").update({
    confirmation_sms_status: "sending",
    confirmation_sms_error: null,
  }).eq("id", booking.id).or("confirmation_sms_status.is.null,confirmation_sms_status.eq.failed")
    .select("id").maybeSingle();
  if (!claim.data) return;

  const trip = booking.trip || {};
  const agency = trip.operator?.name || "International Express";
  const message = `${agency.toUpperCase()} - TICKET CONFIRMED\nThank you for travelling with ${agency}!\nTicket: ${booking.booking_code || booking.short_code}.\nPassenger: ${booking.passenger_name || "Passenger"}.\nRoute: ${trip.route_from || ""} to ${trip.route_to || ""}.\nDate: ${trip.travel_date || trip.date || ""}.\nDeparture: ${String(trip.departure_time || "").slice(0,5)}.\nAgency: ${agency}.\nPassengers: ${booking.passenger_count || 1}.\nAmount paid: ${booking.total_amount || 0} ${trip.currency || "RWF"}.\nPlease arrive early and keep this message for boarding. Enjoy your ride!`;
  try {
    const form = new URLSearchParams({ username, to: booking.passenger_phone, message });
    if (senderId) form.set("from", senderId);
    const smsBaseUrl = AFRICASTALKING_BASE_URL.endsWith("/") ? AFRICASTALKING_BASE_URL.slice(0, -1) : AFRICASTALKING_BASE_URL;
    const response = await fetch(`${smsBaseUrl}/version1/messaging`, {
      method: "POST",
      headers: { apiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const responseText = await response.text();
    if (!response.ok) throw new Error(`Africa's Talking SMS failed (${response.status}): ${responseText.slice(0, 300)}`);
    await supabase.from("bookings").update({
      confirmation_sms_status: "sent",
      confirmation_sms_sent_at: new Date().toISOString(),
      confirmation_sms_error: null,
    }).eq("id", booking.id);
  } catch (error: any) {
    await supabase.from("bookings").update({
      confirmation_sms_status: "failed",
      confirmation_sms_error: String(error?.message || "SMS delivery failed").slice(0, 500),
    }).eq("id", booking.id);
    console.error("Booking confirmation SMS failed:", error?.message || error);
  }
}

async function getGuestPaymentStatus(body: any) {
  const verified = await verifyGuest(body);
  if (verified.error) return json({ error: verified.error }, 404);
  const booking = verified.booking;
  const { data: payment } = await supabase.from("payments").select("id, provider_reference, status")
    .eq("booking_id", booking.id).eq("provider", "mtn").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!payment) return json({
    status: booking.payment_status === "verified" ? "success" : booking.payment_status === "failed" ? "failed" : "pending",
    bookingStatus: booking.status,
    paymentStatus: booking.payment_status,
    message: booking.payment_status === "verified"
      ? "Your payment has been verified by the branch agent. Your ticket is confirmed."
      : booking.payment_status === "submitted"
        ? "Your payment has been submitted and is awaiting verification by an agent at the departure branch."
        : "Your booking is waiting for payment submission.",
  });
  if (payment.status === "success") {
    if (booking.status === "confirmed" && booking.payment_status === "verified" && booking.confirmation_sms_status !== "sent") await sendBookingConfirmationSms(booking);
    return json({ status: "success", bookingStatus: booking.status, paymentStatus: booking.payment_status, confirmationSmsStatus: booking.confirmation_sms_status || "pending" });
  }
  if (payment.status === "failed") return json({ status: "failed", message: "MTN did not confirm the payment. The seat reservation has been released." });
  let mtnStatus = "PENDING";
  try {
    const token = await mtnAccessToken();
    const response = await fetch(`${MTN_BASE}/collection/v1_0/requesttopay/${payment.provider_reference}`, {
      headers: { Authorization: `Bearer ${token}`, "X-Target-Environment": TARGET_ENV, "Ocp-Apim-Subscription-Key": SUBSCRIPTION_KEY! },
    });
    if (!response.ok) {
      if (Date.now() - new Date(booking.created_at).getTime() >= 15 * 60 * 1000) {
        await supabase.from("payments").update({ status: "failed" }).eq("id", payment.id);
        await supabase.from("bookings").update({ status: "expired", payment_status: "expired" }).eq("id", booking.id);
        return json({ status: "failed", message: "Payment request expired. The seat reservation has been released." });
      }
      return json({ status: "pending", message: "Waiting for MTN confirmation." });
    }
    mtnStatus = (await response.json()).status || "PENDING";
  } catch {
    return json({ status: "pending", message: "Waiting for MTN confirmation." });
  }
  if (mtnStatus !== "SUCCESSFUL" && !["FAILED", "REJECTED", "EXPIRED"].includes(mtnStatus) && Date.now() - new Date(booking.created_at).getTime() >= 15 * 60 * 1000) {
    await supabase.from("payments").update({ status: "failed" }).eq("id", payment.id);
    await supabase.from("bookings").update({ status: "expired", payment_status: "expired" }).eq("id", booking.id);
    return json({ status: "failed", message: "Payment request expired. The seat reservation has been released." });
  }
  if (mtnStatus === "SUCCESSFUL") {
    const { error: paymentUpdateError } = await supabase.from("payments")
      .update({ status: "success" }).eq("id", payment.id);
    if (paymentUpdateError) throw new Error("Payment was confirmed by MTN but could not be recorded. Please retry checking the ticket.");

    const { error: bookingUpdateError } = await supabase.from("bookings")
      .update({ status: "confirmed", payment_status: "verified" }).eq("id", booking.id);
    if (bookingUpdateError) throw new Error("Payment was confirmed but ticket confirmation could not be recorded. Please retry checking the ticket.");

    // Load the freshly confirmed booking with its trip and operator, then send SMS now.
    const { data: confirmedBooking, error: confirmedBookingError } = await supabase.from("bookings")
      .select("id, booking_code, short_code, passenger_name, passenger_phone, passenger_count, total_amount, confirmation_sms_status, trip:trips(route_from,route_to,departure_time,travel_date,date,currency,operator:operators(name))")
      .eq("id", booking.id).maybeSingle();
    if (confirmedBookingError || !confirmedBooking) {
      console.error("Could not load confirmed booking for SMS:", confirmedBookingError?.message || "booking not found");
      return json({ status: "success", bookingStatus: "confirmed", paymentStatus: "verified", confirmationSmsStatus: "pending" });
    }

    await sendBookingConfirmationSms(confirmedBooking);
    const { data: smsState } = await supabase.from("bookings")
      .select("confirmation_sms_status, confirmation_sms_error")
      .eq("id", booking.id).maybeSingle();
    return json({
      status: "success",
      bookingStatus: "confirmed",
      paymentStatus: "verified",
      confirmationSmsStatus: smsState?.confirmation_sms_status || "pending",
      ...(smsState?.confirmation_sms_error ? { confirmationSmsError: smsState.confirmation_sms_error } : {}),
    });
  }
  if (["FAILED", "REJECTED", "EXPIRED"].includes(mtnStatus)) {
    await supabase.from("payments").update({ status: "failed" }).eq("id", payment.id);
    await supabase.from("bookings").update({ status: "rejected", payment_status: "failed" }).eq("id", booking.id);
    return json({ status: "failed", message: "MTN did not confirm the payment. The seat reservation has been released." });
  }
  return json({ status: "pending", message: "Approve the MTN prompt to activate your ticket." });
}
