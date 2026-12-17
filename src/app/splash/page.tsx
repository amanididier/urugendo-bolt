"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { useApp } from "@/context/app-context";
import { t } from "@/lib/translations";
import Image from "next/image";
import { ArrowRight, ShieldCheck } from "lucide-react";

export default function SplashScreen() {
  const router = useRouter();
  const { language, setLanguage, setUserRole } = useApp();

  // PWA Install Prompt state
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [installHelp, setInstallHelp] = useState("");
  const [isOpeningBuy, setIsOpeningBuy] = useState(false);

  const continueAsPassenger = () => {
    if (typeof window !== "undefined")
      localStorage.setItem("urugendo_role", "passenger");
    setUserRole("passenger");
    router.push("/home");
  };

  // Listen for the beforeinstallprompt event
  useEffect(() => {
    // Warm the passenger search homepage before the user taps Buy Ticket.
    router.prefetch("/home");

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as any);

    };

    const handleAppInstalled = () => {

    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    // Cleanup on unmount
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      return;
    }
    const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    setInstallHelp(isIos
      ? (language === "RW" ? "Kanda Share muri Safari, uhitemo Add to Home Screen." : "In Safari, tap Share, then Add to Home Screen.")
      : (language === "RW" ? "Fungura menu ya browser uhitemo Install app cyangwa Add to Home Screen." : "Use your browser menu and choose Install app or Add to Home Screen."));
  };

  return (
    <div className="relative w-full min-h-[100dvh] overflow-hidden bg-[#0A1A12] touch-pan-y">
      <motion.div
        initial={{ scale: 1.05 }}
        animate={{ scale: 1 }}
        transition={{ duration: 4, ease: "easeOut" }}
        className="absolute inset-0 bg-[#0A1A12]"
      >
        <Image
          src={language === "RW" ? "/passenger-onboarding-kiny.jpeg" : "/passenger-onboarding-eng.jpeg"}
          alt={language === "RW" ? "Urugendo — urugendo rworoshye" : "Urugendo — easier bus journeys"}
          fill
          priority
          unoptimized
          sizes="100vw"
          className="object-contain opacity-100"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A1A12]/70 via-transparent to-transparent" />
      </motion.div>

      <div className="relative z-10 flex flex-col justify-between min-h-[100dvh] px-5 pt-[calc(env(safe-area-inset-top)+1rem)] pb-[calc(env(safe-area-inset-bottom)+1rem)] sm:p-6 text-white">
        <div className="flex justify-between items-center">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-md overflow-hidden ring-1 ring-white/30">
              <Image
                src="/urugendo-transparent-brand-logo.svg"
                alt="Urugendo"
                width={34}
                height={34}
                priority
                className="object-contain"
              />
            </div>
            <span className="font-extrabold tracking-tight text-lg">
              Urugendo
            </span>
          </div>

          <div className="flex bg-white/10 backdrop-blur-md p-1 rounded-full border border-white/15">
            {(["EN", "RW"] as const).map((lang) => (
              <button
                key={lang}
                onClick={() => setLanguage(lang)}
                className={`px-3 py-1 rounded-full text-[11px] font-extrabold transition-all cursor-pointer ${
                  language === lang
                    ? "bg-primary text-white shadow-sm"
                    : "text-white/70 hover:text-white"
                }`}
              >
                {lang}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4 sm:space-y-6 mb-1">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-xs font-bold backdrop-blur-md">
            <ShieldCheck size={14} />
            {language === "RW"
              ? "Porogaramu ya Mbere mu Rwanda"
              : "#1 Bus Booking in Rwanda"}
          </div>

          <h1 className="text-[clamp(1.8rem,8vw,2.125rem)] font-black leading-[1.08] tracking-tight">
            {language === "RW"
              ? "Urugendo rwawe rwose, mu ntoki zawe."
              : "Your journey across Rwanda, simplified."}
          </h1>

          <p className="text-[14px] text-white/80 leading-relaxed font-medium max-w-[320px]">
            {language === "RW"
              ? "Shakisha, gereranya kandi utegere bisi ku buryo bworoshye. Application yo gutegeraho bisi."
              : "Search, compare, and book express bus tickets for all routes instantly."}
          </p>

          <div className="space-y-3 pt-2">
            <button
              onClick={() => {
                if (isOpeningBuy) return;
                if (typeof navigator !== "undefined") navigator.vibrate?.(18);
                setIsOpeningBuy(true);
                router.push("/home");
              }}
              disabled={isOpeningBuy}
              className="w-full min-h-13 bg-primary text-white font-extrabold text-[15px] rounded-2xl shadow-lg shadow-primary/30 flex items-center justify-center gap-2.5 active:scale-[0.97] active:brightness-95 transition-[transform,filter,opacity] duration-150 disabled:opacity-80 cursor-pointer"
            >
              <span>{isOpeningBuy ? (language === "RW" ? "Birafunguka..." : "Opening...") : (language === "RW" ? "Gura itike" : "Buy ticket")}</span>
              <ArrowRight size={18} />
            </button>
            <button
              onClick={handleInstallApp}
              className="w-full min-h-13 bg-white/10 border border-white/25 text-white font-extrabold text-[15px] rounded-2xl flex items-center justify-center gap-2.5 active:scale-[0.97] active:brightness-110 transition-[transform,filter] duration-150 cursor-pointer"
            >
              <span>{language === "RW" ? "Manura app" : "Download app"}</span>
              <ArrowRight size={18} />
            </button>
          </div>

          

          {installHelp && <p className="text-center text-xs text-white/80">{installHelp}</p>}


        </div>
      </div>
    </div>
  );
}