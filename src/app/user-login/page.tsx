"use client";

import { useState, Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowRight, X, User, Lock } from "lucide-react";
import { useApp } from "@/context/app-context";
import { supabase } from "@/lib/supabase";
import { DualArc } from "@/components/loading-ui/dual-arc";
import { normalizePhone } from "@/lib/api";
import ProfilePage from "@/app/profile/page";

export default function UserLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50" />}>
      <UserLoginContent />
    </Suspense>
  );
}

function UserLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirect") || "/home";
  const {
    setUserRole,
    setIsLoggedIn,
    setUserName,
    setUserEmail,
    setUserPhone,
    userName,
    language,
  } = useApp();

  const [isSignUp, setIsSignUp] = useState(searchParams.get("mode") === "signup");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (userName && !fullName) setFullName(userName);
  }, [userName, fullName]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const normalizedPhone = normalizePhone(phone);
      if (!normalizedPhone) {
        setError("Enter a valid Rwanda number: 07... or 250...");
        setLoading(false);
        return;
      }
      const localPhone = normalizedPhone.slice(3);

      if (isSignUp && !fullName.trim()) {
        setError("Please enter your full name.");
        setLoading(false);
        return;
      }

      if (password.length < 6) {
        setError("Password must be at least 6 characters.");
        setLoading(false);
        return;
      }

      let resolvedName = fullName.trim();
      let resolvedPhone = normalizedPhone;
      const authEmail = `${localPhone}@urugendo.rw`;
      const legacyAuthEmail = `${phone.replace(/\D/g, "")}@urugendo.rw`;
      let resolvedEmail = authEmail;

      if (isSignUp) {
        const { error: signUpErr } = await supabase.auth.signUp({
          email: authEmail,
          password,
          options: { data: { full_name: resolvedName, phone: normalizedPhone } },
        });
        if (signUpErr) throw signUpErr;
      } else {
        let { error: signInErr } = await supabase.auth.signInWithPassword({
          email: authEmail,
          password,
        });
        if (signInErr && legacyAuthEmail !== authEmail) {
          const legacySignIn = await supabase.auth.signInWithPassword({
            email: legacyAuthEmail,
            password,
          });
          signInErr = legacySignIn.error;
          if (!signInErr) resolvedEmail = legacyAuthEmail;
        }
        if (signInErr) throw signInErr;
      }

      if (!isSignUp) {
        const { data: signedIn } = await supabase.auth.getUser();
        const signedInEmail = (signedIn.user?.email || authEmail).trim().toLowerCase();
        const [managerCheck, agentCheck, profileCheck] = await Promise.all([
          supabase.from("agency_managers").select("id").eq("email", signedInEmail).maybeSingle(),
          supabase.from("agency_agents").select("id").eq("email", signedInEmail).maybeSingle(),
          signedIn.user?.id
            ? supabase.from("profiles").select("role, full_name, phone").eq("id", signedIn.user.id).maybeSingle()
            : Promise.resolve({ data: null }),
        ]);
        const meta = signedIn.user?.user_metadata || {};
        const cachedName = localStorage.getItem("urugendo_user_name") || "";
        const isRealName = (value: unknown) =>
          typeof value === "string" && value.trim() && !/^travell?er\s*\d*$/i.test(value.trim());
        resolvedName = (isRealName(profileCheck.data?.full_name) ? profileCheck.data?.full_name : "") ||
          (isRealName(meta.full_name) ? meta.full_name : "") ||
          (isRealName(meta.name) ? meta.name : "") ||
          (isRealName(cachedName) ? cachedName : "") || "Passenger";
        resolvedPhone = profileCheck.data?.phone || meta.phone || signedIn.user?.phone || normalizedPhone;
        const accountRole = String(profileCheck.data?.role || "").toLowerCase();
        if (managerCheck.data || agentCheck.data || accountRole === "agent" || accountRole === "manager") {
          await supabase.auth.signOut();
          throw new Error("This is an agency account. Please sign in through the Agency Portal instead.");
        }
      }

      if (typeof window !== "undefined") {
        localStorage.setItem("urugendo_role", "passenger");
        localStorage.setItem("urugendo_is_logged_in", "true");
        localStorage.setItem("urugendo_user_name", resolvedName);
        localStorage.setItem("urugendo_user_email", resolvedEmail);
        localStorage.setItem("urugendo_user_phone", resolvedPhone || normalizedPhone);
      }

      setUserRole("passenger");
      setIsLoggedIn(true);
      setUserName(resolvedName);
      setUserEmail(resolvedEmail);
      setUserPhone(resolvedPhone);
      setLoading(false);
      router.push(redirectTo);
    } catch (err: any) {
      setError(err.message || "Authentication failed.");
      setLoading(false);
    }
  };

  return (
    <div className="absolute inset-0 z-[100] overflow-y-auto font-sans">
      <div className="min-h-full">
        <div className="pointer-events-none">
          <ProfilePage />
        </div>
      </div>
      <div className="absolute inset-0 z-10 bg-slate-900/20 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-md bg-white border border-slate-200 rounded-[28px] shadow-2xl overflow-hidden p-7 relative max-h-[90vh] overflow-y-auto"
      >
        <button
          onClick={() => router.back()}
          aria-label="Close sign in"
          className="absolute top-5 right-5 w-8 h-8 rounded-full bg-black/5 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <X size={18} />
        </button>

        <div className="text-center mt-2 mb-4">
          <div className="w-14 h-14 rounded-full bg-white border border-slate-100 shadow-sm flex items-center justify-center mx-auto mb-3 p-2">
            <img src="/urugendo-transparent-brand-logo.svg" alt="Urugendo" className="w-full h-full object-contain" />
          </div>
          <h2 className="text-[22px] font-black text-[#087A43] tracking-tight">
            {isSignUp
              ? language === "RW" ? "Fungura Konti ya Urugendo" : "Create Account"
              : language === "RW" ? "Murakaza Neza" : "Welcome Back"}
          </h2>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="text-[12px] font-bold text-slate-700 block mb-1">
              {language === "RW" ? "Nimero ya Telefoni" : "Mobile Phone Number"}
            </label>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl border border-slate-200 bg-white text-[13px] font-bold text-slate-900 focus:outline-none focus:border-primary transition-all"
            />
          </div>

          {isSignUp && (
            <div>
              <label className="text-[12px] font-bold text-slate-700 block mb-1">
                {language === "RW" ? "Amazina Yose" : "Full Name"}
              </label>
              <div className="relative">
                <User size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jean-Paul"
                  className="w-full h-11 pl-10 pr-4 rounded-2xl border border-slate-200 bg-white text-[13px] font-semibold text-slate-900 focus:outline-none focus:border-primary transition-all"
                />
              </div>
            </div>
          )}

          <div>
            <label className="text-[12px] font-bold text-slate-700 block mb-1">
              {language === "RW" ? "Ijambo ry'Ibanga (Password)" : "Password"}
            </label>
            <div className="relative">
              <Lock size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 pl-10 pr-4 rounded-2xl border border-slate-200 bg-white text-[13px] font-bold text-slate-900 focus:outline-none focus:border-primary transition-all"
              />
            </div>
          </div>

          {!isSignUp && (
            <div className="flex justify-end -mt-1">
              <a
                href="https://wa.me/250796919900?text=Hello%20Urugendo%2C%20I%20need%20help%20resetting%20my%20password."
                target="_blank"
                rel="noreferrer"
                className="text-[12px] font-semibold text-primary hover:underline"
              >
                Forgot password?
              </a>
            </div>
          )}

          {error && (
            <p className="text-[12px] font-semibold text-rose-600 bg-rose-50 border border-rose-100 p-2.5 rounded-xl text-center">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-12 rounded-2xl bg-primary hover:bg-primary/95 active:scale-[0.98] text-white font-extrabold text-[14px] flex items-center justify-center gap-2 shadow-lg shadow-primary/25 transition-all cursor-pointer mt-2"
          >
            {loading ? (
              <>
                <DualArc className="size-5 border-[2px] text-current" style={{ "--duration": "0.8s" } as React.CSSProperties} />
                <span>{language === "RW" ? "Birimo gutunganywa..." : "Processing..."}</span>
              </>
            ) : (
              <>
                <span>{isSignUp
                  ? language === "RW" ? "Arangiza Kwiyandikisha" : "Create Account"
                  : language === "RW" ? "Injira" : "Sign In"}</span>
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>

        <div className="text-center mt-4">
          <button
            type="button"
            onClick={() => {
              setIsSignUp(!isSignUp);
              setError("");
            }}
            className="text-[13px] font-bold text-primary hover:underline cursor-pointer"
          >
            {isSignUp
              ? language === "RW" ? "Ufite konti? Injira" : "Already have an account? Sign In"
              : language === "RW" ? "Nta konti ufite? Iyandikishe" : "Don't have an account? Sign Up"}
          </button>
        </div>
      </motion.div>
      </div>
    </div>
  );
}
