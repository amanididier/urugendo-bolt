"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import Image from "next/image";
import { ChevronLeft, MapPin, Users } from "lucide-react";
import { useApp } from "@/context/app-context";
import { formatPrice } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { Trip } from "@/lib/types";
import { t } from "@/lib/translations";
import { format } from "date-fns";

type FilterKey = "all" | "earliest" | "cheapest" | "ac" | "wifi";

const filters: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "earliest", label: "Earliest" },
  { key: "cheapest", label: "Cheapest" },
  { key: "ac", label: "⚡ AC" },
  { key: "wifi", label: "📶 WiFi" },
];

const cleanStationName = (name: string) =>
  name
    .toLowerCase()
    .replace(/branch|station/g, "")
    .trim();

const isDepartureTimeValid = (tripDate?: string, departureTime?: string) => {
  if (!departureTime) return true;

  const now = new Date();
  const todayStr = format(now, "yyyy-MM-dd");

  if (tripDate && tripDate > todayStr) return true;
  if (tripDate && tripDate < todayStr) return false;

  const [depHours, depMins] = departureTime.split(":").map(Number);
  if (isNaN(depHours) || isNaN(depMins)) return true;

  const currentHours = now.getHours();
  const currentMins = now.getMinutes();

  if (depHours > currentHours) return true;
  if (depHours === currentHours && depMins > currentMins) return true;

  return false;
};

export default function SearchPage() {
  const router = useRouter();
  const { search, setSelectedTrip, setSelectedSeat, language } = useApp();
  const [activeFilter, setActiveFilter] = useState<FilterKey>("all");
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!search?.from || !search?.to) return;
    let cancelled = false;
    setLoading(true);

    async function loadFilteredTrips() {
      try {
        const searchFromClean = cleanStationName(search.from);
        const searchToClean = cleanStationName(search.to);

        const { data: rawDbTrips, error: dbError } = await supabase
          .from("trips")
          .select("*, operator:operators(id,name,emoji,gradient)");

        if (!cancelled && !dbError && rawDbTrips && rawDbTrips.length > 0) {
          const matchedDbTrips = rawDbTrips.filter((t: any) => {
            const dbFrom = cleanStationName(t.route_from || t.from || "");
            const dbTo = cleanStationName(t.route_to || t.to || "");
            const dbDate = t.travel_date || t.travelDate || t.date;
            const depTime = t.departure_time || t.departureTime;

            // Strict exact match check to prevent cross-branch mixing (e.g. Kigali->Huye vs Musanze->Kigali)
            const matchesRoute =
              dbFrom === searchFromClean && dbTo === searchToClean;

            const matchesDate =
              !search.date || !dbDate || dbDate === search.date;
            const isUpcoming = isDepartureTimeValid(
              dbDate || search.date,
              depTime,
            );

            return matchesRoute && matchesDate && isUpcoming;
          });

          if (matchedDbTrips.length > 0) {
            setTrips(
              matchedDbTrips.map((t: any) => ({
                id: t.id,
                from: t.route_from || t.from,
                to: t.route_to || t.to,
                departureTime: t.departure_time || t.departureTime,
                arrivalTime: t.arrival_time || t.arrivalTime,
                price: t.price,
                availableSeats: t.available_seats ?? t.total_seats ?? 29,
                totalSeats: t.total_seats ?? 29,
                plateNumber: t.plate_number || t.plateNumber,
                operator: t.operator ? { id: t.operator.id, name: t.operator.name, emoji: t.operator.emoji, gradient: t.operator.gradient } : { id: "unknown", name: "Bus Operator", emoji: "🚌" },
                amenities: t.amenities || ["⚡", "📶"],
                duration: t.duration || "2h 30m",
                terminalFrom: t.route_from || t.from,
                terminalTo: t.route_to || t.to,
                busType: t.bus_type || t.busType,
              })),
            );
            setLoading(false);
            return;
          }
        }

        // Batch 3: no DB rows matched. Show honest empty state.
        // Do NOT fall back to getTripsForRoute (returns []) or any other
        // synthesized trips — never show fake departures to users.
        if (!cancelled) {
          setTrips([]);
        }
      } catch (err) {
        console.error("Failed to load available trips:", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadFilteredTrips();

    return () => {
      cancelled = true;
    };
  }, [search?.from, search?.to, search?.date]);

  if (!search?.from || !search?.to) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-white px-6 pb-20">
        <div className="text-4xl mb-4">🔍</div>
        <h2 className="text-[20px] font-bold text-text-primary mb-2">
          {t("noRoute", language)}
        </h2>
        <p className="text-[14px] text-text-muted text-center mb-6">
          {t("goBackHome", language)}
        </p>
        <button
          onClick={() => router.push("/home")}
          className="px-6 py-2.5 rounded-full bg-primary text-white font-bold text-[14px]"
        >
          {t("backToHome", language)}
        </button>
      </div>
    );
  }

  const filteredTrips = trips;
