"use client";

import { useState } from "react";
import { generateAndSendOTP, verifyAndResetPassword } from "@/actions/recovery";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import { Shield, KeyRound, Loader2, ArrowRight, ArrowLeft, CheckCircle2, Mail, Lock } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ForgotPasswordPage() {
    const router = useRouter();
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [identifier, setIdentifier] = useState("");
    const [otp, setOtp] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const requestOTP = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");
        const res = await generateAndSendOTP(identifier);
        setLoading(false);

        if (res.success) {
            setStep(2);
        } else {
            setError(res.error || "Failed to send recovery code.");
        }
    };

    const resetPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if (newPassword !== confirmPassword) {
            return setError("Passwords do not match.");
        }
        if (newPassword.length < 8) {
            return setError("Password must be at least 8 characters.");
        }

        setLoading(true);
        setError("");
        const res = await verifyAndResetPassword(identifier, otp, newPassword);
        setLoading(false);

        if (res.success) {
            setStep(3);
        } else {
            setError(res.error || "Internal protocol error.");
        }
    };

    return (
        <div className="min-h-screen bg-[#fafafa] text-slate-900 flex flex-col items-center justify-center p-6 font-sans selection:bg-slate-900 selection:text-white">

            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full max-w-md"
            >
                {/* Logo Area */}
                <div className="flex flex-col items-center mb-8">
                    <div className="bg-slate-900 p-2 text-white rounded-xl mb-4 shadow-lg">
                        <KeyRound size={28} />
                    </div>
                    <h1 className="text-2xl font-bold tracking-tight">Account Recovery</h1>
                    <p className="text-slate-500 text-sm mt-1">Reset your secure access</p>
                </div>

                <div className="bg-white border border-slate-200/60 shadow-xl shadow-slate-200/50 rounded-[2.5rem] p-8 md:p-10">
                    <AnimatePresence mode="wait">
                        {step === 1 && (
                            <motion.form
                                key="step1"
                                initial={{ opacity: 0, x: -20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 20 }}
                                onSubmit={requestOTP}
                                className="space-y-6"
                            >
                                <div className="space-y-2 text-center mb-8">
                                    <h2 className="text-xl font-semibold">Verification</h2>
                                    <p className="text-slate-500 text-sm">Enter your registered email or phone number.</p>
                                </div>

                                {error && (
                                    <div className="p-4 bg-red-50 border border-red-100 text-red-600 rounded-2xl text-xs font-medium flex items-start gap-3">
                                        <Shield size={16} className="shrink-0" />
                                        <p>{error}</p>
                                    </div>
                                )}

                                <div className="space-y-1.5">
                                    <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Identifier</Label>
                                    <div className="relative">
                                        <Input
                                            required
                                            value={identifier}
                                            onChange={e => setIdentifier(e.target.value)}
                                            placeholder="user@alliance.in or 9876..."
                                            className="h-14 bg-slate-50/50 border-slate-200 text-slate-900 focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 rounded-xl transition-all"
                                        />
                                    </div>
                                </div>

                                <Button
                                    disabled={loading}
                                    type="submit"
                                    className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white font-medium text-base rounded-2xl shadow-lg shadow-slate-900/10 transition-all flex items-center justify-center gap-2"
                                >
                                    {loading ? <Loader2 className="animate-spin" size={20} /> : <>Send Recovery Code <ArrowRight size={18} /></>}
                                </Button>
                            </motion.form>
                        )}

                        {step === 2 && (
                            <motion.form
                                key="step2"
                                initial={{ opacity: 0, x: 20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -20 }}
                                onSubmit={resetPassword}
                                className="space-y-6"
                            >
                                <div className="space-y-2 text-center mb-6">
                                    <h2 className="text-xl font-semibold">Finalize Reset</h2>
                                    <p className="text-slate-500 text-sm">Enter the code and your new credentials.</p>
                                </div>

                                {error && (
                                    <div className="p-4 bg-red-50 border border-red-100 text-red-600 rounded-2xl text-xs font-medium flex items-start gap-3">
                                        <Shield size={16} className="shrink-0" />
                                        <p>{error}</p>
                                    </div>
                                )}

                                <div className="space-y-1.5 text-center">
                                    <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">6-Digit Code</Label>
                                    <Input
                                        required
                                        value={otp}
                                        onChange={e => setOtp(e.target.value)}
                                        maxLength={6}
                                        placeholder="000000"
                                        className="h-16 text-center text-3xl tracking-[0.5em] font-mono bg-slate-50/50 border-slate-200 text-slate-900 focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 rounded-xl transition-all"
                                    />
                                </div>

                                <div className="space-y-4">
                                    <div className="space-y-1.5">
                                        <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">New Password</Label>
                                        <Input
                                            required
                                            type="password"
                                            value={newPassword}
                                            onChange={e => setNewPassword(e.target.value)}
                                            placeholder="••••••••"
                                            className="h-14 bg-slate-50/50 border-slate-200 text-slate-900 focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 rounded-xl transition-all"
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Confirm Password</Label>
                                        <Input
                                            required
                                            type="password"
                                            value={confirmPassword}
                                            onChange={e => setConfirmPassword(e.target.value)}
                                            placeholder="••••••••"
                                            className="h-14 bg-slate-50/50 border-slate-200 text-slate-900 focus:bg-white focus:border-slate-900 focus:ring-1 focus:ring-slate-900 rounded-xl transition-all"
                                        />
                                    </div>
                                </div>

                                <Button
                                    disabled={loading}
                                    type="submit"
                                    className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white font-medium text-base rounded-2xl shadow-lg shadow-slate-900/10 transition-all flex items-center justify-center gap-2"
                                >
                                    {loading ? <Loader2 className="animate-spin" size={20} /> : "Reset Password"}
                                </Button>

                                <button
                                    type="button"
                                    onClick={() => setStep(1)}
                                    className="w-full text-slate-500 text-sm hover:text-slate-900 transition-colors flex items-center justify-center gap-2"
                                >
                                    <ArrowLeft size={14} /> Back to identifier
                                </button>
                            </motion.form>
                        )}

                        {step === 3 && (
                            <motion.div
                                key="step3"
                                initial={{ opacity: 0, scale: 0.9 }}
                                animate={{ opacity: 1, scale: 1 }}
                                className="text-center py-6"
                            >
                                <div className="w-16 h-16 bg-emerald-50 text-emerald-500 rounded-full border-[4px] border-emerald-100 flex items-center justify-center mx-auto mb-6">
                                    <CheckCircle2 size={32} />
                                </div>
                                <h2 className="text-2xl font-bold mb-2">Password Reset</h2>
                                <p className="text-slate-500 text-sm mb-8">Your account security has been restored. You can now login with your new credentials.</p>

                                <Button
                                    onClick={() => router.push("/login")}
                                    className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white font-medium text-base rounded-2xl shadow-lg shadow-slate-900/10"
                                >
                                    Back to Login
                                </Button>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                <div className="mt-8 text-center">
                    <Link href="/login" className="text-sm font-medium text-slate-500 hover:text-slate-900 transition-colors underline underline-offset-4">
                        Abort and return to login screen
                    </Link>
                </div>
            </motion.div>
        </div>
    );
}
