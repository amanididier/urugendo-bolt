"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { BottomNav } from "@/components/BottomNav";
import { CityPicker } from "@/components/CityPicker";
import { RouteProgressBar } from "@/components/RouteProgressBar";
import { NotificationToast } from "@/components/NotificationToast";

interface ClientLayoutProps {
  children: React.ReactNode;
}

export function ClientLayout({ children }: ClientLayoutProps) {
  const pathname = usePathname();

  const isFounder = !!pathname && pathname.startsWith("/founder");

  // Hide global passenger nav for manager and login routes
  const isNavHidden =
    !pathname ||
    pathname === "/" ||
    pathname.startsWith("/splash") ||
    pathname.startsWith("/user-login") ||
    pathname.startsWith("/agency") ||
    pathname.startsWith("/manager") ||
    isFounder;

  // Founder: full-bleed, no phone frame — responsive on mobile & desktop, Apple-clean.
  if (isFounder) {
    return (
      <div className="min-h-screen bg-[#F8FAFC]">
        <main className="min-h-screen">{children}</main>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-white md:bg-[#0F0F0F] flex items-center justify-center p-0 md:p-6 overflow-hidden">
      {/* Phone Shell */}
      <div className="relative w-full md:max-w-[390px] h-[100dvh] min-h-0 md:h-[844px] bg-white md:rounded-[48px] md:border-[9px] md:border-[#111111] overflow-hidden flex flex-col shadow-2xl">
        <RouteProgressBar />

        {/* Dynamic Island Notch Overlay - Desktop Demo Only */}
        <div className="hidden md:flex absolute top-0 inset-x-0 h-11 z-50 items-center justify-center pointer-events-none">
          <div className="w-[118px] h-[33px] bg-black rounded-full mt-2" />
        </div>

        {/* Scrollable Screen Body */}
        <main key={pathname} className={`flex-1 min-h-0 overflow-y-auto overscroll-contain relative animate-[route-enter_160ms_ease-out] ${isNavHidden ? "pb-0" : "pb-[68px]"}`}>{children}</main>

        {/* Global Passenger Nav & City Picker */}
        <BottomNav />
        <CityPicker />
        <NotificationToast />
      </div>
    </div>
  );
}
