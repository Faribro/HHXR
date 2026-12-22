"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { ArrowRight, Loader2, Lock, Mail, ShieldCheck } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const res = await signIn("credentials", {
        identifier: identifier.trim(),
        password,
        redirect: false,
      });

      if (res?.error) {
        setError(
          res.error === "ACCOUNT_PENDING"
            ? "Your account is pending approval by the Project Manager."
            : "Invalid email or password. Please verify your credentials."
        );
        setIsLoading(false);
        return;
      }

      const sessionRes = await fetch("/api/auth/session");
      const session = await sessionRes.json();
      const role = session?.user?.role;
      const states: string[] = Array.isArray(session?.user?.states)
        ? session.user.states
        : ["MP"];

      if (role === "PM") {
        router.push("/dashboard/pm");
      } else {
        const firstState = states[0] && states[0] !== "*" ? states[0].toUpperCase() : "MP";
        router.push(`/dashboard/${firstState}`);
      }
    } catch {
      setError("Unable to sign in right now. Please try again.");
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md bg-white border border-[#E2E8F0] rounded-2xl shadow-sm p-8">
        <div className="flex items-center gap-3.5 mb-7 pb-6 border-b border-slate-100">
          <div className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
            <Image
              src="/logo.png"
              alt="MoHFW / Alliance India"
              width={36}
              height={36}
              className="object-contain"
            />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-[#0F3A68]">
              SAMADHAAN OS • HHXR
            </h1>
            <p className="text-xs text-slate-500">
              Multi-State TB Follow-Up &amp; ART Linkage System
            </p>
          </div>
        </div>

        <div className="mb-6">
          <h2 className="text-xl font-semibold text-slate-900">Sign in to Workspace</h2>
          <p className="text-sm text-slate-500 mt-1">
            Authorized access for Project Managers (PM), SPMs, and M&amp;E Officers.
          </p>
        </div>

        {error && (
          <div className="mb-5 p-3 rounded-lg bg-[#FEE2E2] border border-red-200 text-[#B91C1C] text-sm font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="identifier"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5"
            >
              Official Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="identifier"
                type="email"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="pm@allianceindia.org"
                className="w-full h-11 pl-10 pr-3 rounded-lg border border-slate-300 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-[#0F3A68] focus:ring-2 focus:ring-[#0F3A68]/15 outline-none transition"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 pl-10 pr-3 rounded-lg border border-slate-300 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-[#0F3A68] focus:ring-2 focus:ring-[#0F3A68]/15 outline-none transition"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full h-11 mt-2 bg-[#0F3A68] hover:bg-[#0c2f55] disabled:opacity-60 text-white font-semibold text-sm rounded-lg flex items-center justify-center gap-2 transition shadow-sm"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Signing in…
              </>
            ) : (
              <>
                Continue to Dashboard
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
          <span>100% Google Sheets-Native • Zero local clinical database</span>
        </div>
      </div>

      <p className="mt-6 text-xs text-slate-400 text-center">
        National TB Elimination Programme (NTEP) &amp; India HIV/AIDS Alliance
      </p>
    </div>
  );
}
