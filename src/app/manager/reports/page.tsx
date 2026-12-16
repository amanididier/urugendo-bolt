"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, Download, FileSpreadsheet, RefreshCw, Search, Share2 } from "lucide-react";
import { fetchAgencyBranches, type BranchRecord } from "@/lib/branchService";
import { fetchBookingsByBranch } from "@/lib/api";
import { getStoredManager } from "@/lib/managerAuth";
import type { Booking } from "@/lib/types";
import { isVerifiedDigitalBooking } from "@/lib/manifestMath";

type Period = "day" | "month" | "year";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kigali" }).format(new Date());

export default function ManagerReportsPage() {
  const router = useRouter();
  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [selectedBranch, setSelectedBranch] = useState("all");
  const [selectedDate, setSelectedDate] = useState(today());
  const [period, setPeriod] = useState<Period>("day");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [manager, setManager] = useState<ReturnType<typeof getStoredManager>>(null);

  const load = useCallback(async () => {
    const savedManager = getStoredManager();
    if (!savedManager) { router.replace("/agency/agency-login"); return; }
    setLoading(true);
    try {
      const agencyBranches = await fetchAgencyBranches(savedManager.agencyName);
      setBranches(agencyBranches);
      const rows = await Promise.all(agencyBranches.map((branch) => fetchBookingsByBranch(branch.id)));
      const unique = new Map<string, Booking>();
      rows.flat().forEach((booking) => { if (booking?.id) unique.set(booking.id, booking); });
      setBookings([...unique.values()]);
    } catch (error) {
      console.error("[manager reports] failed to load:", error);
      setBookings([]);
    } finally { setLoading(false); }
  }, [router]);

  useEffect(() => {
    const savedManager = getStoredManager();
    if (!savedManager) { router.replace("/agency/agency-login"); return; }
    setManager(savedManager);
    void load();
  }, [load, router]);

  const filtered = useMemo(() => bookings.filter((booking) => {
    if (!isVerifiedDigitalBooking(booking)) return false;
    const dateValue = (booking as any).createdAt || (booking as any).bookingDate || (booking as any).created_at;
    if (dateValue) {
      const date = new Date(dateValue).toISOString().slice(0, 10);
      if (period === "day" && date !== selectedDate) return false;
      if (period === "month" && date.slice(0, 7) !== selectedDate.slice(0, 7)) return false;
      if (period === "year" && date.slice(0, 4) !== selectedDate.slice(0, 4)) return false;
    }
    const branchId = (booking as any).branchId || (booking as any).branch_id;
    if (selectedBranch !== "all" && branchId !== selectedBranch) return false;
    const query = search.trim().toLowerCase();
    if (!query) return true;
    const route = typeof booking.trip === "object" && booking.trip ? `${(booking.trip as any).from || ""} ${(booking.trip as any).to || ""}` : "";
    return [booking.id, (booking as any).passengerName, (booking as any).passenger_name, route, (booking as any).seatNumber, (booking as any).seat]
      .some((value) => String(value || "").toLowerCase().includes(query));
  }), [bookings, selectedDate, period, selectedBranch, search]);

  const exportCsv = () => {
    const rows = [
      ["Booking ID", "Passenger", "Route", "Seat", "Status", "Date"],
      ...filtered.map((b) => {
        const dateValue = (b as any).createdAt || (b as any).bookingDate || (b as any).created_at || selectedDate;
        const route = typeof b.trip === "object" && b.trip ? `${(b.trip as any).from || ""} to ${(b.trip as any).to || ""}` : "";
        return [b.id, (b as any).passengerName || (b as any).passenger_name || "", route, (b as any).seatNumber || (b as any).seat || "", b.status || "confirmed", new Date(dateValue).toISOString().slice(0, 10)];
      }),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = `urugendo-bookings-${selectedDate}.csv`; link.click();
    URL.revokeObjectURL(url);
  };

  const shareSummary = () => {
    const branch = selectedBranch === "all" ? "All branches" : branches.find((b) => b.id === selectedBranch)?.name || "Selected branch";
    const message = `Urugendo booking report\nAgency: ${manager?.agencyName || ""}\nBranch: ${branch}\nPeriod: ${selectedDate} (${period})\nBookings through Urugendo: ${filtered.length}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank");
  };

  if (!manager) return null;

  return (
    <main className="min-h-screen bg-surface-secondary text-text-primary pb-24 font-sans">
      <header className="sticky top-0 z-30 bg-primary text-white shadow-card">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            <button onClick={() => router.push("/manager")} className="rounded-xl bg-white/15 p-2.5"><ArrowLeft size={18} /></button>
            <div><p className="text-[10px] font-bold uppercase tracking-widest text-white/75">Branch manager</p><h1 className="text-lg font-black">Urugendo Reports</h1></div>
          </div>
          <button onClick={() => void load()} className="rounded-xl bg-white/15 p-2.5" aria-label="Refresh reports"><RefreshCw size={17} /></button>
        </div>
      </header>

      <section className="mx-auto max-w-5xl space-y-4 px-4 py-5">
        <div className="rounded-2xl border border-border bg-white p-4 shadow-sm space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold"><CalendarDays size={17} className="text-primary" /> Booking period</div>
          <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2.5 text-sm font-semibold" />
          <div className="grid grid-cols-3 gap-2">
            {(["day", "month", "year"] as const).map((value) => <button key={value} onClick={() => setPeriod(value)} className={`rounded-xl py-2 text-xs font-bold capitalize ${period === value ? "bg-primary text-white" : "bg-surface-secondary text-text-muted"}`}>{value}</button>)}
          </div>
          <select value={selectedBranch} onChange={(e) => setSelectedBranch(e.target.value)} className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-semibold">
            <option value="all">All branches</option>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-secondary px-3 py-2.5"><Search size={16} className="text-text-muted" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search passenger, route or booking..." className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></div>
        </div>

        <div className="rounded-3xl bg-primary p-5 text-white shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-white/75">Bookings made through Urugendo</p>
          <p className="mt-2 text-4xl font-black tabular-nums">{loading ? "—" : filtered.length.toLocaleString()}</p>
          <p className="mt-1 text-xs text-white/75">{selectedBranch === "all" ? "Across all agency branches" : branches.find((b) => b.id === selectedBranch)?.name}</p>
        </div>

        <div className="flex gap-2">
          <button onClick={exportCsv} disabled={loading} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-white py-3 text-xs font-bold"><Download size={15} /> Export CSV</button>
          <button onClick={shareSummary} disabled={loading} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-xs font-bold text-white"><Share2 size={15} /> Share summary</button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-4 py-3"><h2 className="text-sm font-extrabold">Booking records</h2><span className="text-[10px] font-bold text-text-muted">{filtered.length} records</span></div>
          {loading ? <p className="p-6 text-center text-sm text-text-muted">Loading booking records…</p> : filtered.length === 0 ? <p className="p-8 text-center text-sm text-text-muted">No Urugendo bookings found for this period.</p> : <div className="divide-y divide-border">{filtered.map((booking) => { const route = typeof booking.trip === "object" && booking.trip ? `${(booking.trip as any).from || "—"} → ${(booking.trip as any).to || "—"}` : "Route details unavailable"; const dateValue = (booking as any).createdAt || (booking as any).bookingDate || (booking as any).created_at; return <div key={booking.id} className="flex items-center justify-between gap-3 px-4 py-3"><div className="min-w-0"><p className="truncate text-xs font-bold">{(booking as any).passengerName || (booking as any).passenger_name || "Passenger"}</p><p className="mt-0.5 truncate text-[11px] text-text-muted">{route} · Seat {(booking as any).seatNumber || (booking as any).seat || "—"}</p><p className="mt-0.5 text-[10px] text-text-muted">{dateValue ? new Date(dateValue).toLocaleDateString() : "Date unavailable"}</p></div><span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">{booking.status || "confirmed"}</span></div>; })}</div>}
        </div>
      </section>

      <nav className="fixed bottom-0 left-0 right-0 z-40 flex justify-around border-t border-border bg-white/95 px-5 py-2 backdrop-blur-lg">
        <button onClick={() => router.push("/manager")} className="flex flex-col items-center gap-1 px-4 py-1 text-text-muted"><span className="text-[10px] font-bold">Dashboard</span></button>
        <button className="flex flex-col items-center gap-1 px-4 py-1 text-primary"><FileSpreadsheet size={18} /><span className="text-[10px] font-bold">Reports</span></button>
      </nav>
    </main>
  );
}
