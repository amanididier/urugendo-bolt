"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";

type UserRole = "passenger" | "agent" | "driver";
type NavIconName = "home" | "ticket" | "person" | "bus" | "calendar" | "report" | "settings" | "people" | "pin";

const passengerTabs: { path: string; icon: NavIconName; label: string }[] = [
  { path: "/home", icon: "home", label: "Home" },
  { path: "/tickets", icon: "ticket", label: "Tickets" },
  { path: "/profile", icon: "person", label: "Profile" },
];
const agentTabs: { path: string; icon: NavIconName; label: string }[] = [
  { path: "/agency/dashboard", icon: "bus", label: "Dashboard" },
  { path: "/agency/schedule", icon: "calendar", label: "Schedule" },
  { path: "/agency/profile", icon: "settings", label: "Profile" },
];
const driverTabs: { path: string; icon: NavIconName; label: string }[] = [
  { path: "/agency/driver", icon: "bus", label: "Trips" },
  { path: "/agency/driver/passengers", icon: "people", label: "Passengers" },
  { path: "/agency/driver/map", icon: "pin", label: "Map" },
  { path: "/profile", icon: "person", label: "Profile" },
];

function NavIcon({ name, active }: { name: NavIconName; active: boolean }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" {...common}>
      {name === "home" && <><path d="m3.5 10 8.5-7 8.5 7" /><path d="M5.5 9v11h13V9M9.5 20v-6h5v6" /></>}
      {name === "ticket" && <><path d="M4 7.5A2.5 2.5 0 0 0 6.5 5h11A2.5 2.5 0 0 0 20 7.5v2a2.5 2.5 0 0 0 0 5v2A2.5 2.5 0 0 0 17.5 19h-11A2.5 2.5 0 0 0 4 16.5v-2a2.5 2.5 0 0 0 0-5z" /><path d="M9 8.5v1m0 3v1m0 3v.1" /></>}
      {name === "person" && <><circle cx="12" cy="8" r="3.4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></>}
      {name === "bus" && <><rect x="4" y="3.5" width="16" height="16" rx="3" /><path d="M4 11h16M8 7h.1M16 7h.1M7 19.5v1.5m10-1.5v1.5M7 15.5h.1m9.8 0h.1" /></>}
      {name === "calendar" && <><rect x="3.5" y="5" width="17" height="16" rx="2.5" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h2m4 0h2m-8 4h2" /></>}
      {name === "report" && <><path d="M5 3.5h9l5 5V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z" /><path d="M14 3.5V9h5M8 13h8m-8 3.5h8" /></>}
      {name === "settings" && <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.1 1.8-1.8 1.8-1.8-1.1-.1-.1a7.7 7.7 0 0 1-1.5.6l-.5 2.1h-2.6l-.5-2.1a7.7 7.7 0 0 1-1.5-.6l-1.9 1.2-1.8-1.8 1.1-1.9a7.7 7.7 0 0 1-.6-1.5l-2.1-.5v-2.6l2.1-.5a7.7 7.7 0 0 1 .6-1.5L5 8.1l1.8-1.8 1.9 1.1a7.7 7.7 0 0 1 1.5-.6l.5-2.1h2.6l.5 2.1a7.7 7.7 0 0 1 1.5.6l1.9-1.1 1.8 1.8-1.1 1.9a7.7 7.7 0 0 1 .6 1.5l2.1.5v2.6l-2.1.5a7.7 7.7 0 0 1-.6 1.5Z" /></>}
      {name === "people" && <><circle cx="9" cy="8" r="3" /><path d="M3.5 20a5.5 5.5 0 0 1 11 0M16 5.5a3 3 0 0 1 0 5.8m1 3.2a5.2 5.2 0 0 1 3.5 5" /></>}
      {name === "pin" && <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.2" /></>}
    </svg>
  );
}

interface BottomNavProps { role?: UserRole }

export function BottomNav({ role }: BottomNavProps) {
  const pathname = usePathname();
  const router = useRouter();

  // Warm the three destinations used by the current workspace navigation.
  useEffect(() => {
    if (!pathname || pathname === "/" || pathname.startsWith("/splash") ||
      pathname.startsWith("/user-login") || pathname.startsWith("/agency/agency-login") ||
      pathname.startsWith("/manager") || pathname.startsWith("/founder")) return;
    const destinations = pathname.startsWith("/agency")
      ? agentTabs.map((tab) => tab.path)
      : passengerTabs.map((tab) => tab.path);
    destinations.forEach((path) => router.prefetch(path));
  }, [pathname, router]);

  if (!pathname || pathname === "/" || pathname === "/agency" ||
    pathname.startsWith("/splash") || pathname.startsWith("/user-login") ||
    pathname.startsWith("/agency/agency-login") || pathname.startsWith("/manager") ||
    pathname.startsWith("/founder")) return null;

  let activeRole: UserRole = "passenger";
  if (pathname.startsWith("/agency/driver")) activeRole = "driver";
  else if (pathname.startsWith("/agency")) activeRole = "agent";

  const tabs = activeRole === "agent" ? agentTabs : activeRole === "driver" ? driverTabs : passengerTabs;
  const isActive = (path: string) => {
    if (path === "/home") return pathname === "/home";
    if (path === "/agency/dashboard") return pathname === "/agency/dashboard" ||
      (pathname.startsWith("/agency") && !["schedule", "reports", "profile", "driver"].some((part) => pathname.includes(part)));
    if (path === "/agency/driver") return pathname === "/agency/driver";
    if (path === "/agency/profile") return pathname === "/agency/profile";
    if (path === "/profile") return pathname.startsWith("/profile");
    return pathname.startsWith(path);
  };

  return (
    <div className="relative z-40 flex w-full flex-none justify-center px-5 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
      <nav aria-label="Main navigation" className="w-full max-w-[350px] rounded-full border border-[#E7EEE9] bg-white/95 p-1.5 shadow-[0_8px_28px_rgba(18,54,35,0.13),0_2px_6px_rgba(18,54,35,0.05)] backdrop-blur-xl">
        <div className="flex items-center gap-1">
          {tabs.map((tab) => {
            const active = isActive(tab.path);
            return (
              <button key={tab.path} type="button" aria-label={tab.label} aria-current={active ? "page" : undefined}
                onClick={() => router.push(tab.path)}
                className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full px-1 py-2.5 outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-[#00A85A] focus-visible:ring-offset-2 ${active ? "text-[#087A43]" : "text-[#84938A] hover:text-[#315B43]"}`}>
                {active && <motion.span layoutId="urugendo-nav-active" className="absolute inset-0 rounded-full bg-[#EAF7EF]" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                <motion.span className="relative z-10 flex items-center justify-center" animate={{ y: active ? -1 : 0, scale: active ? 1.04 : 1 }} transition={{ type: "spring", stiffness: 420, damping: 24 }}>
                  <NavIcon name={tab.icon} active={active} />
                </motion.span>
                <span className={`relative z-10 whitespace-nowrap text-[10px] leading-none tracking-[0.01em] ${active ? "font-bold text-[#087A43]" : "font-medium"}`}>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
