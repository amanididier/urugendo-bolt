"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Download, ArrowRight } from "lucide-react";
import { useApp } from "@/context/app-context";
import { supabase } from "@/lib/supabase-agency";
import { getStoredManager } from "@/lib/managerAuth";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export default function AgencyPortalEntry() {
  const router = useRouter();
  const { language, setLanguage } = useApp();
  const isKinyarwanda = language === "RW";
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
        const manager = getStoredManager();
        if (manager) {
          router.replace("/manager");
          return;
        }
        const { data: { session } } = await supabase.auth.getSession();
        if (!active) return;
        if (session?.user) router.replace("/agency/dashboard");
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
    setInstallHelp(isKinyarwanda
      ? (isIos ? "Kanda Share muri Safari, uhitemo Add to Home Screen." : "Fungura menu ya browser uhitemo Install app cyangwa Add to Home Screen.")
      : (isIos ? "In Safari, tap Share, then Add to Home Screen." : "Use your browser menu and choose Install app or Add to Home screen."));
  };

  if (checkingAccess) {
    return <main className="min-h-[100dvh] bg-[#F7FAF8] flex items-center justify-center text-sm text-slate-500">{isKinyarwanda ? "Turafungura aho mukorera..." : "Opening your agency workspace…"}</main>;
  }

  return (
    <main className="min-h-[100dvh] w-full bg-[#F7FAF8] text-slate-900">
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-[520px] flex-col px-5 pb-6 pt-[max(14px,env(safe-area-inset-top))]">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 p-1 shadow-sm">
              <Image src="/urugendo-transparent-brand-logo.svg" alt="Urugendo" width={36} height={36} className="h-full w-full object-contain" />
            </div>
            <div className="flex items-center gap-2">
              <p className="text-[16px] font-bold tracking-tight">Urugendo</p>
              <span className="text-[11px] text-slate-400">{isKinyarwanda ? "Ibigo bitwara abagenzi" : "Agency"}</span>
            </div>
          </div>
          <div className="flex rounded-full border border-slate-200 bg-white p-1 text-[11px] font-bold">
            {(["EN", "RW"] as const).map((lang) => (
              <button key={lang} type="button" onClick={() => setLanguage(lang)} aria-pressed={language === lang}
                className={`rounded-full px-3 py-1.5 transition ${language === lang ? "bg-[#00B85C] text-white" : "text-slate-500"}`}>
                {lang}
              </button>
            ))}
          </div>
        </header>

        <section className="flex flex-1 flex-col justify-center py-6">
          <div className="mb-6 overflow-hidden rounded-[26px] bg-white shadow-sm">
            <Image
              src={isKinyarwanda ? "/Agency-onboarding-kiny (2).jpeg" : "/agency-onboarding-eng.jpeg"}
              alt={isKinyarwanda ? "Urugendo — genzura booking zawe mu buryo bworoshye" : "Urugendo agency booking"}
              width={1200}
              height={1200}
              priority
              sizes="(max-width: 520px) 100vw, 520px"
              className="h-auto w-full object-cover"
            />
          </div>
          <div className="max-w-[420px]">
            <h1 className="text-[clamp(2rem,9vw,3rem)] font-bold leading-[1.08] tracking-[-0.045em]">
              {isKinyarwanda ? "Genzura booking zawe mu buryo bworoshye." : "Manage bookings effortlessly."}
            </h1>
            <p className="mt-3 max-w-[390px] text-[14px] leading-6 text-slate-500">
              {isKinyarwanda ? "Korohereza abagenzi kubona no gutumiza imyanya kuri serivisi zanyu." : "Make it easier for passengers to discover and book your available trips."}
            </p>
            <button onClick={() => router.push("/agency/agency-login")}
              className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#00B85C] px-5 text-[14px] font-semibold text-white transition active:scale-[0.99]">
              {isKinyarwanda ? "Injira muri konti y'ikigo" : "Agency sign in"} <ArrowRight size={17} />
            </button>
            {!isInstalled && (
              <button onClick={install}
                className="mt-2.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.99]">
                <Download size={16} /> {isKinyarwanda ? "Shyira app muri telefoni" : "Install agency app"}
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
