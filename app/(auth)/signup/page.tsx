"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import Image from "next/image";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { registerUser } from "@/actions/auth";
import { generateAndSendOTP, verifyOTP } from "@/actions/recovery"; // Reusing for verify
import { signupSchema } from "@/lib/validations/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Shield, Brain, ArrowRight, ArrowLeft, User, Eye, EyeOff, MapPin, Loader2, CheckCircle2, ChevronRight, Smartphone, Key, Fingerprint } from "lucide-react";
import NeuralFaceCapture from "@/components/NeuralFaceCapture";
import { startRegistration } from "@simplewebauthn/browser";
import { getRegistrationOptions, verifyRegistration } from "@/actions/webauthn";

type SignupFormData = z.infer<typeof signupSchema>;

const roles = [
  { id: "PC", name: "Prison Coordinator", desc: "Field data collection and secure intake." },
  { id: "ME", name: "Monitoring & Eval.", desc: "Data analysis and verification protocols." },
  { id: "PM", name: "Project Manager", desc: "Project oversight and metrics tracking." },
  { id: "SPM", name: "State Program Mgr.", desc: "State-level program reporting and approval." },
];

const steps = [
  { id: 1, title: "Identity", description: "Personal details" },
  { id: 2, title: "Verify", description: "Phone validation" },
  { id: 3, title: "Credentials", description: "Role & Security" },
  { id: 4, title: "Authorization", description: "Neural & Tracking" },
];

