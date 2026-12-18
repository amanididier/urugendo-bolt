import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase";

// Reuse the exact URL and public key used by the working agency client.
// This project intentionally has a hard-coded public URL/key fallback in lib/supabase.ts.
const supabaseUrl = SUPABASE_URL;
const publishableKey = SUPABASE_ANON_KEY;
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

    if (!supabaseUrl || !publishableKey || !serviceRoleKey) {
      console.error("Agent verification server configuration is incomplete.");
      return NextResponse.json({ error: "Payment verification is temporarily unavailable. Please contact support." }, { status: 503 });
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
    // Prefer the immutable authenticated user ID. Email is only a fallback
    // for older agent rows that have not yet been linked to auth.users.
    let { data: agent, error: agentError } = await admin
      .from("agency_agents")
      .select("id, user_id, status, is_approved, branch_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!agent && !agentError) {
      const fallback = await admin
        .from("agency_agents")
        .select("id, user_id, status, is_approved, branch_id")
        .eq("email", user.email)
        .maybeSingle();
      agent = fallback.data;
      agentError = fallback.error;
    }

    if (agentError || !agent || agent.status !== "approved" || agent.is_approved !== true || !agent.branch_id || (agent.user_id && agent.user_id !== user.id)) {
      console.error("Agent verification identity lookup failed:", agentError);
      return NextResponse.json({ error: "Your signed-in account is not linked to an approved branch agent. Please sign in with the correct branch account." }, { status: 403 });
    }

    const { data: booking, error: bookingError } = await admin
      .from("bookings")
      .select("id, payment_status, status, user_id, branch_id")
      .eq("id", bookingId)
      .maybeSingle();
    if (bookingError || !booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (booking.branch_id !== agent.branch_id) {
      return NextResponse.json({ error: "This booking belongs to another branch." }, { status: 403 });
    }
    const alreadyVerified = booking.payment_status === "verified" && booking.status === "confirmed";
    if (!alreadyVerified && booking.payment_status !== "submitted") {
      return NextResponse.json(
        { error: "This booking is not awaiting payment verification." },
        { status: 409 },
      );
    }

    if (!alreadyVerified) {
      const { data: confirmedRow, error: updateError } = await admin
        .from("bookings")
        .update({ payment_status: "verified", status: "confirmed" })
        .eq("id", bookingId)
        .eq("branch_id", agent.branch_id)
        .eq("payment_status", "submitted")
        .select("id")
        .maybeSingle();
      if (updateError) {
        console.error("Agent payment verification database update failed:", updateError);
        return NextResponse.json({ error: "The booking could not be updated. Please try again.", details: updateError.message }, { status: 500 });
      }
      if (!confirmedRow) {
        // A concurrent agent may have completed the same approval. Re-read
        // and treat the already-confirmed state as success, not as a false failure.
        const { data: latest } = await admin.from("bookings")
          .select("payment_status, status, branch_id")
          .eq("id", bookingId)
          .maybeSingle();
        if (latest?.branch_id !== agent.branch_id || latest?.payment_status !== "verified" || latest?.status !== "confirmed") {
          return NextResponse.json({ error: "The booking changed before approval completed. Refresh the pending list and try again." }, { status: 409 });
        }
      }
    }

    // Use the Supabase Edge Function so the Africa's Talking credentials stay in Supabase,
    // where the user has already configured them. Only this server route can invoke this action.
    let confirmationSmsStatus = "pending";
    let confirmationSmsError: string | undefined;
    try {
      const smsResponse = await fetch(`${supabaseUrl}/functions/v1/guest-checkout?action=agent-confirmed-sms`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${serviceRoleKey}`,
          apikey: serviceRoleKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ bookingId }),
      });
      const smsResult = await smsResponse.json();
      if (!smsResponse.ok) throw new Error(smsResult?.error || "Could not send the ticket confirmation SMS.");
      confirmationSmsStatus = smsResult?.confirmationSmsStatus || "pending";
      if (smsResult?.confirmationSmsError) confirmationSmsError = smsResult.confirmationSmsError;
    } catch (smsError: any) {
      confirmationSmsStatus = "failed";
      confirmationSmsError = String(smsError?.message || "SMS delivery failed").slice(0, 500);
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
  } catch (error) {
    console.error("Unexpected agent payment verification error:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Payment verification failed" }, { status: 500 });
  }
}
