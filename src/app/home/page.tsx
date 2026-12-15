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
  Navigation,
  Search,
  Building2,
} from "lucide-react";
import { useApp } from "@/context/app-context";
import { supabase } from "@/lib/supabase";
import { formatPrice, fetchDatabaseBranches } from "@/lib/data";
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
  const [currentLocation, setCurrentLocation] = useState<string | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [showPopup, setShowPopup] = useState(false);
  const [cityCount, setCityCount] = useState<number>(0);
  const [agencyCount, setAgencyCount] = useState<number>(0);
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

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setCurrentLocation(null);
      return;
    }

    setLocationLoading(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          // Resolve the user's actual coordinates to the district for the From field.
          const params = new URLSearchParams({
            format: "jsonv2",
            lat: String(coords.latitude),
            lon: String(coords.longitude),
            zoom: "10",
            addressdetails: "1",
          });
          const response = await fetch(
            `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
            { headers: { "Accept-Language": "en" } },
          );
          if (!response.ok) throw new Error("Could not resolve your district");

          const result = await response.json();
          const address = result.address || {};
          const district =
            address.city_district ||
            address.state_district ||
            address.county ||
            address.municipality;

          if (typeof district !== "string" || !district.trim()) {
            throw new Error("No district found for this location");
          }

          const districtName = district.replace(/\s+District$/i, "").trim();
          setCurrentLocation(districtName);
          setSearch({ from: districtName });
        } catch (error) {
          console.error("Unable to determine current district:", error);
          setCurrentLocation(null);
        } finally {
          setLocationLoading(false);
        }
      },
      (error) => {
        console.warn("Location permission or lookup failed:", error.message);
        setLocationLoading(false);
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
    );
  };

  // Load dynamic stats for home page
  useEffect(() => {
    async function loadHomeStats() {
      try {
        // Get branches count (cities covered)
        const branches = await fetchDatabaseBranches();
        const cityCount = new Set(branches.map(b => b.split(',')[0].trim())).size; // Simplified distinct cities

        // Get agencies count (operators)
        const { data: operatorsData } = await supabase
          .from("operators")
          .select("id");
        const agencyCount = operatorsData?.length || 0;

        setCityCount(cityCount > 0 ? cityCount : 5); // fallback
        setAgencyCount(agencyCount > 0 ? agencyCount : 3); // fallback

        // Get popular routes for home page (top 3 by some criteria - for now just get some routes)
        const popularRoutesData = await fetchPopularRoutes();
        setHomePopularRoutes(popularRoutesData.slice(0, 3));
      } catch (error) {
        console.error("Failed to load home stats:", error);
        // Set fallbacks
        setCityCount(5);
        setAgencyCount(3);
        setHomePopularRoutes([]);
      }
    }

    loadHomeStats();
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
      <div className="bg-primary pt-[56px] px-5 pb-7 rounded-b-[32px] relative overflow-hidden">
        <div className="absolute -top-20 -right-16 w-56 h-56 rounded-full bg-white/8" />
        <div className="absolute -bottom-12 -left-10 w-40 h-40 rounded-full bg-white/5" />

        <div className="relative flex items-center justify-between mb-5">
          <motion.div
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-2.5"
          >
            <div className="w-9 h-9 rounded-full bg-white/15 p-0.5 ring-1 ring-white/20">
              <Image
                src="https://assets.kiloapps.io/user_465c60a0-3d95-4712-ac67-4db616199442/5acef383-25d7-4044-8ec7-b13e367e211c/e80493e1-eb86-4e45-bc74-de15449a3015.jpg"
                alt="Urugendo"
                width={34}
                height={34}
                className="rounded-full"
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
            {t("greeting", language)}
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

        <div className="border-t border-dashed border-border" />
        <button
          onClick={useMyLocation}
          disabled={locationLoading}
          className="w-full flex items-center justify-center gap-2 py-2.5 text-primary text-[13px] font-medium active:opacity-60 transition-opacity cursor-pointer"
        >
          <Navigation size={14} />
          <span>
            {locationLoading
              ? "Getting location..."
              : currentLocation
                ? `Book from my location (${currentLocation})`
                : "Use my current location"}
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

      {/* Quick Info Strip */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="flex gap-2 px-4 mb-6"
      >
        {[
          {
            icon: <MapPin size={14} />,
            label: `${cityCount} ${t("cities", language)}`,
            bg: "bg-primary-light",
            color: "text-primary",
          },
          {
            icon: <Building2 size={14} />,
            label: `${agencyCount} ${t("agencies", language)}`,
            bg: "bg-amber-50",
            color: "text-accent",
          },
          {
            icon: <Clock size={14} />,
            label: "24/7",
            bg: "bg-blue-50",
            color: "text-blue-600",
          },
        ].map((item, i) => (
          <div
            key={i}
            className={`flex-1 flex items-center justify-center gap-1.5 ${item.bg} rounded-xl py-2.5`}
          >
            <span className={item.color}>{item.icon}</span>
            <span className={`text-[12px] font-bold ${item.color}`}>
              {item.label}
            </span>
          </div>
        ))}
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
