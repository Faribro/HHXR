"use client";

import { useState, useEffect } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import Image from "next/image";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Shield, MapPin, Smartphone, Fingerprint, Scan, ArrowRight, ArrowLeft, Key } from "lucide-react";
import { startAuthentication } from "@simplewebauthn/browser";
import { getAuthenticationOptions, verifyAuthentication } from "@/actions/webauthn";

const loginSchema = z.object({
  identifier: z.string().min(1, "Required"),
  password: z.string().min(8, "Min 8 chars"),
});

const otpSchema = z.object({
  phone: z.string().regex(/^[0-9]{10}$/, "Valid 10-digit number required"),
});

const otpVerifySchema = z.object({
  otp: z.string().regex(/^[0-9]{6}$/, "Must be 6 digits"),
});

type LoginFormValues = z.infer<typeof loginSchema>;
type OTPFormValues = z.infer<typeof otpSchema>;
type OTPVerifyValues = z.infer<typeof otpVerifySchema>;

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isOTPMode, setIsOTPMode] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [biometricType, setBiometricType] = useState<"fingerprint" | "face" | null>(null);
  const [biometricSupported, setBiometricSupported] = useState(false);

  const [phoneNumber, setPhoneNumber] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined" && "credentials" in navigator) {
      setBiometricSupported(true);
    }
  }, []);

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: "", password: "" },
  });

  const otpForm = useForm<OTPFormValues>({
    resolver: zodResolver(otpSchema),
    defaultValues: { phone: "" },
  });

  const otpVerifyForm = useForm<OTPVerifyValues>({
    resolver: zodResolver(otpVerifySchema),
    defaultValues: { otp: "" },
  });

  const handleBiometricLogin = async () => {
    setError("");
    setIsLoading(true);
    const identifier = form.getValues("identifier");

    if (!identifier) {
      setError("Enter your email or phone first to find your registered device.");
      setIsLoading(false);
      return;
    }

    try {
      // 1. Get authentication options from server
      const optionsRes = await getAuthenticationOptions(identifier);
      if (!optionsRes.success) throw new Error(optionsRes.error);

      // 2. Start browser authentication
      const asseResponse = await startAuthentication({
        optionsJSON: optionsRes.options as any
      });

      // 3. Verify on server
      const verifyRes = await verifyAuthentication(optionsRes.userId!, asseResponse, optionsRes.options?.challenge as string);

      if (verifyRes.success) {
        // 4. If verified, sign in via NextAuth
        const result = await signIn("credentials", {
          userId: optionsRes.userId,
          isBiometric: "true",
          redirect: false,
        });

        if (result?.error) {
          throw new Error("Session creation failed");
        }

        router.push("/dashboard");
      } else {
        throw new Error(verifyRes.error);
      }
    } catch (err: any) {
      console.error("Biometric Login Error:", err);
      setError(err.message || "Biometric authentication failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleOTPRequest = async (data: OTPFormValues) => {
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/otp/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: data.phone }),
      });

      const result = await response.json();

      if (result.success) {
        setPhoneNumber(data.phone);
        setOtpSent(true);
        setError(process.env.NODE_ENV === "development" ? `Dev OTP: ${result.otp}` : "");
      } else {
        setError(result.error || "Failed to send OTP");
      }
    } catch (err) {
      setError("Failed to send OTP");
    } finally {
      setIsLoading(false);
    }
  };

  const handleOTPVerify = async (data: OTPVerifyValues) => {
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp: data.otp, phone: phoneNumber }),
      });

      const result = await response.json();

      if (result.success) {
        const signInResult = await signIn("credentials", {
          phone: phoneNumber,
          otp: data.otp,
          redirect: false,
        });

        if (!signInResult?.error) {
          const sessionResponse = await fetch("/api/auth/session");
          const session = await sessionResponse.json();

          const roleMap: Record<string, string> = {
            PC: "/dashboard/pc",
            ME: "/dashboard/me",
            PM: "/dashboard/pm",
            SPM: "/dashboard/spm",
            SUPER_ADMIN: "/dashboard/super-admin"
          };

          router.push(roleMap[session.user.role] || "/dashboard");
        } else {
          setError("Session creation failed");
        }
      } else {
        setError(result.error || "Invalid OTP");
      }
    } catch (err) {
      setError("Failed to verify OTP");
    } finally {
      setIsLoading(false);
    }
  };

  const onSubmit = async (data: LoginFormValues) => {
    setError("");
    setIsLoading(true);

    const result = await signIn("credentials", {
      identifier: data.identifier,
      password: data.password,
      redirect: false,
    });

    if (result?.error) {
      if (result.error === "ACCOUNT_PENDING") {
        setError("Your account is pending State Program Manager (SPM) approval.");
      } else {
        setError("Invalid credentials. Please verify your identity.");
      }
      setIsLoading(false);
      return;
    }

    const sessionResponse = await fetch("/api/auth/session");
    const session = await sessionResponse.json();

    const roleMap: Record<string, string> = {
      PC: "/dashboard/pc",
      ME: "/dashboard/me",
      PM: "/dashboard/pm",
      SPM: "/dashboard/spm",
      SUPER_ADMIN: "/dashboard/super-admin"
    };

    router.push(roleMap[session.user.role] || "/dashboard");
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-slate-900 flex flex-col md:flex-row font-sans selection:bg-slate-900 selection:text-white">

      {/* Left Side: Elegant Branding Panel */}
      <div className="hidden md:flex w-5/12 bg-slate-900 text-white flex-col justify-between p-12 relative overflow-hidden">
        <div className="absolute top-[10%] -left-[10%] w-[50%] h-[50%] bg-blue-500/10 rounded-full blur-[100px]" />
        <div className="absolute -bottom-[10%] -right-[10%] w-[50%] h-[50%] bg-purple-500/10 rounded-full blur-[100px]" />

        <div className="relative z-10 flex items-center gap-3">
          <Image src="/logo.png" alt="Logo" width={40} height={40} className="drop-shadow-sm" />
        </div>

        <div className="relative z-10">
          <h2 className="text-4xl lg:text-5xl font-light tracking-tight mb-6 text-white leading-tight">
            TB Screening <br /><span className="font-medium text-blue-400">System</span>
          </h2>
          <p className="text-slate-400 text-base max-w-sm leading-relaxed mb-8">
            Login to access the system. Face ID, Fingerprint, and offline syncing are supported.
          </p>
        </div>

        <div className="relative z-10 text-xs text-slate-500 font-mono tracking-widest uppercase">
          System Status: <span className="text-blue-400">Online</span>
        </div>
      </div>

      {/* Right Side: Form */}
      <div className="flex-1 flex flex-col justify-center items-center p-6 md:p-12 relative">

        <div className="md:hidden flex flex-col items-center mb-8 w-full text-center">
          <Image src="/logo.png" alt="Logo" width={64} height={64} className="mb-4 drop-shadow-sm" />
          <h1 className="text-2xl font-semibold tracking-tight">TB Screening System</h1>
        </div>

        <div className="w-full max-w-md bg-white border border-slate-200/60 shadow-xl shadow-slate-200/50 rounded-[2rem] p-8 md:p-10 relative">
          <AnimatePresence mode="wait">

            {/* STANDARD LOGIN VIEW */}
            {!isOTPMode && (
              <motion.div
                key="standard-login"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-8">
                  <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">Welcome back</h2>
                  <p className="text-slate-500 text-sm mt-1.5">Enter your credentials to continue.</p>
                </div>

                {error && (
                  <div className="mb-6 p-4 bg-red-50 text-red-600 rounded-xl text-sm font-medium flex items-start gap-3 border border-red-100">
                    <Shield className="w-5 h-5 shrink-0" />
                    <p>{error}</p>
                  </div>
                )}

                {biometricSupported && (
                  <div className="mb-6">
                    <button
                      type="button"
                      onClick={handleBiometricLogin}
                      disabled={isLoading}
                      className="w-full h-16 border-2 border-slate-900 bg-slate-900 text-white rounded-2xl flex items-center justify-center gap-4 hover:bg-slate-800 transition-all shadow-xl shadow-slate-900/10 group"
                    >
                      <div className="flex items-center -space-x-2">
                        <Fingerprint className="text-blue-400 group-hover:scale-110 transition-transform" size={24} />
                        <Scan className="text-purple-400 group-hover:scale-110 transition-transform" size={24} />
                      </div>
                      <span className="font-bold tracking-tight">Biometric Sign-In</span>
                    </button>
                    <p className="text-[10px] text-center text-slate-400 mt-2 font-semibold uppercase tracking-widest">Secure Enclave Auth</p>
                  </div>
                )}

                <div className="relative mb-6">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-slate-100" />
                  </div>
                  <div className="relative flex justify-center text-xs font-semibold tracking-wider text-slate-400 uppercase">
                    <span className="bg-white px-3">Or continue with password</span>
                  </div>
                </div>

                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Email or Phone</Label>
                    <Input
                      {...form.register("identifier")}
                      placeholder="operative@alliance.in"
                      className="h-14 bg-slate-50/50 border-slate-200 text-slate-900 focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 rounded-xl transition-all"
                    />
                    {form.formState.errors.identifier && <p className="text-xs text-red-500 font-medium">{form.formState.errors.identifier.message}</p>}
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Password</Label>
                    <Input
                      type="password"
                      {...form.register("password")}
                      placeholder="••••••••"
                      className="h-14 bg-slate-50/50 border-slate-200 text-slate-900 focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 rounded-xl transition-all"
                    />
                    {form.formState.errors.password && <p className="text-xs text-red-500 font-medium">{form.formState.errors.password.message}</p>}
                  </div>

                  <Button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white font-medium text-base rounded-xl shadow-lg shadow-slate-900/10 transition-all flex items-center justify-center gap-2 group"
                  >
                    {isLoading ? <Loader2 className="animate-spin" /> : <>Sign In <ArrowRight className="w-4 h-4 opacity-70 group-hover:opacity-100 transition-opacity" /></>}
                  </Button>

                  <div className="text-center pt-2">
                    <button
                      type="button"
                      onClick={() => setIsOTPMode(true)}
                      className="text-sm font-medium text-slate-500 hover:text-slate-900 transition-colors"
                    >
                      Forgot password? <span className="underline underline-offset-4">Use OTP Fallback</span>
                    </button>
                  </div>
                </form>
              </motion.div>
            )}

            {/* OTP FALLBACK VIEW */}
            {isOTPMode && (
              <motion.div
                key="otp-login"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-8">
                  <button
                    onClick={() => { setIsOTPMode(false); setOtpSent(false); setPhoneNumber(""); setError(""); }}
                    className="flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900 transition-colors mb-6"
                  >
                    <ArrowLeft size={16} /> Back to Sign In
                  </button>
                  <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">{otpSent ? "Verify OTP" : "OTP Override"}</h2>
                  <p className="text-slate-500 text-sm mt-1.5">{otpSent ? `We sent a code to ${phoneNumber}` : "Enter your registered phone to receive a secure code."}</p>
                </div>

                {error && (
                  <div className="mb-6 p-4 bg-red-50 text-red-600 rounded-xl text-sm font-medium flex items-start gap-3 border border-red-100">
                    <Shield className="w-5 h-5 shrink-0" />
                    <p>{error}</p>
                  </div>
                )}

                {!otpSent ? (
                  <form onSubmit={otpForm.handleSubmit(handleOTPRequest)} className="space-y-6">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Phone Number</Label>
                      <Input
                        {...otpForm.register("phone")}
                        placeholder="9876543210"
                        inputMode="numeric"
                        className="h-14 bg-slate-50/50 border-slate-200 text-slate-900 focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 rounded-xl transition-all"
                      />
                    </div>

                    <Button
                      type="submit"
                      disabled={isLoading}
                      className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white font-medium text-base rounded-xl shadow-lg shadow-slate-900/10 transition-all flex items-center justify-center gap-2"
                    >
                      {isLoading ? <Loader2 className="animate-spin" /> : <>Dispatch OTP <Smartphone className="w-4 h-4" /></>}
                    </Button>
                  </form>
                ) : (
                  <form onSubmit={otpVerifyForm.handleSubmit(handleOTPVerify)} className="space-y-6">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">6-Digit Code</Label>
                      <Input
                        {...otpVerifyForm.register("otp")}
                        placeholder="000000"
                        inputMode="numeric"
                        maxLength={6}
                        className="h-16 text-center text-3xl tracking-[0.5em] font-mono bg-slate-50/50 border-slate-200 text-slate-900 focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 rounded-xl transition-all"
                      />
                    </div>

                    <Button
                      type="submit"
                      disabled={isLoading}
                      className="w-full h-14 bg-blue-600 hover:bg-blue-700 text-white font-medium text-base rounded-xl shadow-lg shadow-blue-600/20 transition-all flex items-center justify-center gap-2"
                    >
                      {isLoading ? <Loader2 className="animate-spin" /> : <>Authorize Access <Shield className="w-4 h-4 ml-1" /></>}
                    </Button>
                  </form>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Location Notice below box */}
        <div className="mt-8 flex items-start gap-3 w-full max-w-md">
          <MapPin className="text-blue-500 w-4 h-4 shrink-0 mt-0.5" />
          <p className="text-xs text-slate-500 leading-relaxed font-medium">
            Field coordinates are actively audited per Alliance India security protocol once authenticated.
          </p>
        </div>

        <div className="mt-8 text-center text-sm font-medium text-slate-500">
          Operative without clearance?{" "}
          <Link href="/signup" className="text-slate-900 hover:text-blue-600 transition-colors underline hover:underline-offset-4">
            Submit Registration
          </Link>
        </div>

      </div>
    </div>
  );
}
