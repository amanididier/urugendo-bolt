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
    <main className="relative min-h-[100dvh] h-[100dvh] w-full overflow-hidden bg-black">
      <Image
        src={isKinyarwanda ? "/Agency-onboarding-kiny (2).jpeg" : "/agency-onboarding-eng.jpeg"}
        alt={isKinyarwanda ? "Urugendo — onboarding y'ibigo" : "Urugendo agency onboarding"}
        fill
        priority
        sizes="100vw"
        className="object-contain"
      />
      <div className="absolute right-4 top-[max(14px,env(safe-area-inset-top))] z-10 flex rounded-full border border-white/40 bg-black/35 p-1 text-[11px] font-bold text-white backdrop-blur-md">
        {(["EN", "RW"] as const).map((lang) => (
          <button key={lang} type="button" onClick={() => setLanguage(lang)} aria-pressed={language === lang}
            className={`rounded-full px-3 py-1.5 transition ${language === lang ? "bg-white text-slate-900" : "text-white"}`}>
            {lang}
          </button>
        ))}
      </div>
    </main>
  );
}
