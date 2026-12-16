"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, ArrowRight } from "lucide-react";
import { supabase } from "@/lib/supabase-agency";
import { getStoredManager } from "@/lib/managerAuth";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export default function AgencyPortalEntry() {
  const router = useRouter();
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [installHelp, setInstallHelp] = useState("");
  const [checkingAccess, setCheckingAccess] = useState(true);

  useEffect(() => {
    let active = true;
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    const restoreAgencyAccess = async () => {
      try {
        // Managers use the signed manager session established by the manager portal.
        const manager = getStoredManager();
        if (manager) {
          router.replace("/manager");
          return;
        }

        // Agents use Supabase's persistent auth session; local display flags are not proof of login.
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) return;
        const email = (session.user.email || "").trim().toLowerCase();
        const [{ data: profile }, { data: agent }] = await Promise.all([
          supabase.from("profiles").select("status, role").eq("id", session.user.id).maybeSingle(),
          email
            ? supabase.from("agency_agents").select("status, is_approved").eq("email", email).maybeSingle()
            : Promise.resolve({ data: null }),
        ]);
        if (!active) return;
        const approved = profile?.status === "approved" || agent?.status === "approved" || agent?.is_approved === true;
        if (approved) router.replace("/agency/dashboard");
      } catch (error) {
        console.warn("[agency] session restore check failed:", error);
      } finally {
        if (active) setCheckingAccess(false);
      }
    };

    restoreAgencyAccess();
    return () => {
      active = false;
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, [router]);

  const install = async () => {
    if (installEvent) {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === "accepted") setIsInstalled(true);
      setInstallEvent(null);
      return;
    }
    const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    setInstallHelp(isIos
      ? "In Safari, tap Share, then Add to Home Screen."
      : "Use your browser menu and choose Install app or Add to Home screen.");
  };

  if (checkingAccess) {
    return <main className="min-h-[100dvh] bg-[#F7FAF8] flex items-center justify-center text-sm text-slate-500">Opening your agency workspace…</main>;
  }

  return (
    <main className="min-h-[100dvh] w-full bg-[#F7FAF8] text-slate-900">
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-[520px] flex-col px-5 pb-6 pt-[max(14px,env(safe-area-inset-top))]">
        <header className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 p-1 shadow-sm">
            <img src="/urugendo-transparent-brand-logo.svg" alt="Urugendo" className="h-full w-full object-contain" />
          </div>
          <div className="flex items-center gap-2">
            <p className="text-[16px] font-bold tracking-tight">Urugendo</p>
            <span className="text-[11px] text-slate-400">Agency</span>
          </div>
        </header>

        <section className="flex flex-1 flex-col justify-center py-8">
          <div className="max-w-[420px]">
            <h1 className="text-[clamp(2rem,9vw,3rem)] font-bold leading-[1.08] tracking-[-0.045em]">
              Your agency workspace.
            </h1>
            <p className="mt-4 max-w-[390px] text-[14px] leading-6 text-slate-500">
              Sign in to manage schedules, branches and passenger journeys.
            </p>
            <button
              onClick={() => router.push("/agency/agency-login")}
              className="mt-7 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#00B85C] px-5 text-[14px] font-semibold text-white transition active:scale-[0.99]"
            >
              Agency sign in <ArrowRight size={17} />
            </button>
            {!isInstalled && (
              <button
                onClick={install}
                className="mt-2.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.99]"
              >
                <Download size={16} /> Install agency app
              </button>
            )}
            {installHelp && <p className="mt-3 text-center text-xs text-slate-500">{installHelp}</p>}
          </div>
        </section>

        <footer className="text-center text-[10px] text-slate-400">
          © {new Date().getFullYear()} Urugendo
        </footer>
      </div>
    </main>
  );
}