export default function SignupPage() {
  const [currentStep, setCurrentStep] = useState(1);
  const [direction, setDirection] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [showNeuralCapture, setShowNeuralCapture] = useState(false);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [neuralDescriptor, setNeuralDescriptor] = useState<number[] | null>(null);

  const [showPassword, setShowPassword] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [isBioEnrolled, setIsBioEnrolled] = useState(false);
  const [registeredUserId, setRegisteredUserId] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    trigger,
    formState: { errors },
  } = useForm<SignupFormData>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      locationConsent: false,
    }
  });

  const selectedRole = watch("role");
  const locationConsent = watch("locationConsent");
  const phone = watch("phone");

  const paginate = (newDirection: number) => {
    setDirection(newDirection);
    setCurrentStep((prev) => prev + newDirection);
  };

  const handleSendOTP = async () => {
    const isPhoneValid = await trigger("phone");
    if (!isPhoneValid) return;

    setIsLoading(true);
    const res = await generateAndSendOTP(phone);
    setIsLoading(false);

    if (res.success) {
      setOtpSent(true);
      setMessage({ type: "success", text: "Verification code sent to your phone." });
    } else {
      setMessage({ type: "error", text: res.error || "Failed to send code." });
    }
  };

  const handleVerifyOTP = async () => {
    if (otpCode.length !== 6) return;

    setIsLoading(true);
    setMessage(null);
    const res = await verifyOTP(phone, otpCode);
    setIsLoading(false);

    if (res.success) {
      setOtpVerified(true);
      setMessage({ type: "success", text: "Phone number verified successfully." });
      paginate(1);
    } else {
      setMessage({ type: "error", text: res.error || "Verification failed." });
    }
  };

  const handleNext = async () => {
    let isValid = false;

    if (currentStep === 1) {
      isValid = await trigger(["name", "email", "phone"]);
    } else if (currentStep === 2) {
      isValid = otpVerified;
      if (!isValid) setMessage({ type: "error", text: "Please verify your phone number first." });
    } else if (currentStep === 3) {
      isValid = await trigger(["password", "confirmPassword", "role"]);
    }

    if (isValid) {
      paginate(1);
    }
  };

  const handleBioEnrollment = async () => {
    setIsLoading(true);
    setMessage(null);
    try {
      // 1. Ensure user is registered first
      let userId = registeredUserId;
      if (!userId) {
        const formData = watch();
        const res = await registerUser({
          ...formData,
          image: capturedImage || undefined,
          faceDescriptor: neuralDescriptor || undefined,
        });
        if (!res.success) throw new Error(res.error?.message || "User registration failed");
        userId = res.data?.userId || null;
        setRegisteredUserId(userId);
      }

      if (!userId) throw new Error("Could not establish user identity.");

      // 2. Get registration options
      const optionsRes = await getRegistrationOptions(userId);
      if (!optionsRes.success) throw new Error(optionsRes.error);

      // 3. Start browser registration
      const attestationResponse = await startRegistration({
        optionsJSON: optionsRes.options as any
      });

      // 4. Verify on server
      const verifyRes = await verifyRegistration(userId, attestationResponse, optionsRes.options?.challenge as string);
      if (verifyRes.success) {
        setIsBioEnrolled(true);
        setMessage({ type: "success", text: "Biometric security locked to device." });
        setTimeout(() => setCurrentStep(5), 1500);
      } else {
        throw new Error(verifyRes.error);
      }
    } catch (error: any) {
      console.error("Bio Enrollment Error:", error);
      setMessage({ type: "error", text: error.message || "Device security setup failed." });
    } finally {
      setIsLoading(false);
    }
  };

  const onSubmit = async (data: SignupFormData) => {
    setIsLoading(true);
    setMessage(null);

    const submitData = {
      ...data,
      image: capturedImage || undefined,
      faceDescriptor: neuralDescriptor || undefined,
    };

    const result = await registerUser(submitData);

    if (result.success) {
      setRegisteredUserId(result.data?.userId || null);
      setMessage({ type: "success", text: result.data?.message || "Registration successful! Awaiting clearance." });
      setCurrentStep(5); // Success step
    } else {
      setMessage({ type: "error", text: result.error?.message || "Registration failed. Verify your details." });
    }

    setIsLoading(false);
  };

  const handleNeuralCapture = (imageData: string) => {
    setCapturedImage(imageData);
    setShowNeuralCapture(false);
  };

  // Animation variants
  const variants = {
    enter: (direction: number) => ({
      x: direction > 0 ? 30 : -30,
      opacity: 0,
    }),
    center: {
      zIndex: 1,
      x: 0,
      opacity: 1,
    },
    exit: (direction: number) => ({
      zIndex: 0,
      x: direction < 0 ? 30 : -30,
      opacity: 0,
    }),
  };

  return (
    <>
      <AnimatePresence>
        {showNeuralCapture && (
          <NeuralFaceCapture
            onCapture={handleNeuralCapture}
            onCancel={() => setShowNeuralCapture(false)}
          />
        )}
      </AnimatePresence>

      <div className="min-h-screen bg-[#fafafa] text-slate-900 flex flex-col md:flex-row font-sans selection:bg-slate-900 selection:text-white">

        {/* Left Side: Elegant Branding Panel */}
        <div className="hidden md:flex w-1/3 bg-slate-900 text-white flex-col justify-between p-12 relative overflow-hidden">
          <div className="absolute -top-[20%] -left-[20%] w-[60%] h-[60%] bg-blue-500/20 rounded-full blur-[100px]" />
          <div className="absolute -bottom-[20%] -right-[20%] w-[60%] h-[60%] bg-purple-500/20 rounded-full blur-[100px]" />

          <div className="relative z-10 flex items-center gap-3">
            <div className="bg-white p-2 rounded-xl">
              <Image src="/logo.png" alt="Logo" width={32} height={32} />
            </div>
            <span className="font-bold text-xl tracking-tight">TB Screening</span>
          </div>

          <div className="relative z-10">
            <h2 className="text-4xl font-light tracking-tight mb-4 text-white leading-tight">
              Join the <br /><span className="font-semibold text-blue-400">Network</span>
            </h2>
            <p className="text-slate-400 text-sm max-w-sm leading-relaxed mb-12">
              Complete the 4-step verification to gain access to the secure TB Screening dashboard.
            </p>

            <div className="space-y-6">
              {steps.map((step) => (
                <div key={step.id} className="flex items-center gap-4 group">
                  <div className={`w-8 h-8 rounded-full border flex items-center justify-center transition-all duration-500 ${currentStep === step.id ? 'border-blue-400 bg-blue-400/10 text-blue-400' : currentStep > step.id ? 'border-white bg-white text-slate-900' : 'border-slate-700 text-slate-500'}`}>
                    {currentStep > step.id ? <CheckCircle2 size={16} className="text-slate-900" /> : <span className="text-sm font-medium">{step.id}</span>}
                  </div>
                  <div>
                    <p className={`text-sm font-medium transition-colors duration-500 ${currentStep >= step.id ? 'text-white' : 'text-slate-500'}`}>{step.title}</p>
                    <p className="text-xs text-slate-500">{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="relative z-10 text-xs text-slate-500 font-mono">
            STATUS: <span className="text-green-400">ONLINE</span>
          </div>
        </div>

        {/* Right Side: Multistep Form */}
        <div className="flex-1 flex flex-col justify-center items-center p-6 md:p-12 relative overflow-y-auto">

          <div className="w-full max-w-xl bg-white border border-slate-200/60 shadow-xl shadow-slate-200/50 rounded-3xl p-8 md:p-12 relative">

            {message && (
              <div className={`mb-8 p-4 rounded-xl text-sm font-medium flex items-start gap-3 border ${message.type === 'error' ? 'bg-red-50 text-red-600 border-red-100' : 'bg-emerald-50 text-emerald-600 border-emerald-100'}`}>
                {message.type === 'error' ? <Shield className="w-5 h-5 shrink-0" /> : <CheckCircle2 className="w-5 h-5 shrink-0" />}
                <p>{message.text}</p>
              </div>
            )}

            <AnimatePresence mode="wait" custom={direction}>
              <motion.div
                key={currentStep}
                custom={direction}
                variants={variants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.4, type: "spring", stiffness: 300, damping: 30 }}
                className="w-full"
              >
                {/* STEP 1: IDENTITY */}
                {currentStep === 1 && (
                  <div className="space-y-6">
                    <div>
                      <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">Identity Details</h2>
                      <p className="text-slate-500 text-sm mt-1">Provide your basic contact information.</p>
                    </div>

                    <div className="space-y-5">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Full Name</Label>
                        <Input
                          {...register("name")}
                          placeholder="John Doe"
                          className="h-14 bg-slate-50/50 border-slate-200 rounded-xl"
                        />
                        {errors.name && <p className="text-xs text-red-500 font-medium">{errors.name.message}</p>}
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Official Email</Label>
                        <Input
                          type="email"
                          {...register("email")}
                          placeholder="user@example.com"
                          className="h-14 bg-slate-50/50 border-slate-200 rounded-xl"
                        />
                        {errors.email && <p className="text-xs text-red-500 font-medium">{errors.email.message}</p>}
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Phone Number</Label>
                        <Input
                          {...register("phone")}
                          placeholder="10-digit mobile"
                          inputMode="numeric"
                          className="h-14 bg-slate-50/50 border-slate-200 rounded-xl"
                        />
                        {errors.phone && <p className="text-xs text-red-500 font-medium">{errors.phone.message}</p>}
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 2: PHONE VERIFICATION */}
                {currentStep === 2 && (
                  <div className="space-y-6">
                    <div className="text-center">
                      <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-blue-100">
                        <Smartphone size={32} />
                      </div>
                      <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">Verify Phone</h2>
                      <p className="text-slate-500 text-sm mt-1">We need to confirm your mobile number {phone}.</p>
                    </div>

                    {!otpSent ? (
                      <Button
                        onClick={handleSendOTP}
                        disabled={isLoading}
                        className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white rounded-xl flex items-center justify-center gap-2"
                      >
                        {isLoading ? <Loader2 className="animate-spin" /> : <>Send Code <ArrowRight size={18} /></>}
                      </Button>
                    ) : (
                      <div className="space-y-6">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500 text-center block">Enter 6-Digit Code</Label>
                          <Input
                            value={otpCode}
                            onChange={e => setOtpCode(e.target.value)}
                            maxLength={6}
                            placeholder="000000"
                            className="h-16 text-center text-3xl tracking-[0.5em] font-mono bg-slate-50/50 border-slate-200 rounded-xl"
                          />
                        </div>
                        <Button
                          onClick={handleVerifyOTP}
                          disabled={isLoading || otpCode.length !== 6}
                          className="w-full h-14 bg-blue-600 hover:bg-blue-700 text-white rounded-xl"
                        >
                          {isLoading ? <Loader2 className="animate-spin" /> : "Verify & Continue"}
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 3: CREDENTIALS & ROLE */}
                {currentStep === 3 && (
                  <motion.div
                    key="step3"
                    custom={direction}
                    variants={variants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="space-y-6"
                  >
                    <div>
                      <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">Security & Role</h2>
                      <p className="text-slate-500 text-sm mt-1">Setup your password and operational access level.</p>
                    </div>

                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Password</Label>
                          <div className="relative">
                            <Input
                              type={showPassword ? "text" : "password"}
                              {...register("password")}
                              className="h-14 bg-slate-50/50 border-slate-200 rounded-xl pr-10"
                            />
                            <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Confirm Password</Label>
                          <Input
                            type="password"
                            {...register("confirmPassword")}
                            className="h-14 bg-slate-50/50 border-slate-200 rounded-xl"
                          />
                        </div>
                      </div>

                      <div className="space-y-3 pt-2">
                        <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Select Role</Label>
                        <div className="grid grid-cols-1 gap-3">
                          {roles.map((role) => (
                            <div
                              key={role.id}
                              onClick={() => setValue("role", role.id as any)}
                              className={`p-4 rounded-xl cursor-pointer transition-all border flex items-center justify-between ${selectedRole === role.id ? "bg-slate-900 border-slate-900 text-white shadow-lg shadow-slate-900/10" : "bg-white border-slate-100 hover:border-slate-300"
                                }`}
                            >
                              <div>
                                <h3 className="font-semibold text-sm">{role.name}</h3>
                                <p className={`text-xs mt-0.5 ${selectedRole === role.id ? 'text-slate-400' : 'text-slate-500'}`}>{role.desc}</p>
                              </div>
                              {selectedRole === role.id && <CheckCircle2 size={16} className="text-blue-400" />}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* STEP 4: AUTHORIZATION */}
                {currentStep === 4 && (
                  <motion.div
                    key="step4"
                    custom={direction}
                    variants={variants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="space-y-6"
                  >
                    <div className="bg-slate-900 text-white p-8 rounded-[2rem] shadow-2xl relative overflow-hidden group">
                      <div className="absolute top-0 right-0 p-8 opacity-10 group-hover:rotate-12 transition-transform duration-500">
                        <Shield size={120} />
                      </div>

                      <div className="relative z-10 space-y-6">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 bg-blue-500/20 rounded-2xl flex items-center justify-center text-blue-400">
                            <Fingerprint size={28} />
                          </div>
                          <div>
                            <h3 className="text-xl font-bold">Hardware Security</h3>
                            <p className="text-blue-400/60 text-xs font-bold uppercase tracking-widest">WebAuthn / Passkey</p>
                          </div>
                        </div>

                        <p className="text-slate-400 text-sm leading-relaxed">
                          Lock your account to this device&apos;s secure enclave using biometric authentication. Phishing-resistant and tethered to native hardware.
                        </p>

                        <Button
                          type="button"
                          onClick={handleBioEnrollment}
                          disabled={isLoading || isBioEnrolled}
                          className={`w-full py-8 text-lg font-bold rounded-[1.5rem] transition-all flex items-center justify-center gap-3 shadow-xl ${isBioEnrolled
                            ? "bg-emerald-500 hover:bg-emerald-600 text-white shadow-emerald-500/20"
                            : "bg-white text-slate-900 hover:bg-blue-50 shadow-white/10"
                            }`}
                        >
                          {isLoading ? (
                            <Loader2 className="animate-spin" size={24} />
                          ) : isBioEnrolled ? (
                            <>
                              <CheckCircle2 size={24} />
                              Device Secured
                            </>
                          ) : (
                            <>
                              <Smartphone size={24} />
                              Secure This Device
                            </>
                          )}
                        </Button>
                      </div>
                    </div>

                    <div className="p-8 border-2 border-dashed border-slate-200 rounded-[2rem] flex flex-col items-center text-center gap-4 hover:border-blue-400 transition-colors cursor-pointer group" onClick={() => setShowNeuralCapture(true)}>
                      <div className="w-16 h-16 bg-slate-50 text-slate-400 rounded-2xl flex items-center justify-center group-hover:bg-blue-50 group-hover:text-blue-500 transition-all">
                        <Brain size={32} />
                      </div>
                      <div>
                        <h4 className="font-bold text-slate-900">Neural Scan (Backup)</h4>
                        <p className="text-slate-500 text-xs mt-1">Fallback volumetric facial mapping.</p>
                      </div>
                      {capturedImage && (
                        <div className="mt-2 text-[10px] font-bold text-emerald-600 flex items-center gap-1 uppercase tracking-widest bg-emerald-50 px-3 py-1 rounded-full">
                          <CheckCircle2 size={12} /> Data Locked
                        </div>
                      )}
                    </div>

                    <div className="flex items-start gap-4 p-6 bg-slate-50 rounded-[1.5rem] border border-slate-200">
                      <div className="mt-1">
                        <Checkbox
                          id="locationConsent"
                          checked={locationConsent}
                          onCheckedChange={(checked) => setValue("locationConsent", checked === true)}
                        />
                      </div>
                      <Label htmlFor="locationConsent" className="text-sm text-slate-600 leading-relaxed cursor-pointer select-none">
                        I consent to geo-fencing and device tracking as per the <span className="font-bold text-slate-900 underline underline-offset-4">Security Protocol</span> for high-risk surveillance zones.
                      </Label>
                    </div>
                  </motion.div>
                )}

                {/* SUCCESS VIEW */}
                {currentStep === 5 && (
                  <motion.div
                    key="step5"
                    custom={direction}
                    variants={variants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="py-8 text-center space-y-6 flex flex-col items-center"
                  >
                    <div className="w-20 h-20 bg-emerald-50 text-emerald-500 rounded-full flex items-center justify-center mb-4 border-[6px] border-emerald-100">
                      <CheckCircle2 size={40} />
                    </div>
                    <h2 className="text-3xl font-bold text-slate-900 tracking-tight">Account Pending</h2>
                    <p className="text-slate-500 text-base max-w-sm mx-auto leading-relaxed">
                      Your registration has been submitted. A State Program Manager (SPM) will review your clearance shortly.
                    </p>
                    <Button
                      onClick={() => window.location.href = '/login'}
                      className="mt-8 h-14 bg-slate-900 hover:bg-slate-800 text-white rounded-xl px-10"
                    >
                      Go to Login
                    </Button>
                  </motion.div>
                )}

              </motion.div>
            </AnimatePresence >

            {
              currentStep < 5 && (
                <div className="mt-12 pt-6 border-t border-slate-100 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => paginate(-1)}
                    className={`flex items-center gap-2 text-sm font-medium ${currentStep === 1 ? 'text-transparent pointer-events-none' : 'text-slate-500 hover:text-slate-900'}`}
                  >
                    <ArrowLeft size={16} /> Back
                  </button>

                  {currentStep === 4 ? (
                    <Button
                      onClick={handleSubmit(onSubmit)}
                      disabled={isLoading || !locationConsent}
                      className="h-14 bg-slate-900 hover:bg-slate-800 text-white font-medium text-base rounded-xl px-10 shadow-lg shadow-slate-900/10 flex items-center gap-2"
                    >
                      {isLoading ? <Loader2 className="animate-spin" /> : <>Finish Registration <Shield size={18} /></>}
                    </Button>
                  ) : (
                    <Button
                      onClick={handleNext}
                      disabled={currentStep === 2 && !otpVerified}
                      className="h-14 bg-slate-900 hover:bg-slate-800 text-white font-medium text-base rounded-xl px-10 shadow-lg shadow-slate-900/10 flex items-center gap-2"
                    >
                      Continue <ArrowRight size={18} />
                    </Button>
                  )}
                </div>
              )
            }

          </div >

          {
            currentStep < 5 && (
              <div className="mt-8 text-center text-sm font-medium text-slate-500">
                Already have clearance?{" "}
                <Link href="/login" className="text-blue-600 hover:underline">Sign In</Link>
              </div>
            )
          }
        </div >
      </div >
    </>
  );
}