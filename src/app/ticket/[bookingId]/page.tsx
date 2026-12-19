"use client";

import { useState, useEffect, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { useApp } from "@/context/app-context";
import { QRCodeCanvas } from "qrcode.react";
import {
  ArrowLeft,
  Clock,
  Bus,
  Phone,
  MessageCircle,
  AlertCircle,
  CheckCircle2,
  XCircle,
  X,
  Copy,
  Check,
  Download,
  Share2,
  Calendar,
  Sparkles,
  Info,
  Car,
  QrCode,
  ShieldCheck,
  CheckCheck,
} from "lucide-react";
import { fetchBookingById, fetchTripById } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import type { Booking } from "@/lib/types";

// Default Agency Contact Fallbacks
// Batch 3: placeholder phone shown briefly while the real branch phone loads.
// The loadTicket effect queries branches.phone via the booking's branchId FK.
const DEFAULT_PHONE = "+250 000 000 000";

function mapGuestBooking(row: any): Booking {
  const rawTrip = row.trip || row.tripDetails || {};
  const tripDate = rawTrip.date || rawTrip.travel_date || rawTrip.travelDate || rawTrip.trip_date || rawTrip.departure_date || row.travelDate || row.travel_date || row.tripDate || row.trip_date;
  const trip = {
    ...rawTrip,
    id: rawTrip.id || row.tripId || row.trip_id,
    from: rawTrip.from || rawTrip.route_from || rawTrip.routeFrom || row.from || row.routeFrom,
    to: rawTrip.to || rawTrip.route_to || rawTrip.routeTo || row.to || row.routeTo,
    date: tripDate || row.bookingDate || row.booking_date,
    departureTime: rawTrip.departureTime || rawTrip.departure_time || row.departureTime || row.departure_time,
    arrivalTime: rawTrip.arrivalTime || rawTrip.arrival_time,
  };
  return {
    id: row.id, shortCode: row.shortCode || row.bookingCode || row.booking_code,
    passengerName: row.passengerName || row.passenger_name,
    passengerPhone: row.passengerPhone || row.passenger_phone,
    seat: row.seatLabel || row.seat_label,
    totalAmount: row.totalAmount ?? row.total_amount ?? row.fare_amount,
    status: row.status,
    payment_status: row.paymentStatus || row.payment_status,
    bookingDate: row.bookingDate || row.booking_date,
    branchId: row.branchId || row.branch_id,
    momoAccountName: row.momoAccountName || row.momo_name || row.momo_account_name,
    trip,
  } as unknown as Booking;
}

// Multilingual Translations Dictionary
const translations = {
  en: {
    eTicket: "E-Ticket",
    bookingConfirmed: "Thank you for booking!",
    contactAgencyCard: "Contact Agency Support",
    verificationPending: "Verification Pending",
    verificationTimeoutNotice:
      "If the verification process takes longer than 20 minutes, you may contact the agency through the support options below.",
    paymentUnverified: "Payment Unverified",
    ticketMissed: "Trip Missed",
    ticketUsed: "Ticket Used",
    passActive: "Your payment is confirmed. Keep this ticket for boarding.",
    passMissed: "Departure time has passed",
    passUsed: "This ticket was verified & used",
    momoPending: "MoMo payment is being verified",
    recordNotFound: "Record not found by agency",
    paymentInProgress: "Payment Verification in Progress",
    verificationWaitTitle: "Verification in Progress",
    verificationWaitDesc: (agency: string, branch: string) =>
      `Your ticket is being verified by ${agency} -> ${branch} agents and you'll be notified once its verified.`,
    from: "FROM",
    to: "TO",
    seat: "Seat",
    ticketCode: "YOUR TICKET CODE",
    scanPrompt: "Scan QR at terminal gate for instant boarding",
    departure: "Departure",
    arrival: "Arrival",
    date: "Date",
    plateNo: "Plate No.",
    passenger: "Passenger",
    momoAccount: "MoMo Account",
    totalPaid: "Total Paid",
    downloadTicket: "Save",
    downloading: "Saving...",
    saveReminderTitle: "Keep your ticket safe",
    saveReminderDesc: "Save a copy of your ticket now. You may need it at the terminal, even when your internet connection is unavailable.",
    saveReminderLater: "I’ll do it later",
    shareTicket: "Share Ticket",
    linkCopied: "Link Copied!",
    aboutTrip: "About This Trip",
    tripDescription:
      "A scenic journey through Rwanda's beautiful landscape. The route passes through terraced hills and local villages with brief terminal stops.",
    needHelp: "Need Help with",
    helpDesc: (phone: string) =>
      `Contact agency support directly at ${phone} for route inquiries or status assistance.`,
    whatsapp: "WhatsApp",
    callAgency: "Call Agency",
    loading: "Loading e-ticket...",
    notFoundTitle: "Ticket Not Found",
    notFoundDesc: "We couldn't retrieve booking details for",
    backToTickets: "Back to Tickets",
  },
  rw: {
    eTicket: "Ikarita Y'urugendo",
    bookingConfirmed: "Murakoze kubika itike!",
    verificationPending: "Kugenzura Biracyakorwa",
    paymentUnverified: "Kwishyura Ntibyemejwe",
    contactAgencyCard: "Vugana n'Abakozi ba Agence",
    verificationTimeoutNotice:
      "Niba igikorwa cyo kugenzura gifashe iminota irenga 20, ushobora kuvugana na agence ukoresheje ubufasha buri hano hepfo.",
    ticketMissed: "Urugendo Rwagucitse",
    ticketUsed: "Itike Yakoreshejwe",
    passActive: "Ubwishyu bwawe bwemejwe. Bika iyi tike uzayerekane mbere yo gufata urugendo.",
    passMissed: "Igihe cyo guhaguruka cyarenze",
    passUsed: "Itike yagenzuwe kandi yarakoreshejwe",
    momoPending: "Ubwishyu bwa MoMo buracyasuzumwa",
    recordNotFound: "Ntitwashoboye kubona amakuru mu buyobozi",
    paymentInProgress: "Gusuzuma Kwishyura Birigukorwa",
    verificationWaitTitle: "Kugenzura Biracyakorwa",
    verificationWaitDesc: (agency: string, branch: string) =>
      `Itike yawe irimo igenzurwa n'abakozi ba ${agency} -> ${branch}, kandi uzamenyeshwa nimara kwemezwa.`,
    from: "KUVA",
    to: "KUGERA",
    seat: "Intebe",
    ticketCode: "IKODE Y'IKARITA YAWE",
    scanPrompt: "Sikana kuri QR ku irembo ry'ikigo kugira ngo winjire vuba",
    departure: "Guhaguruka",
    arrival: "Kugera",
    date: "Itariki",
    plateNo: "Nomero ya Plake",
    passenger: "Umugenzi",
    momoAccount: "Konti ya MoMo",
    totalPaid: "Ayishyuwe Yose",
    downloadTicket: "Bika",
    downloading: "Kubika...",
    saveReminderTitle: "Bika itike yawe neza",
    saveReminderDesc: "Bika kopi y’itike yawe nonaha. Ushobora kuyikenera ku kigo cya bisi n’igihe internet itari kuboneka.",
    saveReminderLater: "Nzabikora nyuma",
    shareTicket: "Sangiza Ikarita",
    linkCopied: "Ihuza Ryakopywe!",
    aboutTrip: "Ibyerekeye Uru Rugendo",
    tripDescription:
      "Urugendo rwiza mu misozi n'ibyiza by'u Rwanda. Bisi ihagarara mu nzira igihe gito ku bituro byagenwe.",
    needHelp: "Ukeneye Ubufasha kuri",
    helpDesc: (phone: string) =>
      `Hamagara abakozi ba agence kuri ${phone} ku bindi bisobanuro n'ubufasha bw'urugendo.`,
    whatsapp: "WhatsApp",
    callAgency: "Hamagara Agence",
    loading: "Ikarita irimo kurundwa...",
    notFoundTitle: "Ikarita Ntiyabonetse",
    notFoundDesc: "Ntitwashoboye kubona amakuru y'itike",
    backToTickets: "Subira ku Matike",
  },
};

function getCityName(city?: string, fallback = "Kigali"): string {
  if (!city) return fallback;
  const trimmed = city.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function getTerminalName(city?: string): string {
  if (!city) return "Nyabugogo Terminal";
  const c = city.toLowerCase();
  if (c.includes("kigali")) return "Nyabugogo Terminal";
  if (c.includes("musanze")) return "Musanze Terminal";
  if (c.includes("huye") || c.includes("butare")) return "Huye Bus Terminal";
  if (c.includes("rubavu") || c.includes("gisenyi"))
    return "Rubavu Main Station";
  return `${getCityName(city)} Central Terminal`;
}

const MAX_GUEST_SAVED_TICKETS = 10;

function saveTicketSnapshot(booking: Booking, isLoggedIn: boolean): boolean {
  if (typeof window === "undefined" || !booking?.id) return false;
  try {
    const savedIds = JSON.parse(localStorage.getItem("urugendo_saved_ticket_ids") || "[]") as string[];
    const uniqueIds = Array.from(new Set(savedIds)).slice(0, MAX_GUEST_SAVED_TICKETS);
    // Keep the guest's local ticket history capped at ten, even for people
    // who already had older copies saved before this limit was introduced.
    for (const oldId of savedIds) {
      if (!uniqueIds.includes(oldId)) localStorage.removeItem(`urugendo_saved_ticket_${oldId}`);
    }
    if (!isLoggedIn && !uniqueIds.includes(booking.id) && uniqueIds.length >= MAX_GUEST_SAVED_TICKETS) {
      localStorage.setItem("urugendo_saved_ticket_ids", JSON.stringify(uniqueIds));
      return false;
    }
    const snapshot = { ...booking, passengerPhone: undefined, momoAccountName: undefined };
    localStorage.setItem(`urugendo_saved_ticket_${booking.id}`, JSON.stringify(snapshot));
    const nextIds = [booking.id, ...uniqueIds.filter((id) => id !== booking.id)];
    localStorage.setItem("urugendo_saved_ticket_ids", JSON.stringify(isLoggedIn ? nextIds : nextIds.slice(0, MAX_GUEST_SAVED_TICKETS)));
    return true;
  } catch (error) {
    console.warn("[ticket] unable to save local ticket copy:", error);
    return false;
  }
}

export default function TicketDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [guestToken, setGuestToken] = useState('');
  const { language, isLoggedIn, authReady } = useApp();

  const langKey = language === "RW" ? "rw" : "en";
  const t = translations[langKey];

  const rawId = (params.bookingId ||
    params.boking ||
    params.booking ||
    params.id) as string;
  const bookingId = rawId ? decodeURIComponent(rawId) : "";

  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [ticketStatusAuthoritative, setTicketStatusAuthoritative] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [showAccountPrompt, setShowAccountPrompt] = useState(false);
  const [showTicketLimitPrompt, setShowTicketLimitPrompt] = useState(false);

  // Dynamic branch contact phone state
  const [dynamicBranchPhone, setDynamicBranchPhone] = useState(DEFAULT_PHONE);

  const pdfCardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!booking || !ticketStatusAuthoritative || !authReady || isLoggedIn) return;
    const status = String(booking.status || "").toLowerCase();
    if (!["confirmed", "active", "upcoming"].includes(status) || booking.payment_status !== "verified") return;

    const seenKey = `urugendo_account_prompt_seen_${booking.id}`;
    if (localStorage.getItem(seenKey)) return;
    localStorage.setItem(seenKey, "true");

    let promptState = { completedTickets: 0, dismissals: 0, lastPromptAtTicket: 0 };
    try {
      const stored = localStorage.getItem("urugendo_account_prompt_state_v1");
      if (stored) promptState = { ...promptState, ...JSON.parse(stored) };
    } catch {}
    promptState.completedTickets += 1;
    const ticketsSinceLastPrompt = promptState.completedTickets - promptState.lastPromptAtTicket;
    const shouldPrompt =
      (promptState.dismissals === 0 && promptState.completedTickets === 1) ||
      (promptState.dismissals === 1 && ticketsSinceLastPrompt >= 1) ||
      (promptState.dismissals >= 2 && ticketsSinceLastPrompt >= 3);

    if (shouldPrompt) {
      promptState.lastPromptAtTicket = promptState.completedTickets;
      setShowAccountPrompt(true);
    }
    localStorage.setItem("urugendo_account_prompt_state_v1", JSON.stringify(promptState));
  }, [booking?.id, booking?.status, booking?.payment_status, ticketStatusAuthoritative, isLoggedIn, authReady]);

  const dismissAccountPrompt = () => {
    try {
      const state = JSON.parse(localStorage.getItem("urugendo_account_prompt_state_v1") || "{}");
      state.dismissals = Number(state.dismissals || 0) + 1;
      localStorage.setItem("urugendo_account_prompt_state_v1", JSON.stringify(state));
    } catch {}
    setShowAccountPrompt(false);
  };


  useEffect(() => {
    if (typeof window === "undefined") return;
    const key = `urugendo_guest_ticket_${bookingId}`;
    const queryToken = new URLSearchParams(window.location.search).get("access") || "";
    const fragmentToken = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("access") || "";
    const token = guestToken || queryToken || fragmentToken || window.sessionStorage.getItem(key) || "";
    if (token) {
      window.sessionStorage.setItem(key, token);
      if (queryToken || fragmentToken) window.history.replaceState({}, "", window.location.pathname);
      if (token !== guestToken) setGuestToken(token);
    }
  }, [bookingId, guestToken]);
  useEffect(() => {
    if (!bookingId) return;
    const channel = supabase
      .channel(`ticket-status-${bookingId}`)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "bookings",
        filter: `id=eq.${bookingId}`,
      }, async (payload: any) => {
        const row = payload.new;
        // Fetch the authoritative ticket record after approval so the pending
        // screen switches to the complete confirmed e-ticket, not just a
        // status label with stale passenger/trip fields.
        const refreshed = await fetchBookingById(bookingId).catch(() => null);
        if (refreshed) {
          setBooking(refreshed);
          if (refreshed.payment_status === "verified" && !saveTicketSnapshot(refreshed, isLoggedIn)) setShowTicketLimitPrompt(true);
        } else {
          setBooking((current) => current ? {
            ...current,
            status: row.status || current.status,
            payment_status: row.payment_status || current.payment_status,
          } : current);
        }
        setTicketStatusAuthoritative(true);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [bookingId]);




  useEffect(() => {
    async function loadTicket() {
      setLoading(true);
      try {
        let found: Booking | null = null;
        if (guestToken) {
          await supabase.functions.invoke('guest-checkout?action=status', { body: { bookingId, guestToken } });
          const { data: guestData, error: guestError } = await supabase.functions.invoke('guest-checkout?action=ticket', { body: { bookingId, guestToken } });
          if (!guestError && guestData?.booking) {
            found = mapGuestBooking(guestData.booking);
            if (!found.trip?.date && found.trip?.id) {
              const tripDetails = await fetchTripById(found.trip.id);
              if (tripDetails) found = { ...found, trip: tripDetails };
            }
            if (found.payment_status === "verified" && !saveTicketSnapshot(found, isLoggedIn)) setShowTicketLimitPrompt(true);
            setTicketStatusAuthoritative(true);
          }
        } else {
          found = await fetchBookingById(bookingId);
          if (found) setTicketStatusAuthoritative(true);
        }

        if (!found) {
          const guestBookings = localStorage.getItem("guest_bookings");
          if (guestBookings) {
            const parsed: Booking[] = JSON.parse(guestBookings);
            found =
              parsed.find(
                (b) => b.id === bookingId || b.shortCode === bookingId,
              ) || null;
          }
        }

        if (!found) {
          const savedTicket = localStorage.getItem(`urugendo_saved_ticket_${bookingId}`);
          if (savedTicket) found = JSON.parse(savedTicket) as Booking;
        }

        if (!found) {
          const latest = localStorage.getItem("latest_booking");
          if (latest) {
            const parsed: Booking = JSON.parse(latest);
            if (parsed.id === bookingId || parsed.shortCode === bookingId) {
              found = parsed;
            }
          }
        }

        if (found) {
          setBooking(found);
          if (found.payment_status === "verified" && !saveTicketSnapshot(found, isLoggedIn)) setShowTicketLimitPrompt(true);

          // Batch 3: look up real branch phone from the branches table.
          // booking.branchId is populated by formatBookingData in api.ts.
          if (found.branchId && typeof window !== "undefined") {
            const { data: branch } = await supabase
              .from("branches")
              .select("phone")
              .eq("id", found.branchId)
              .maybeSingle();
            if (branch?.phone) {
              setDynamicBranchPhone(branch.phone);
            }
          }
        }
      } catch (err) {
        console.error("Error loading ticket details:", err);
      } finally {
        setLoading(false);
      }
    }

    if (bookingId) loadTicket();
  }, [bookingId, guestToken]);

  useEffect(() => {
    if (!guestToken || !bookingId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let inFlight = false;

    // A branch agent may verify the MoMo payment long after the passenger
    // opens this page. Keep the guest ticket connected until the server says
    // the booking is verified or rejected; never stop after an arbitrary
    // one-minute window.
    const poll = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const { data: statusData, error: statusError } = await supabase.functions.invoke(
          'guest-checkout?action=status',
          { body: { bookingId, guestToken } },
        );
        if (cancelled) return;

        if (!statusError && (statusData?.status === 'success' || statusData?.status === 'failed')) {
          const { data: ticketData, error: ticketError } = await supabase.functions.invoke(
            'guest-checkout?action=ticket',
            { body: { bookingId, guestToken } },
          );
          if (!cancelled && !ticketError && ticketData?.booking) {
            const updatedBooking = mapGuestBooking(ticketData.booking);
            setBooking(updatedBooking);
            if (updatedBooking.payment_status === "verified" && !saveTicketSnapshot(updatedBooking, isLoggedIn)) setShowTicketLimitPrompt(true);
            setTicketStatusAuthoritative(true);
          }
          return;
        }
      } catch (error) {
        console.error("Guest ticket status refresh failed:", error);
      } finally {
        inFlight = false;
      }

      if (!cancelled) timer = setTimeout(poll, 3000);
    };

    timer = setTimeout(poll, 1500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [bookingId, guestToken, isLoggedIn]);

  const copyShortCode = () => {
    if (booking?.shortCode) {
      navigator.clipboard.writeText(booking.shortCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const cleanPhone = dynamicBranchPhone.replace(/\D/g, "");
  const openWhatsApp = () => {
    const message = encodeURIComponent(
      `Hello ${operatorName}, I am inquiring about my booking ID: ${
        booking?.shortCode || bookingId
      }.`,
    );
    window.open(`https://wa.me/${cleanPhone}?text=${message}`, "_blank");
  };

  const callAgency = () => {
    window.open(`tel:${dynamicBranchPhone}`, "_self");
  };

  // High-Resolution PDF Generator
  const handleDownload = async (): Promise<boolean> => {
    if (!pdfCardRef.current || isDownloading) return false;
    setIsDownloading(true);

    try {
      const { toPng } = await import("html-to-image");
      const { jsPDF } = await import("jspdf");

      const element = pdfCardRef.current;

      const dataUrl = await toPng(element, {
        quality: 1.0,
        pixelRatio: 3,
        backgroundColor: "#FFFFFF",
      });

      const img = new Image();
      img.src = dataUrl;
      await new Promise((resolve) => {
        img.onload = resolve;
      });

      const pdf = new jsPDF("landscape", "mm", "a5");
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();

      const margin = 6;
      const contentWidth = pdfWidth - margin * 2;
      const contentHeight = (img.height * contentWidth) / img.width;
      const yOffset = (pdfHeight - contentHeight) / 2;

      pdf.addImage(
        dataUrl,
        "PNG",
        margin,
        yOffset,
        contentWidth,
        contentHeight,
      );
      pdf.save(`BoardingPass-${booking?.shortCode || "Pass"}.pdf`);
      return true;
    } catch (error) {
      console.error("PDF generation failed:", error);
      alert("Could not save your ticket. Please try again.");
      return false;
    } finally {
      setIsDownloading(false);
    }
  };

  const handleShare = async () => {
    const shareData = {
      title: `Bus Ticket - ${booking?.shortCode || operatorName}`,
      text: `My ticket from ${getCityName(booking?.trip?.from)} to ${getCityName(
        booking?.trip?.to,
      )}. Code: ${booking?.shortCode}`,
      url: guestToken ? `${window.location.origin}${window.location.pathname}#access=${encodeURIComponent(guestToken)}` : window.location.href,
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
      } catch (err) {
        console.log("Share cancelled", err);
      }
    } else {
      navigator.clipboard.writeText(window.location.href);
      setShared(true);
      setTimeout(() => setShared(false), 2500);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-5">
        <p className="text-[13px] text-slate-500 animate-pulse font-semibold">
          {t.loading}
        </p>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="min-h-screen bg-slate-50 p-5 flex flex-col items-center justify-center text-center">
        <div className="text-4xl mb-3">🎫</div>
        <h2 className="text-[17px] font-bold text-slate-900 mb-1">
          {t.notFoundTitle}
        </h2>
        <p className="text-[13px] text-slate-500 mb-5">
          {t.notFoundDesc} &quot;{bookingId}&quot;.
        </p>
        <button
          onClick={() => router.push("/tickets")}
          className="bg-[#00B14F] text-white text-[13px] font-bold px-5 py-2.5 rounded-xl shadow-sm hover:bg-[#009643] transition-colors"
        >
          {t.backToTickets}
        </button>
      </div>
    );
  }

  const status = (booking.status || "confirmed").toLowerCase();
  const isPending = status === "pending" || booking.payment_status === "pending" || booking.payment_status === "submitted";
  const isRejected = status === "rejected";
  const isMissed = status === "missed";
  const isUsed = status === "used" || status === "boarded";
  const isValidTicket = ticketStatusAuthoritative && ["confirmed", "active", "upcoming"].includes(status) && booking.payment_status === "verified";

  const operatorName =
    typeof booking.trip?.operator === "object" && booking.trip.operator !== null
      ? booking.trip.operator.name
      : (booking.trip?.operator as string) || "Bus Operator";
  const branchName = getCityName(booking.trip?.from, "Musanze Terminal");
  const plateNumber = booking.trip?.plateNumber || "RAD 100B";
  const busType = booking.trip?.busType || "Coaster Express";

  const fromCity = getCityName(booking.trip?.from, "Kigali");
  const toCity = getCityName(booking.trip?.to, "Musanze");
  const fromTerminal = getTerminalName(booking.trip?.from);
  const toTerminal = getTerminalName(booking.trip?.to);

  // The QR contains only an identifier. Ticket validity and used state are
  // always decided from the server-side booking record, never QR payload data.
  const qrPayload = JSON.stringify({ code: booking.shortCode });

  return (
    <div className="min-h-screen bg-slate-100/80 pb-12 font-sans antialiased">
      {/* Off-Screen PDF Template */}
      <div className="fixed -left-[9999px] top-0 pointer-events-none">
        <div
          ref={pdfCardRef}
          className="w-[840px] bg-white rounded-[28px] overflow-hidden p-0 font-sans shadow-2xl relative border-2 border-emerald-600/30 text-slate-900"
        >
          <div className="bg-[#00B14F] text-white px-8 py-5 flex items-center justify-between">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-white/25 backdrop-blur-md flex items-center justify-center text-2xl shadow-inner">
                ⛰️
              </div>
              <div>
                <h1 className="text-2xl font-black tracking-tight text-white uppercase leading-none">
                  {operatorName}
                </h1>
                <p className="text-xs text-emerald-100 font-semibold tracking-wide mt-1">
                  URUGENDO OFFICIAL DIGITAL PASS
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-extrabold uppercase tracking-wider shadow-sm ${
                  isMissed
                    ? "bg-amber-500 text-white"
                    : isUsed
                      ? "bg-slate-800 text-slate-100"
                      : isRejected
                        ? "bg-rose-700 text-white"
                        : isPending
                          ? "bg-amber-400 text-slate-900"
                          : "bg-white text-[#00B14F]"
                }`}
              >
                <ShieldCheck size={15} />
                {isMissed
                  ? "MISSED PASS"
                  : isUsed
                    ? "USED PASS"
                    : isRejected
                      ? "UNVERIFIED"
                      : isPending
                        ? "PENDING"
                        : "CONFIRMED PASS"}
              </span>
            </div>
          </div>

          <div className="p-6 bg-slate-50/60 grid grid-cols-12 gap-4 items-stretch">
            <div className="col-span-8 flex flex-col justify-between pr-2 border-r border-dashed border-slate-200">
              <div className="flex items-center justify-between bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs mb-3">
                <div>
                  <span className="text-[10px] uppercase font-black tracking-widest text-slate-400">
                    {t.from}
                  </span>
                  <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                    {fromCity}
                  </h2>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {fromTerminal}
                  </p>
                </div>

                <div className="flex flex-col items-center px-3">
                  <span className="text-[11px] font-extrabold text-[#00B14F] mb-0.5">
                    {booking.trip?.duration || "2h 00m"}
                  </span>
                  <div className="flex items-center gap-1 text-slate-300">
                    <div className="w-8 h-[2px] bg-emerald-200 rounded-full" />
                    <Bus size={15} className="text-[#00B14F]" />
                    <div className="w-8 h-[2px] bg-emerald-200 rounded-full" />
                  </div>
                  <span className="text-[10px] font-bold text-slate-400 mt-0.5">
                    Direct Express
                  </span>
                </div>

                <div className="text-right">
                  <span className="text-[10px] uppercase font-black tracking-widest text-slate-400">
                    {t.to}
                  </span>
                  <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                    {toCity}
                  </h2>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {toTerminal}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-0.5">
                    {t.passenger}
                  </span>
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {booking.passengerName}
                  </p>
                </div>

                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-0.5">
                    {t.date}
                  </span>
                  <p className="text-sm font-bold text-slate-900">
                    {booking.trip?.date || booking.bookingDate}
                  </p>
                  <p className="text-xs font-bold text-[#00B14F]">
                    {booking.trip?.departureTime || "22:00"}
                  </p>
                </div>

                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-0.5">
                    {t.seat}
                  </span>
                  <span className="inline-block px-2.5 py-0.5 bg-emerald-50 text-[#00B14F] font-black text-sm rounded-lg border border-emerald-200">
                    {t.seat} {booking.seat || "3C"}
                  </span>
                </div>

                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-0.5">
                    {t.plateNo}
                  </span>
                  <p className="text-xs font-bold text-slate-700">
                    {plateNumber}
                  </p>
                </div>

                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-0.5">
                    Vehicle Class
                  </span>
                  <p className="text-xs font-bold text-slate-700">{busType}</p>
                </div>

                <div>
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-0.5">
                    {t.totalPaid}
                  </span>
                  <p className="text-sm font-black text-[#00B14F]">
                    {booking.totalAmount?.toLocaleString() ||
                      booking.trip?.price ||
                      "5,000"}{" "}
                    RWF
                  </p>
                </div>
              </div>
            </div>

            <div className="col-span-4 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col items-center justify-center text-center">
              <div className="p-2.5 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-center mb-2">
                <QRCodeCanvas
                  value={qrPayload}
                  size={150}
                  bgColor={"#FFFFFF"}
                  fgColor={isUsed ? "#111827" : isValidTicket ? "#00B14F" : "#94A3B8"}
                  level={"H"}
                  includeMargin={false}
                />
              </div>

              <div className="w-full space-y-1">
                <span className="text-[10px] font-extrabold tracking-widest text-slate-400 uppercase block">
                  {t.ticketCode}
                </span>
                <div className={`text-xl font-black font-mono tracking-widest ${isUsed ? "text-slate-900 bg-slate-100 border-slate-300" : isValidTicket ? "text-[#00B14F] bg-emerald-50 border-emerald-200" : "text-slate-500 bg-slate-50 border-slate-200"} px-3 py-1 rounded-xl border`}>
                  {booking.shortCode}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Header Banner */}
      <div
        className={`pt-5 pb-7 px-4 text-white transition-colors relative rounded-b-3xl shadow-md ${
          isRejected
            ? "bg-rose-600"
            : isMissed
              ? "bg-amber-600"
              : isUsed
                ? "bg-slate-700"
                : isPending
                  ? "bg-amber-500"
                  : "bg-[#00B14F]"
        }`}
      >
        <div className="flex items-center justify-between mb-3 max-w-md mx-auto">
          <button
            onClick={() => router.back()}
            className="w-8 h-8 bg-white/20 rounded-full flex items-center justify-center backdrop-blur-sm active:scale-95 transition-transform"
          >
            <ArrowLeft size={16} className="text-white" />
          </button>
          <div className="flex items-center gap-1 text-[13px] font-semibold tracking-wide opacity-90">
            <span>{t.eTicket}</span>
            <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-mono">
              {langKey.toUpperCase()}
            </span>
          </div>
          <div className="w-8" />
        </div>

        <div className="flex items-center justify-center gap-3 text-center max-w-md mx-auto">
          <div className="w-9 h-9 bg-white/20 rounded-xl flex items-center justify-center backdrop-blur-md flex-shrink-0">
            {isRejected ? (
              <XCircle size={20} className="text-white" />
            ) : isMissed ? (
              <AlertCircle size={20} className="text-white" />
            ) : isUsed ? (
              <CheckCheck size={22} className="text-white opacity-90" />
            ) : isPending ? (
              <AlertCircle size={20} className="text-white" />
            ) : (
              <CheckCircle2 size={22} className="text-white" />
            )}
          </div>
          <div className="text-left">
            <h1 className="text-[15px] font-black tracking-tight text-white uppercase leading-tight">
              {isRejected
                ? t.paymentUnverified
                : isMissed
                  ? t.ticketMissed
                  : isUsed
                    ? t.ticketUsed
                    : isPending
                      ? t.verificationPending
                      : t.bookingConfirmed}
            </h1>
            <p className="text-[11px] text-white/90 font-medium leading-none mt-0.5">
              {isRejected
                ? t.recordNotFound
                : isMissed
                  ? t.passMissed
                  : isUsed
                    ? t.passUsed
                    : isPending
                      ? t.momoPending
                      : t.passActive}
            </p>
          </div>
        </div>
      </div>

      {/* Verification Waiting Screen */}
      {isPending ? (
        <div className="max-w-md mx-auto px-4 mt-6">
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl border border-slate-200/80 shadow-xl p-6 sm:p-8 text-center flex flex-col items-center justify-center relative overflow-hidden my-4"
          >
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-amber-400 via-orange-500 to-amber-500" />

            <div className="relative mb-4">
              <div className="absolute -inset-3 bg-amber-400/20 rounded-full animate-ping" />
              <div className="w-18 h-18 bg-amber-50 rounded-full border-2 border-amber-200 flex items-center justify-center text-amber-600 relative shadow-inner">
                <Clock size={32} className="animate-pulse text-amber-500" />
              </div>
            </div>

            <h2 className="text-[19px] font-black text-slate-900 tracking-tight mb-2">
              {t.verificationWaitTitle}
            </h2>

            <p className="text-[13.5px] text-slate-600 font-medium leading-relaxed max-w-xs mb-5">
              {t.verificationWaitDesc(operatorName, branchName)}
            </p>

            <div className="w-full bg-amber-50/80 border border-amber-200/90 rounded-2xl p-3.5 mb-6 text-left flex items-start gap-2.5 shadow-2xs">
              <Info size={18} className="text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-[11.5px] text-amber-900 font-medium leading-relaxed">
                {t.verificationTimeoutNotice}
              </p>
            </div>

            <div className="w-full space-y-2.5 mb-6">
              <div className="text-[11px] font-extrabold text-slate-400 uppercase tracking-widest text-left px-1">
                {t.contactAgencyCard} ({branchName})
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={openWhatsApp}
                  className="flex flex-col items-center justify-center p-3 bg-emerald-50 hover:bg-emerald-100 text-[#00B14F] border border-emerald-200/80 rounded-2xl transition-all active:scale-95 shadow-2xs cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 font-bold text-[12.5px] mb-0.5">
                    <MessageCircle size={15} />
                    <span>{t.whatsapp}</span>
                  </div>
                  <span className="text-[10px] font-mono opacity-80">
                    +{cleanPhone}
                  </span>
                </button>
                <button
                  onClick={callAgency}
                  className="flex flex-col items-center justify-center p-3 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl transition-all active:scale-95 shadow-2xs cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 font-bold text-[12.5px] mb-0.5">
                    <Phone size={15} />
                    <span>{t.callAgency}</span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-300">
                    {dynamicBranchPhone}
                  </span>
                </button>
              </div>
            </div>

            <button
              onClick={() => router.push("/tickets")}
              className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[13.5px] py-3 rounded-2xl transition-all active:scale-[0.98] cursor-pointer border border-slate-200"
            >
              {t.backToTickets}
            </button>
          </motion.div>
        </div>
      ) : (
        <div className="px-3.5 mt-3 space-y-3 max-w-md mx-auto">
          <div className="bg-white rounded-3xl border border-slate-200/80 overflow-hidden shadow-sm p-0">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-emerald-100/80 flex items-center justify-center text-[14px] shadow-2xs">
                  ⛰️
                </div>
                <div>
                  <h3 className="font-bold text-[13.5px] text-slate-900 leading-none">
                    {operatorName}
                  </h3>
                  <p className="text-[10px] text-slate-500 font-medium flex items-center gap-1 mt-0.5">
                    <Bus size={11} className="text-slate-400" />
                    <span>{busType}</span>
                  </p>
                </div>
              </div>
              <Sparkles size={15} className="text-slate-400" />
            </div>

            <div className="p-3.5 border-b border-dashed border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-1">
                <div className="text-left flex-1 min-w-0">
                  <span className="text-[10px] font-extrabold tracking-wider text-slate-400 uppercase block">
                    {t.from}
                  </span>
                  <h2 className="text-[17px] font-black text-slate-900 leading-tight truncate">
                    {fromCity}
                  </h2>
                  <p className="text-[10px] text-slate-400 font-medium truncate mt-0.5">
                    {fromTerminal}
                  </p>
                </div>

                <div className="flex flex-col items-center justify-center px-1 min-w-[95px] flex-shrink-0">
                  <div className="inline-flex items-center gap-1 bg-emerald-50 border border-emerald-100 text-[#00B14F] px-2 py-0.5 rounded-full text-[10.5px] font-bold mb-1 shadow-2xs">
                    <span>💺</span>
                    <span>
                      {t.seat} {booking.seat || "3C"}
                    </span>
                  </div>
                  <div className="w-full flex items-center justify-center gap-1 text-slate-300">
                    <div className="h-[1.5px] bg-slate-200 flex-1 rounded-full" />
                    <span className="text-[11px] font-bold text-[#00B14F]">
                      →
                    </span>
                    <div className="h-[1.5px] bg-slate-200 flex-1 rounded-full" />
                  </div>
                  <span className="text-[9.5px] font-bold text-slate-400 mt-0.5">
                    {booking.trip?.duration || "2h 00m"}
                  </span>
                </div>

                <div className="text-right flex-1 min-w-0">
                  <span className="text-[10px] font-extrabold tracking-wider text-slate-400 uppercase block">
                    {t.to}
                  </span>
                  <h2 className="text-[17px] font-black text-slate-900 leading-tight truncate">
                    {toCity}
                  </h2>
                  <p className="text-[10px] text-slate-400 font-medium truncate mt-0.5">
                    {toTerminal}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 text-center flex flex-col items-center justify-center pb-3">
                <span className="text-[10px] font-extrabold tracking-widest text-slate-400 uppercase">
                  {isUsed ? "EXPIRED / USED TICKET CODE" : t.ticketCode}
                </span>

                <div className="flex items-center justify-center gap-2 mt-0.5">
                  <span
                    className={`text-[28px] font-black tracking-wider ${isUsed ? "text-slate-900 line-through" : isValidTicket ? "text-[#00B14F]" : "text-slate-500"}`}
                  >
                    {booking.shortCode}
                  </span>
                  <button
                    onClick={copyShortCode}
                    className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl active:scale-95 transition-transform"
                  >
                    {copied ? (
                      <Check size={14} className="text-emerald-600" />
                    ) : (
                      <Copy size={14} />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-4 pb-4 px-4 border-t border-slate-100 flex flex-col items-center justify-center bg-white">
              <div className="relative bg-white p-3 rounded-2xl border border-slate-200/90 shadow-2xs flex items-center justify-center">
                <QRCodeCanvas
                  value={qrPayload}
                  size={140}
                  bgColor={"#FFFFFF"}
                  fgColor={isUsed ? "#111827" : isValidTicket ? "#00B14F" : "#94A3B8"}
                  level={"M"}
                  includeMargin={false}
                />
                {isUsed && <div className="absolute inset-0 flex items-center justify-center pointer-events-none"><div className="w-9 h-9 rounded-full bg-[#00B14F] text-white flex items-center justify-center shadow-md"><CheckCheck size={20} /></div></div>}
              </div>
              <span className="text-[10px] font-semibold text-slate-500 mt-2 flex items-center gap-1">
                <QrCode size={12} className="text-slate-400" />
                {t.scanPrompt}
              </span>
            </div>

            <div className="p-3.5 grid grid-cols-2 gap-2.5 border-t border-b border-slate-100 bg-slate-50/40">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-emerald-50 text-[#00B14F] flex items-center justify-center flex-shrink-0">
                  <Clock size={15} />
                </div>
                <div>
                  <div className="text-[9.5px] text-slate-400 font-bold uppercase tracking-wider">
                    {t.departure}
                  </div>
                  <div className="text-[12.5px] font-bold text-slate-900 leading-tight">
                    {booking.trip?.departureTime || "22:00"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-emerald-50 text-[#00B14F] flex items-center justify-center flex-shrink-0">
                  <Clock size={15} />
                </div>
                <div>
                  <div className="text-[9.5px] text-slate-400 font-bold uppercase tracking-wider">
                    {t.arrival}
                  </div>
                  <div className="text-[12.5px] font-bold text-slate-900 leading-tight">
                    {booking.trip?.arrivalTime || "00:00"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-emerald-50 text-[#00B14F] flex items-center justify-center flex-shrink-0">
                  <Calendar size={15} />
                </div>
                <div>
                  <div className="text-[9.5px] text-slate-400 font-bold uppercase tracking-wider">
                    {t.date}
                  </div>
                  <div className="text-[12.5px] font-bold text-slate-900 leading-tight">
                    {booking.trip?.date || booking.bookingDate || "Date unavailable"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-emerald-50 text-[#00B14F] flex items-center justify-center flex-shrink-0">
                  <Car size={15} />
                </div>
                <div>
                  <div className="text-[9.5px] text-slate-400 font-bold uppercase tracking-wider">
                    {t.plateNo}
                  </div>
                  <div className="text-[12.5px] font-bold text-slate-900 leading-tight truncate max-w-[100px]">
                    {plateNumber}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-white space-y-2">
              <div className="w-full flex items-center justify-between px-2">
                <span className="text-[12px] text-slate-500 font-medium">
                  {t.passenger}:
                </span>
                <span className="text-[13px] font-bold text-slate-900">
                  {booking.passengerName || "You"}
                </span>
              </div>

              {booking.momoAccountName && (
                <div className="w-full pt-2 border-t border-slate-100 flex items-center justify-between px-2 text-[11.5px]">
                  <span className="text-slate-400 font-medium">
                    {t.momoAccount}:
                  </span>
                  <span className="font-semibold text-slate-700">
                    {booking.momoAccountName}
                  </span>
                </div>
              )}

              <div className="w-full pt-2 border-t border-slate-100 flex items-center justify-between px-2">
                <span className="text-[12px] text-slate-500 font-medium">
                  {t.totalPaid}:
                </span>
                <span className="text-[14px] font-black text-[#00B14F]">
                  {booking.totalAmount?.toLocaleString() ||
                    booking.trip?.price ||
                    "5,000"}{" "}
                  RWF
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {showTicketLimitPrompt && !isLoggedIn && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/50 px-5 py-8 backdrop-blur-sm">
          <motion.div initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            className="relative w-full max-w-sm rounded-[26px] border border-slate-200 bg-white p-6 text-center shadow-2xl"
            role="dialog" aria-modal="true" aria-labelledby="ticket-limit-title">
            <button type="button" aria-label="Close" onClick={() => setShowTicketLimitPrompt(false)}
              className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"><X size={18} /></button>
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#087A43]"><ShieldCheck size={25} /></div>
            <h2 id="ticket-limit-title" className="text-[19px] font-extrabold tracking-tight text-[#087A43]">Your 10 guest tickets are full</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-600">You’ve reached the limit of 10 tickets saved on this device. Create a free account or log in to save this ticket and keep all your journeys together.</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => router.push(`/user-login?mode=signup&redirect=${encodeURIComponent(`/ticket/${bookingId}`)}`)} className="h-11 rounded-xl border border-slate-900 bg-white text-[13px] font-extrabold text-slate-900 transition hover:bg-slate-50">Sign Up</button>
              <button type="button" onClick={() => router.push(`/user-login?mode=signin&redirect=${encodeURIComponent(`/ticket/${bookingId}`)}`)} className="h-11 rounded-xl bg-[#087A43] text-[13px] font-extrabold text-white transition hover:bg-[#066638]">Log In</button>
            </div>
            <button type="button" onClick={() => setShowTicketLimitPrompt(false)} className="mt-3 w-full py-2 text-[12px] font-semibold text-slate-500 hover:text-slate-800">Continue without saving</button>
          </motion.div>
        </div>
      )}

      {showAccountPrompt && !isLoggedIn && !showTicketLimitPrompt && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/45 px-5 py-8 backdrop-blur-sm">
          <motion.div initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            className="relative w-full max-w-sm rounded-[28px] border border-slate-200 bg-white p-5 shadow-2xl"
            role="dialog" aria-modal="true" aria-labelledby="account-prompt-title">
            <button type="button" aria-label="Close" onClick={dismissAccountPrompt}
              className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"><X size={18} /></button>
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#087A43]"><ShieldCheck size={25} /></div>
            <h2 id="account-prompt-title" className="pr-7 text-[19px] font-extrabold tracking-tight text-[#087A43]">Keep your journeys together</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-600">Create an account or log in to keep track of your tickets and make future journeys easier. You can also continue as a guest.</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => router.push(`/user-login?mode=signup&redirect=${encodeURIComponent(`/ticket/${bookingId}`)}`)} className="h-11 rounded-xl border border-slate-900 bg-white text-[13px] font-extrabold text-slate-900 transition hover:bg-slate-50">Sign Up</button>
              <button type="button" onClick={() => router.push(`/user-login?mode=signin&redirect=${encodeURIComponent(`/ticket/${bookingId}`)}`)} className="h-11 rounded-xl bg-[#087A43] text-[13px] font-extrabold text-white transition hover:bg-[#066638]">Log In</button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Action Buttons */}
      {!isPending && (
        <div className="max-w-md mx-auto px-3.5 mt-3">
          <div className="bg-white rounded-2xl p-2 shadow-sm border border-slate-200/70 flex items-center gap-2">
            <button
              onClick={handleDownload}
              disabled={isDownloading}
              className="flex-1 flex items-center justify-center gap-2 bg-[#00B14F] hover:bg-[#009643] text-white font-bold text-[13px] py-2.5 rounded-xl transition-colors active:scale-[0.98] disabled:opacity-50 shadow-sm cursor-pointer"
            >
              <Download size={15} />
              <span>{isDownloading ? t.downloading : t.downloadTicket}</span>
            </button>
            <button
              onClick={handleShare}
              className="flex-1 flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[13px] py-2.5 rounded-xl transition-colors active:scale-[0.98] cursor-pointer"
            >
              {shared ? (
                <Check size={15} className="text-emerald-600" />
              ) : (
                <Share2 size={15} />
              )}
              <span>{shared ? t.linkCopied : t.shareTicket}</span>
            </button>
          </div>
        </div>
      )}

      {/* About & Support Info */}
      <div className="max-w-md mx-auto px-3.5 mt-3 space-y-3">
        {!isPending && (
          <div className="bg-blue-50/70 border border-blue-100 rounded-2xl p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-blue-800 font-bold text-[13px]">
              <Info size={15} className="text-blue-600" />
              <span>{t.aboutTrip}</span>
            </div>
            <p className="text-[11.5px] text-blue-700/90 leading-relaxed">
              {t.tripDescription}
            </p>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200/70 p-3.5 space-y-2.5 shadow-sm">
          <div>
            <div className="text-[13px] font-bold text-slate-900">
              {t.needHelp} {operatorName}?
            </div>
            <p className="text-[11.5px] text-slate-500 leading-tight mt-0.5">
              {t.helpDesc(dynamicBranchPhone)}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              onClick={openWhatsApp}
              className="flex items-center justify-center gap-1.5 bg-[#00B14F] text-white font-bold text-[12.5px] py-2 rounded-xl hover:bg-[#009643] active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <MessageCircle size={15} /> {t.whatsapp}
            </button>
            <button
              onClick={callAgency}
              className="flex items-center justify-center gap-1.5 bg-slate-900 text-white font-bold text-[12.5px] py-2 rounded-xl hover:bg-slate-800 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <Phone size={15} /> {t.callAgency}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
