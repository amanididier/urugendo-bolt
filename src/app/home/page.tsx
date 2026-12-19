"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import { format } from "date-fns";
import {
  Bell,
  ArrowRightLeft,
  MapPin,
  Clock,
  Zap,
  Search,
} from "lucide-react";
import { useApp } from "@/context/app-context";
import { formatPrice } from "@/lib/data";
import { fetchTrips, fetchPopularRoutes } from "@/lib/api";
import type { Trip } from "@/lib/types";
import { Route } from "@/lib/types";
import { t } from "@/lib/translations";
import { useNotifications } from "@/lib/notifications";

export default function HomePage() {
  const router = useRouter();
  const {
    search,
    setSearch,
    setCityPickerOpen,
    setCityPickerField,
    setSelectedTrip,
    language,
    branchNames,
  } = useApp();

  const { unreadCount } = useNotifications();
  const [showPopup, setShowPopup] = useState(false);
  const [homePopularRoutes, setHomePopularRoutes] = useState<Route[]>([]);

  const openCityPicker = (field: "from" | "to") => {
    setCityPickerField(field);
    setCityPickerOpen(true);
  };

  const swapCities = () => {
    setSearch({ from: search.to, to: search.from });
  };

  const handleSearch = () => {
    if (search.from && search.to) {
      const isKnown =
        branchNames.includes(search.from) && branchNames.includes(search.to);
      if (!isKnown) {
        setShowPopup(true);
        return;
      }
      router.push("/search");
    }
  };

  const handleRouteClick = (route: Route) => {
    if (route.status === "coming_soon") {
      setShowPopup(true);
      return;
    }
    setSearch({ from: route.from, to: route.to });
    router.push("/search");
  };

  // Load homepage route suggestions without blocking the search experience.
  useEffect(() => {
    let active = true;
    fetchPopularRoutes().then((routes) => {
      if (active) setHomePopularRoutes(routes.slice(0, 3));
    }).catch((error) => {
      if (!active) return;
      console.error("Failed to load popular routes:", error);
      setHomePopularRoutes([]);
    });
    return () => { active = false; };
  }, []);

  return (
    <div className="bg-surface-secondary pb-[100px]">
      {/* Apple-style popup for upcoming/unknown branches */}
      <AnimatePresence>
        {showPopup && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end justify-center p-4">
            <motion.div
              initial={{ y: 100, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 100, opacity: 0 }}
              className="w-full max-w-md bg-white rounded-[32px] p-6 shadow-2xl text-center mb-4"
            >
              <div className="w-12 h-12 bg-primary/10 text-primary rounded-2xl flex items-center justify-center mx-auto mb-3 font-bold">
                <MapPin size={22} />
              </div>
              <h3 className="text-[17px] font-black text-slate-900 mb-1">
                Route Branch Notice
              </h3>
              <p className="text-[13px] text-slate-600 leading-relaxed mb-5">
                we are still starting but dont worry will be there soon
              </p>
              <button
                onClick={() => setShowPopup(false)}
                className="w-full h-12 bg-primary text-white font-bold text-[14px] rounded-2xl shadow-lg shadow-primary/25 cursor-pointer"
              >
                Got it
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="bg-primary pt-[40px] px-5 pb-7 rounded-b-[32px] relative overflow-hidden">
        <div className="absolute -top-20 -right-16 w-56 h-56 rounded-full bg-white/8" />
        <div className="absolute -bottom-12 -left-10 w-40 h-40 rounded-full bg-white/5" />

        <div className="relative flex items-center justify-between mb-5">
          <motion.div
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-2.5"
          >
            <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center p-1.5 shadow-sm overflow-hidden">
              <Image
                src="/urugendo-transparent-brand-logo.svg"
                alt="Urugendo"
                width={48}
                height={48}
                className="w-full h-full object-contain"
              />
            </div>
            <h1 className="text-[22px] font-extrabold text-white tracking-tight">
              Urugendo<span className="text-accent">.</span>
            </h1>
          </motion.div>
          <button
            onClick={() => router.push("/user-notifications")}
            className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center relative ring-1 ring-white/20 active:scale-90 transition-transform cursor-pointer"
          >
            <Bell size={20} className="text-white" />
            {unreadCount > 0 && (
              <div className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-accent border-2 border-primary" />
            )}
          </button>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
        >
          <p className="text-[14px] text-white/70 mb-0.5">
            {t("greeting", language).replace(" 👋", "")}{" "}
            <span aria-hidden="true" className="inline-block origin-[70%_70%] animate-[hand-wave_1.6s_ease-in-out_1]">👋</span>
          </p>
          <h2 className="text-[28px] font-extrabold text-white tracking-tight">
            {t("whereTo", language)}
          </h2>
        </motion.div>
      </div>

      {/* Search Card */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
        className="mx-4 -mt-5 bg-white rounded-[24px] p-4 mb-5 relative z-10 border border-border shadow-card-lg"
      >
        <button
          onClick={() => openCityPicker("from")}
          className="w-full flex items-center gap-3 py-2.5 active:opacity-60 transition-opacity cursor-pointer"
        >
          <div className="w-3.5 h-3.5 rounded-full bg-primary flex-shrink-0 ring-2 ring-primary/15" />
          <span
            className={`text-[15px] ${
              search.from
                ? "text-text-primary font-semibold"
                : "text-text-muted"
            }`}
          >
            {search.from || t("fromPlaceholder", language)}
          </span>
        </button>

        <div className="border-t border-dashed border-border relative">
          <button
            onClick={swapCities}
            className="absolute right-0 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-primary text-white flex items-center justify-center z-10 active:scale-90 active:rotate-180 transition-all shadow-primary cursor-pointer"
          >
            <ArrowRightLeft size={14} />
          </button>
        </div>

        <button
          onClick={() => openCityPicker("to")}
          className="w-full flex items-center gap-3 py-2.5 active:opacity-60 transition-opacity cursor-pointer"
        >
          <div className="w-3.5 h-3.5 rounded-full bg-accent flex-shrink-0 ring-2 ring-accent/15" />
          <span
            className={`text-[15px] ${
              search.to ? "text-text-primary font-semibold" : "text-text-muted"
            }`}
          >
            {search.to || t("toPlaceholder", language)}
          </span>
        </button>

        <div className="border-t border-border" />

        <div className="flex items-center gap-3 py-2.5">
          <div className="flex-1 flex items-center gap-2 bg-surface-secondary rounded-xl px-3 py-2.5">
            <Clock size={16} className="text-primary" />
            <span className="text-[14px] text-text-secondary font-medium">
              {format(
                new Date(search.date || new Date().toISOString()),
                "MMM dd, yyyy",
              )}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() =>
                setSearch({ passengers: Math.max(1, search.passengers - 1) })
              }
              className="w-8 h-8 rounded-full bg-surface-secondary flex items-center justify-center text-primary text-[18px] font-bold active:scale-90 transition-all cursor-pointer"
            >
              −
            </button>
            <span className="text-[15px] font-bold text-text-primary w-5 text-center">
              {search.passengers}
            </span>
            <button
              onClick={() =>
                setSearch({ passengers: Math.min(10, search.passengers + 1) })
              }
              className="w-8 h-8 rounded-full bg-surface-secondary flex items-center justify-center text-primary text-[18px] font-bold active:scale-90 transition-all cursor-pointer"
            >
              +
            </button>
          </div>
        </div>

        <button
          onClick={handleSearch}
          disabled={!search.from || !search.to}
          className={`w-full h-12 rounded-2xl font-bold text-white text-[15px] mt-1 flex items-center justify-center gap-2 transition-all cursor-pointer ${
            search.from && search.to
              ? "bg-primary shadow-primary active:scale-[0.97]"
              : "bg-primary/25 text-primary/50 cursor-not-allowed"
          }`}
        >
          <Search size={16} />
          {t("searchBuses", language)}
        </button>
      </motion.div>

      {/* Popular Routes */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.25 }}
        className="mb-6"
      >
        <div className="flex items-center justify-between px-5 mb-3">
          <div className="flex items-center gap-2">
            <div className="w-1 h-5 rounded-full bg-primary" />
            <h3 className="text-[17px] font-bold text-text-primary">
              {t("popularRoutes", language)}
            </h3>
          </div>
          <button className="text-[13px] text-primary font-semibold cursor-pointer">
            {t("seeAll", language)}
          </button>
        </div>
        <div
          className="flex gap-3 px-5 overflow-x-auto pb-1"
          style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        >
          {homePopularRoutes.map((route, i) => (
            <motion.button
              key={route.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 + i * 0.05 }}
              onClick={() => handleRouteClick(route)}
              className={`flex-shrink-0 rounded-2xl border p-4 min-w-[160px] active:scale-[0.97] transition-transform text-left cursor-pointer ${
                route.status === "coming_soon"
                  ? "bg-gray-50 border-gray-200 opacity-60"
                  : "bg-white border-border shadow-card hover:shadow-card-lg"
              }`}
            >
              <div className="flex items-center gap-2 mb-2.5">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                    route.status === "coming_soon"
                      ? "bg-gray-200"
                      : "bg-primary-light"
                  }`}
                >
                  <MapPin
                    size={14}
                    className={
                      route.status === "coming_soon"
                        ? "text-gray-400"
                        : "text-primary"
                    }
                  />
                </div>
                <span
                  className={`text-[13px] font-bold ${
                    route.status === "coming_soon"
                      ? "text-gray-400"
                      : "text-text-primary"
                  }`}
                >
                  {route.from} → {route.to}
                </span>
              </div>
              {route.status === "coming_soon" ? (
                <div className="text-[12px] text-gray-400 font-medium">
                  Soon Available
                </div>
              ) : (
                <>
                  <div className="text-[20px] font-extrabold text-primary">
                    {formatPrice(route.price)}
                  </div>
                  <div className="text-[12px] text-text-muted mt-1">
                    {route.duration}
                  </div>
                </>
              )}
            </motion.button>
          ))}
        </div>
      </motion.div>

    </div>
  );
}
