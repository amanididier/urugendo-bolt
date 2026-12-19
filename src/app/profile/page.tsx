"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronRight,
  Bell,
  Globe,
  LogOut,
  LogIn,
  KeyRound,
  CreditCard,
  MapPin,
  Check,
} from "lucide-react";
import { useApp } from "@/context/app-context";
import { t } from "@/lib/translations";
import { supabase } from "@/lib/supabase";
import { formatRwandaPhoneForDisplay } from "@/lib/api";
import { useNotifications } from "@/lib/notifications";

export default function ProfilePage() {
  const router = useRouter();
  const {
    language,
    setLanguage,
    isLoggedIn,
    setIsLoggedIn,
    userName,
    userPhone,
    userAvatarUrl,
  } = useApp();

  const { unreadCount } = useNotifications();

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [totalTrips, setTotalTrips] = useState(0);
  const [totalTripsLoading, setTotalTripsLoading] = useState(true);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword.trim() || !newPassword.trim()) {
      setPasswordMessage("Please fill in current and new password.");
      return;
    }
    if (newPassword.length < 6) {
      setPasswordMessage("New password must be at least 6 characters.");
      return;
    }
    if (confirmPassword !== newPassword) {
      setPasswordMessage("New passwords do not match.");
      return;
    }
    setPasswordMessage("Verifying current password...");
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const email = user?.email;
      if (!email) throw new Error("No signed-in user.");
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (signInError) {
        setPasswordMessage("Current password is incorrect.");
        return;
      }
      setPasswordMessage("Updating password...");
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setPasswordMessage("Password updated successfully!");
      setTimeout(() => {
        setShowPasswordModal(false);
        setPasswordMessage("");
        setNewPassword("");
        setCurrentPassword("");
        setConfirmPassword("");
      }, 1800);
    } catch (err: any) {
      setPasswordMessage(err.message || "Failed to update password");
    }
  };

  useEffect(() => {
    let active = true;
    let channel: any = null;

    const fetchAuthenticatedCount = async (userId: string) => {
      const { count, error } = await supabase
        .from("bookings")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .neq("status", "cancelled")
        .neq("status", "rejected");
      if (error) throw error;
      if (active) setTotalTrips(count || 0);
    };

    const loadTotalTrips = async () => {
      setTotalTripsLoading(true);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          // Count pending, confirmed and completed reservations. Only cancelled
          // and rejected bookings are excluded from the lifetime total.
          await fetchAuthenticatedCount(user.id);
          channel = supabase
            .channel(`passenger-total-trips-${user.id}`)
            .on("postgres_changes", {
              event: "*",
              schema: "public",
              table: "bookings",
              filter: `user_id=eq.${user.id}`,
            }, () => { void fetchAuthenticatedCount(user.id).catch((error) => console.error("[profile] Trip total refresh failed:", error)); })
            .subscribe();
        } else {
          // Guest bookings are device-local; deduplicate saved snapshots by id.
          const guestBookings = new Map<string, any>();
          const add = (booking: any) => {
            if (!booking?.id || ["cancelled", "rejected"].includes(String(booking.status || "").toLowerCase())) return;
            guestBookings.set(String(booking.id), booking);
          };
          try {
            JSON.parse(localStorage.getItem("guest_bookings") || "[]").forEach(add);
            const ids = JSON.parse(localStorage.getItem("urugendo_saved_ticket_ids") || "[]") as string[];
            ids.forEach((id) => {
              const raw = localStorage.getItem(`urugendo_saved_ticket_${id}`);
              if (raw) add(JSON.parse(raw));
            });
            const latest = localStorage.getItem("latest_booking");
            if (latest) add(JSON.parse(latest));
          } catch (error) {
            console.warn("[profile] Could not read guest booking snapshots:", error);
          }
          if (active) setTotalTrips(guestBookings.size);
        }
      } catch (error) {
        console.error("[profile] Could not load passenger trip total:", error);
        if (active) setTotalTrips(0);
      } finally {
        if (active) setTotalTripsLoading(false);
      }
    };

    void loadTotalTrips();
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, []);

  const handleLanguageToggle = () => {
    setLanguage(language === "EN" ? "RW" : "EN");
  };

  const handleAuthAction = async () => {
    if (isLoggedIn) {
      await supabase.auth.signOut();
      if (typeof window !== "undefined") {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && (k.startsWith("urugendo_") || k.startsWith("sb-"))) keysToRemove.push(k);
        }
        keysToRemove.forEach((k) => localStorage.removeItem(k));
      }
      setIsLoggedIn(false);
      router.refresh();
    } else {
      router.push("/user-login");
    }
  };

  return (
    <div className="bg-slate-50/50 min-h-screen pb-[120px] font-sans">
      {/* Green Header - Unmodified and Consistent */}
      <div className="bg-primary pt-[40px] pb-8 rounded-b-[32px] flex flex-col items-center shadow-sm">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col items-center"
        >
          <div className="w-[72px] h-[72px] rounded-full bg-white flex items-center justify-center mb-3 border-4 border-white/30 shadow-xs overflow-hidden">
            {isLoggedIn && userAvatarUrl ? (
              <img src={userAvatarUrl} alt={`${userName || "User"} profile`} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
            ) : (
              <span className="text-[24px] font-extrabold text-primary">
                {isLoggedIn && userName ? userName.substring(0, 2).toUpperCase() : "GU"}
              </span>
            )}
          </div>
          <h1 className="text-[20px] font-extrabold text-white tracking-tight">
            {isLoggedIn && userName ? userName : "Guest User"}
          </h1>
          <p className="text-[13px] text-white/80 font-medium">
            {isLoggedIn && userPhone
              ? formatRwandaPhoneForDisplay(userPhone)
              : "Please sign in to view details"}
          </p>
        </motion.div>
      </div>

      {/* Stats Section: Total Trips Taken */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="mx-5 -mt-4 bg-white rounded-2xl border border-slate-200/90 p-4 mb-4 relative z-10 shadow-xs flex items-center justify-around"
      >
        <div className="text-center flex-1">
          <div className="text-[28px] font-black text-primary tracking-tight">
            {totalTripsLoading ? "…" : totalTrips.toLocaleString()}
          </div>
          <div className="text-[12px] font-bold text-slate-500 uppercase tracking-wider">
            {t("totalTrips", language)}
          </div>
        </div>
      </motion.div>

      {/* Account and app settings */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
        className="mx-5 space-y-4 mb-4"
      >
        {/* Apple Style Menu List */}
        <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
          <button
            onClick={() => setShowPasswordModal(true)}
            className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-slate-50 transition-colors text-left cursor-pointer border-b border-slate-100"
          >
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-primary flex items-center justify-center">
              <KeyRound size={18} />
            </div>
            <span className="flex-1 text-[14px] font-bold text-slate-800">
              Change Password
            </span>
            <ChevronRight size={17} className="text-slate-400" />
          </button>

          <button
            onClick={() => router.push("/user-notifications")}
            className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-slate-50 transition-colors text-left cursor-pointer border-b border-slate-100"
          >
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center relative">
              <Bell size={18} />
            </div>
            <span className="flex-1 text-[14px] font-bold text-slate-800">
              {t("notifications", language)}
            </span>
            {unreadCount > 0 && (
              <span className="bg-amber-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                {unreadCount}
              </span>
            )}
            <ChevronRight size={17} className="text-slate-400" />
          </button>

          <button
            onClick={handleLanguageToggle}
            className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-slate-50 transition-colors text-left cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <Globe size={18} />
            </div>
            <span className="flex-1 text-[14px] font-bold text-slate-800">
              {t("language", language)}
            </span>
            <span className="text-[12.5px] text-primary font-extrabold mr-1 bg-emerald-50 px-2 py-0.5 rounded-md">
              {language === "EN" ? "EN / RW" : "RW / EN"}
            </span>
            <ChevronRight size={17} className="text-slate-400" />
          </button>
        </div>
      </motion.div>

      {/* Account access */}
      <div className="mx-5 flex gap-2">
        {isLoggedIn ? (
          <motion.button whileTap={{ scale: 0.98 }} onClick={handleAuthAction}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl border border-rose-200 bg-rose-50 text-rose-600 font-bold text-[14px]">
            <LogOut size={17} /> Sign Out of Account
          </motion.button>
        ) : (
          <>
            <motion.button whileTap={{ scale: 0.98 }} onClick={() => router.push("/user-login?mode=signup")}
              className="flex-1 flex items-center justify-center gap-2 py-3.5 rounded-2xl border border-slate-900 bg-white text-slate-900 font-bold text-[13.5px]">Create Account</motion.button>
            <motion.button whileTap={{ scale: 0.98 }} onClick={() => router.push("/user-login?mode=signin")}
              className="flex-1 flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-primary text-white font-bold text-[13.5px] shadow-xs"><LogIn size={17} /> Log In</motion.button>
          </>
        )}
      </div>

      {/* Change Password Modal */}
      <AnimatePresence>
        {showPasswordModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl"
            >
              <h3 className="text-[18px] font-black text-slate-900 mb-4">
                Change Password
              </h3>
              <form onSubmit={handleUpdatePassword} className="space-y-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">
                    Current Password
                  </label>
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    placeholder="••••••••"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-[13px] font-semibold text-slate-900 focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">
                    New Password
                  </label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    placeholder="At least 6 characters"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-[13px] font-semibold text-slate-900 focus:outline-none focus:border-primary"
                  />
                </div>
                {newPassword.length > 0 && (
                  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                    <label className="text-[11px] font-bold text-slate-500 block mb-1">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      placeholder="Re-enter new password"
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-[13px] font-semibold text-slate-900 focus:outline-none focus:border-primary"
                    />
                  </motion.div>
                )}
                {passwordMessage && (
                  <p className="text-[12px] font-bold text-center text-primary py-1">
                    {passwordMessage}
                  </p>
                )}
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowPasswordModal(false)}
                    className="flex-1 h-11 bg-slate-100 text-slate-700 font-bold text-[13px] rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 h-11 bg-primary text-white font-bold text-[13px] rounded-xl cursor-pointer shadow-xs"
                  >
                    Update Password
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
