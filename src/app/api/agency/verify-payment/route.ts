import { NextResponse } from "next/server";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase";

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) {
      return NextResponse.json({ error: "Your agent session has expired. Please sign in again." }, { status: 401 });
    }

    const body = await request.json();
    if (typeof body?.bookingId !== "string" || !body.bookingId.trim()) {
      return NextResponse.json({ error: "bookingId is required." }, { status: 400 });
    }

    // Privileged verification now runs inside Supabase, where the service-role
    // secret already exists. Vercel only forwards the authenticated agent JWT.
    const response = await fetch(`${SUPABASE_URL}/functions/v1/guest-checkout?action=agent-verify-payment`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ bookingId: body.bookingId }),
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));
    return NextResponse.json(result, { status: response.status });
  } catch (error) {
    console.error("Agent payment verification proxy failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Payment verification failed." }, { status: 500 });
  }
}
