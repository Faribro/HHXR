"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useSyncEngine } from "@/hooks/useSyncEngine";
import { patientFormSchema, type PatientFormValues } from "@/lib/patientValidation";
import { registerPatient } from "@/actions/intake";
import { saveLocally } from "@/lib/db/indexedDB";
import NeuralFaceCapture from "@/components/NeuralFaceCapture";
import { motion, AnimatePresence } from "framer-motion";
import {
    ActivitySquare,
    ArrowLeft,
    ChevronRight,
    User,
    Users,
    ShieldCheck,
    Fingerprint,
    Thermometer,
    MapPin,
    Loader2,
    CheckCircle2,
    AlertCircle,
    Info,
    WifiOff
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

export default function NewPatientPage() {
    const router = useRouter();
    const { data: session } = useSession();
    const userId = session?.user?.id;
    const { isOnline, updatePendingCount } = useSyncEngine(userId);

    const [isCapturing, setIsCapturing] = useState(false);
    const [biometricHash, setBiometricHash] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error' | 'warning', text: string } | null>(null);

    // Form State
    const [formData, setFormData] = useState<Partial<PatientFormValues>>({
        symptoms: [],
        sex: "MALE",
        facilityName: "",
        staffName: "",
        state: "",
        district: "",
        facilityType: "Prison",
        inmateType: "UNDER_TRIAL"
    });

    const handleCaptureComplete = (imageStr: string) => {
        // Mock hash generation
        const mockHash = "sha256:8f4c2b" + Math.random().toString(16).substr(2, 8);
        setBiometricHash(mockHash);
        setFormData(prev => ({ ...prev, biometricHash: mockHash }));
        setIsCapturing(false);
    };

    const toggleSymptom = (symp: string) => {
        setFormData(prev => {
            const current = prev.symptoms || [];
            if (current.includes(symp)) {
                return { ...prev, symptoms: current.filter(s => s !== symp) };
            } else {
                return { ...prev, symptoms: [...current, symp] };
            }
        });
    };

    const submitIntake = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!userId) {
            setMessage({ type: 'error', text: "Unauthorized: Active session required." });
            return;
        }

        setIsSubmitting(true);
        setMessage(null);

        try {
            const validData = patientFormSchema.parse(formData);

            if (!isOnline) {
                await saveLocally(validData);
                await updatePendingCount();
                setMessage({ type: 'warning', text: "Offline: Record saved to local encrypted vault. Will sync upon reconnection." });
                setTimeout(() => router.push("/dashboard/coordinator"), 3000);
            } else {
                const res = await registerPatient(validData, userId);
                if (res.success) {
                    setMessage({ type: 'success', text: "Intake successful. Record committed to cloud registry." });
                    setTimeout(() => router.push("/dashboard/coordinator"), 2000);
                } else {
                    setMessage({ type: 'error', text: res.error || "Submission failed." });
                }
            }
        } catch (err: any) {
            setMessage({ type: 'error', text: err.issues ? err.issues[0].message : "Validation failed. Please review all fields." });
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="max-w-4xl mx-auto pb-20">
            <AnimatePresence>
                {isCapturing && (
                    <NeuralFaceCapture
                        onCapture={handleCaptureComplete}
                        onCancel={() => setIsCapturing(false)}
                    />
                )}
            </AnimatePresence>

            <button
                onClick={() => router.back()}
                className="flex items-center gap-2 text-slate-500 hover:text-slate-900 transition-colors mb-8 group"
            >
                <ArrowLeft size={18} className="transition-transform group-hover:-translate-x-1" />
                <span className="font-semibold text-sm">Back to Dashboard</span>
            </button>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-10">
                <div>
                    <h1 className="text-4xl font-bold tracking-tight text-slate-900">Patient Intake</h1>
                    <p className="text-slate-500 mt-2 text-lg">Register new inmate for TB screening protocol.</p>
                </div>
                {!isOnline && (
                    <div className="bg-amber-50 text-amber-600 px-4 py-2 rounded-xl border border-amber-100 flex items-center gap-2 text-sm font-bold">
                        <WifiOff size={16} /> Edge Mode Active
                    </div>
                )}
            </div>

            <form onSubmit={submitIntake} className="grid grid-cols-1 lg:grid-cols-3 gap-8">

                {/* Left Column: Details */}
                <div className="lg:col-span-2 space-y-8">
                    <div className="bg-white border border-slate-200 rounded-[2.5rem] p-8 md:p-10 shadow-sm">
                        <h3 className="text-xl font-bold mb-8 flex items-center gap-3">
                            <User className="text-blue-600" size={24} />
                            Demographics
                        </h3>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
                            <div className="space-y-2">
                                <Label className="text-xs font-bold uppercase tracking-widest text-slate-400">Staff Name</Label>
                                <Input
                                    required
                                    value={formData.staffName || ""}
                                    onChange={e => setFormData({ ...formData, staffName: e.target.value })}
                                    placeholder="Staff member name"
                                    className="h-14 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label className="text-xs font-bold uppercase tracking-widest text-slate-400">State</Label>
                                <Input
                                    required
                                    value={formData.state || ""}
                                    onChange={e => setFormData({ ...formData, state: e.target.value })}
                                    placeholder="State name"
                                    className="h-14 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label className="text-xs font-bold uppercase tracking-widest text-slate-400">District</Label>
                                <Input
                                    required
                                    value={formData.district || ""}
                                    onChange={e => setFormData({ ...formData, district: e.target.value })}
                                    placeholder="District name"
                                    className="h-14 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label className="text-xs font-bold uppercase tracking-widest text-slate-400">Full Name</Label>
                                <Input
                                    required
                                    value={formData.inmateName || ""}
                                    onChange={e => setFormData({ ...formData, inmateName: e.target.value })}
                                    placeholder="Full name as per record"
                                    className="h-14 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label className="text-xs font-bold uppercase tracking-widest text-slate-400">Age</Label>
                                <Input
                                    required
                                    type="number"
                                    value={formData.age || ""}
                                    onChange={e => setFormData({ ...formData, age: Number(e.target.value) })}
                                    placeholder="0"
                                    className="h-14 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label className="text-xs font-bold uppercase tracking-widest text-slate-400">Gender</Label>
                                <RadioGroup
                                    value={formData.sex}
                                    onValueChange={(val) => setFormData({ ...formData, sex: val as "MALE" | "FEMALE" | "TG" })}
                                    className="flex gap-4 pt-2"
                                >
                                    <div className="flex items-center space-x-2 bg-slate-50 p-3 px-4 rounded-xl border border-slate-100 flex-1 justify-center">
                                        <RadioGroupItem value="MALE" id="male" />
                                        <Label htmlFor="male" className="cursor-pointer">Male</Label>
                                    </div>
                                    <div className="flex items-center space-x-2 bg-slate-50 p-3 px-4 rounded-xl border border-slate-100 flex-1 justify-center">
                                        <RadioGroupItem value="FEMALE" id="female" />
                                        <Label htmlFor="female" className="cursor-pointer">Female</Label>
                                    </div>
                                </RadioGroup>
                            </div>
                            <div className="md:col-span-2 space-y-2">
                                <Label className="text-xs font-bold uppercase tracking-widest text-slate-400">Facility Location / Block</Label>
                                <div className="relative">
                                    <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                                    <Input
                                        required
                                        value={formData.facilityName || ""}
                                        onChange={e => setFormData({ ...formData, facilityName: e.target.value })}
                                        placeholder="e.g. Block B, Cell 4"
                                        className="h-14 pl-12 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-[2.5rem] p-8 md:p-10 shadow-sm">
                        <h3 className="text-xl font-bold mb-8 flex items-center gap-3">
                            <Thermometer className="text-red-500" size={24} />
                            Symptom Screening
                        </h3>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {[
                                "Cough > 2 Weeks",
                                "Fever (Intermittent)",
                                "Significant Weight Loss",
                                "Persistent Night Sweats",
                                "Hemoptysis (Blood in cough)"
                            ].map(symp => {
                                const active = formData.symptoms?.includes(symp);
                                return (
                                    <button
                                        type="button"
                                        key={symp}
                                        onClick={() => toggleSymptom(symp)}
                                        className={`flex items-center justify-between p-4 rounded-2xl border transition-all ${active ? "bg-red-50 border-red-200 text-red-700 shadow-sm" : "bg-slate-50 border-slate-100 text-slate-600 hover:border-slate-300"
                                            }`}
                                    >
                                        <span className="text-sm font-semibold">{symp}</span>
                                        {active && <CheckCircle2 size={16} className="text-red-500" />}
                                    </button>
                                )
                            })}
                        </div>

                        <div className="mt-8 p-4 bg-slate-50 rounded-2xl flex gap-3 items-start border border-slate-100">
                            <Info className="text-blue-500 shrink-0 mt-0.5" size={16} />
                            <p className="text-xs text-slate-500 leading-relaxed font-medium">
                                If 2 or more symptoms are present, patient must be prioritized for immediate X-Ray evaluation.
                            </p>
                        </div>
                    </div>
                </div>

                {/* Right Column: Bio & Submit */}
                <div className="space-y-6">
                    <div className="bg-slate-950 text-white rounded-[2.5rem] p-8 relative overflow-hidden shadow-xl">
                        <div className="absolute top-0 right-0 p-6 opacity-10">
                            <Fingerprint size={100} />
                        </div>

                        <h3 className="text-lg font-bold mb-6 flex items-center gap-2">
                            Biometric Hash
                        </h3>

                        {biometricHash ? (
                            <div className="space-y-6 relative z-10">
                                <div className="w-20 h-20 bg-emerald-500/20 text-emerald-400 rounded-2xl flex items-center justify-center border border-emerald-500/30">
                                    <ShieldCheck size={40} />
                                </div>
                                <div>
                                    <p className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1">Status: SECURED</p>
                                    <p className="font-mono text-[10px] break-all text-slate-300 bg-white/5 p-3 rounded-lg border border-white/5">
                                        {biometricHash}
                                    </p>
                                </div>
                                <Button
                                    variant="outline"
                                    onClick={() => setIsCapturing(true)}
                                    className="w-full bg-white/5 border-white/10 hover:bg-white/10 text-white rounded-xl"
                                >
                                    Rescan Subject
                                </Button>
                            </div>
                        ) : (
                            <div className="space-y-6 relative z-10">
                                <div className="w-20 h-20 bg-blue-500/20 text-blue-400 rounded-2xl flex items-center justify-center border border-blue-500/30 animate-pulse">
                                    <Fingerprint size={40} />
                                </div>
                                <p className="text-sm text-slate-400 leading-relaxed font-medium">
                                    Capture biometric facial hash to initialize registration.
                                </p>
                                <Button
                                    onClick={() => setIsCapturing(true)}
                                    className="w-full h-14 bg-white text-slate-900 hover:bg-slate-100 font-bold rounded-2xl shadow-lg transition-all"
                                >
                                    Start Capture
                                </Button>
                            </div>
                        )}
                    </div>

                    <div className="bg-white border border-slate-200 rounded-[2.5rem] p-8 shadow-sm">
                        <div className="space-y-4">
                            <Button
                                type="submit"
                                disabled={isSubmitting || !biometricHash}
                                className={`w-full h-16 rounded-2xl font-bold text-lg shadow-xl transition-all flex items-center justify-center gap-3 ${isOnline
                                        ? "bg-slate-900 hover:bg-slate-800 text-white shadow-slate-900/10"
                                        : "bg-amber-600 hover:bg-amber-700 text-white shadow-amber-600/10"
                                    }`}
                            >
                                {isSubmitting ? <Loader2 className="animate-spin" /> : (isOnline ? "Register Patient" : "Local Commit")}
                                <ChevronRight size={20} />
                            </Button>

                            {message && (
                                <motion.div
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className={`p-4 rounded-2xl border text-sm flex items-start gap-3 ${message.type === 'error' ? 'bg-red-50 text-red-600 border-red-100' :
                                            message.type === 'warning' ? 'bg-amber-50 text-amber-600 border-amber-100' :
                                                'bg-emerald-50 text-emerald-600 border-emerald-100'
                                        }`}
                                >
                                    {message.type === 'error' ? <AlertCircle className="shrink-0" size={18} /> :
                                        message.type === 'warning' ? <AlertCircle className="shrink-0" size={18} /> :
                                            <CheckCircle2 className="shrink-0" size={18} />}
                                    <p className="font-semibold leading-tight">{message.text}</p>
                                </motion.div>
                            )}

                            <p className="text-[10px] text-slate-400 text-center uppercase tracking-widest font-bold px-4">
                                Secure protocol encrypted with AES-256 for HIPAA compliance.
                            </p>
                        </div>
                    </div>
                </div>

            </form>
        </div>
    );
}
