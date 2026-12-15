"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Bus, Download, Smartphone, ShieldCheck, X, ArrowRight } from "lucide-react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export default function AgencyPortalEntry() {
  const router = useRouter();
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [showInstall, setShowInstall] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    const isIosDevice = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIos(isIosDevice);
    if (isStandalone) return;

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
      setShowInstall(true);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    // Show install guidance on portal visits even where the browser does not expose
    // the native prompt (notably iOS Safari).
    const timer = window.setTimeout(() => setShowInstall(true), 900);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.clearTimeout(timer);
    };
  }, []);

  const install = async () => {
    if (installEvent) {
      await installEvent.prompt();
      await installEvent.userChoice;
      setInstallEvent(null);
      setShowInstall(false);
      return;
    }
    setShowInstall(true);
  };

  return (
    <main className="relative min-h-[100dvh] w-full overflow-hidden bg-[#F7FAF8] text-slate-900">
      <div className="absolute inset-x-0 top-0 h-2 bg-[#00B85C]" />
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-[520px] flex-col px-6 pb-8 pt-[max(28px,env(safe-area-inset-top))]">
        <header className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#00B85C] text-white shadow-lg shadow-emerald-200">
            <Bus size={23} strokeWidth={2.4} />
          </div>
          <div>
            <p className="text-[19px] font-extrabold tracking-tight">Urugendo</p>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Agency workspace</p>
          </div>
        </header>

        <section className="flex flex-1 flex-col justify-center py-12">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }}>
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-white px-3 py-2 text-xs font-bold text-emerald-700 shadow-sm">
              <ShieldCheck size={15} /> Secure partner access
            </div>
            <h1 className="max-w-[420px] text-[clamp(2.4rem,10vw,3.5rem)] font-extrabold leading-[1.04] tracking-[-0.055em]">
              Welcome to your agency dashboard.
            </h1>
            <p className="mt-5 max-w-[390px] text-[15px] leading-7 text-slate-500">
              Manage your agency operations, schedules and passenger journeys in one place. Sign in with your authorized agency account to continue.
            </p>
            <button onClick={() => router.push("/agency/agency-login")} className="mt-9 flex min-h-14 w-full items-center justify-center gap-3 rounded-2xl bg-[#00B85C] px-5 text-[15px] font-extrabold text-white shadow-lg shadow-emerald-200 transition active:scale-[0.98]">
              Agency login <ArrowRight size={19} />
            </button>
            <button onClick={install} className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 active:scale-[0.98]">
              <Download size={17} /> Install agency app
            </button>
            <p className="mt-5 text-center text-xs text-slate-400">For authorized agency staff only</p>
          </motion.div>
        </section>

        <footer className="pb-[env(safe-area-inset-bottom)] text-center text-[11px] font-medium text-slate-400">
          © {new Date().getFullYear()} Urugendo · Partner portal
        </footer>
      </div>

      <AnimatePresence>
        {showInstall && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/45 p-3 sm:items-center" onClick={() => setShowInstall(false)}>
            <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ type: "spring", damping: 27, stiffness: 300 }} onClick={(e) => e.stopPropagation()} className="w-full max-w-[440px] rounded-[28px] bg-white p-6 pb-[max(24px,env(safe-area-inset-bottom))] shadow-2xl">
              <div className="mb-5 flex items-start justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#00B85C]"><Smartphone size={24} /></div>
                <button aria-label="Close install instructions" onClick={() => setShowInstall(false)} className="rounded-full p-2 text-slate-400 hover:bg-slate-100"><X size={19} /></button>
              </div>
              <h2 className="text-xl font-extrabold tracking-tight">Install the agency app</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">Add Urugendo to your home screen for quick, app-like access to your agency workspace.</p>
              {installEvent ? (
                <button onClick={install} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#00B85C] px-4 font-bold text-white"><Download size={17} /> Install now</button>
              ) : ios ? (
                <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-600">
                  In Safari, tap <strong>Share</strong>, then choose <strong>Add to Home Screen</strong> and tap <strong>Add</strong>.
                </div>
              ) : (
                <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-600">
                  Open your browser menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. If that option is unavailable, try Chrome and make sure the site is open over HTTPS.
                </div>
              )}
              <button onClick={() => setShowInstall(false)} className="mt-3 min-h-11 w-full rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-50">Maybe later</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
