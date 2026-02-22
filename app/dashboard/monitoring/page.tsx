"use client";

import { useEffect, useState } from "react";
import { getPendingScreenings, verifyScreening } from "@/actions/me";
import { ShieldAlert, CheckCircle, DatabaseZap, AlertOctagon, RefreshCw, X, ChevronRight, Search, Clock, MapPin, Database, CheckCircle2, ShieldOff, AlertTriangle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { prisma } from "@/lib/prisma";

export default function MonitoringDashboard() {
    const [screenings, setScreenings] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [flagModalOpen, setFlagModalOpen] = useState(false);
    const [selectedScreening, setSelectedScreening] = useState<string | null>(null);
    const [flagNotes, setFlagNotes] = useState("");
    const [searchQuery, setSearchQuery] = useState("");
    const [verifiedCount, setVerifiedCount] = useState(0);
    const [flaggedCount, setFlaggedCount] = useState(0);

    const fetchRecords = async () => {
        setLoading(true);
        const res = await getPendingScreenings();
        if (res.success && res.data) {
            setScreenings(res.data);
        }
        
        const verifiedRes = await fetch('/api/stats/verified');
        const flaggedRes = await fetch('/api/stats/flagged');
        if (verifiedRes.ok) {
            const data = await verifiedRes.json();
            setVerifiedCount(data.count || 0);
        }
        if (flaggedRes.ok) {
            const data = await flaggedRes.json();
            setFlaggedCount(data.count || 0);
        }
        
        setLoading(false);
    };

    useEffect(() => {
        fetchRecords();
        const intervalId = setInterval(fetchRecords, 30000); // Polling every 30s
        return () => clearInterval(intervalId);
    }, []);

    const handleVerify = async (id: string, isFlag: boolean) => {
        if (isFlag) {
            setSelectedScreening(id);
            setFlagModalOpen(true);
        } else {
            const res = await verifyScreening(id, "VERIFIED");
            if (res.success) fetchRecords();
        }
    };

    const submitFlag = async () => {
        if (!selectedScreening) return;
        const res = await verifyScreening(selectedScreening, "FLAGGED", flagNotes);
        if (res.success) {
            setFlagModalOpen(false);
            setFlagNotes("");
            fetchRecords();
        }
    };

    // Filtered screenings based on search
    const filteredScreenings = screenings.filter(s =>
        s.patient?.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.patient?.inmateId.toLowerCase().includes(searchQuery.toLowerCase())
    );

    return (
        <div className="space-y-10 max-w-6xl mx-auto">

            {/* Header */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-2">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <span className="px-2 py-0.5 bg-blue-50 text-blue-600 text-[10px] font-bold tracking-widest uppercase rounded border border-blue-100">Verification Hub</span>
                    </div>
                    <h1 className="text-4xl font-bold tracking-tight text-slate-900">M&E Monitoring</h1>
                    <p className="text-slate-500 mt-2 text-lg">Verify field screening protocols and flag anomalies.</p>
                </div>

                <Button onClick={fetchRecords} disabled={loading} variant="outline" className="h-12 px-6 bg-white border-slate-200 rounded-xl flex items-center gap-3 transition-all">
                    <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
                    <span className="font-semibold">Refresh Stream</span>
                </Button>
            </header>

            {/* Quick Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 p-8 rounded-[2rem] shadow-sm hover:shadow-md transition-shadow group relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 text-slate-100 group-hover:text-emerald-50 transition-colors">
                        <CheckCircle2 size={80} />
                    </div>
                    <p className="text-slate-500 font-bold text-xs uppercase tracking-widest mb-1">Clean Records</p>
                    <h2 className="text-4xl font-bold text-emerald-600">{verifiedCount}</h2>
                    <div className="mt-4 flex items-center gap-2 text-xs font-semibold text-emerald-600">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        <span>Verified and synced to registry</span>
                    </div>
                </div>

                <div className="bg-white border border-slate-200 p-8 rounded-[2rem] shadow-sm hover:shadow-md transition-shadow relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 text-slate-100 group-hover:text-red-50 transition-colors">
                        <AlertTriangle size={80} />
                    </div>
                    <p className="text-slate-500 font-bold text-xs uppercase tracking-widest mb-1">Flagged Anomalies</p>
                    <h2 className="text-4xl font-bold text-red-600">{flaggedCount}</h2>
                    <div className="mt-4 flex items-center gap-2 text-xs font-semibold text-red-600">
                        <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                        <span>Requiring protocol re-evaluation</span>
                    </div>
                </div>
            </div>

            {/* Verification Queue */}
            <div className="bg-white border border-slate-200 rounded-[2.5rem] shadow-sm overflow-hidden mt-6">
                <div className="p-8 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h3 className="text-xl font-bold text-slate-900 flex items-center gap-3">
                            <Database size={24} className="text-blue-600" />
                            Incoming Data Stream
                        </h3>
                        <p className="text-sm text-slate-500 mt-1">Pending verification from PC coordinators.</p>
                    </div>
                    <div className="relative w-full md:w-72">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <Input
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Inmate ID or PC Agent"
                            className="pl-12 h-12 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all font-medium"
                        />
                    </div>
                </div>

                <div className="overflow-x-auto">
                    {loading && screenings.length === 0 ? (
                        <div className="p-20 flex flex-col items-center justify-center gap-4 text-slate-400">
                            <RefreshCw size={32} className="animate-spin" />
                            <p className="font-semibold">Acquiring verified packets...</p>
                        </div>
                    ) : filteredScreenings.length === 0 ? (
                        <div className="p-20 text-center text-slate-400">
                            <ShieldAlert size={48} className="mx-auto mb-4 opacity-20" />
                            <p className="text-lg font-bold">No Records Detected</p>
                            <p className="text-sm">{searchQuery ? "No screenings match your search." : "Verification queue is currently clear."}</p>
                        </div>
                    ) : (
                        <table className="w-full text-left">
                            <thead className="bg-slate-50 border-b border-slate-100">
                                <tr className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">
                                    <th className="px-8 py-4">Submission Time</th>
                                    <th className="px-6 py-4">PC Coordinator</th>
                                    <th className="px-6 py-4">Facility Record</th>
                                    <th className="px-6 py-4">Symptoms Detected</th>
                                    <th className="px-8 py-4 text-right">Verification Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredScreenings.map((sub) => (
                                    <tr key={sub.id} className="hover:bg-slate-50/50 transition-colors group">
                                        <td className="px-8 py-5">
                                            <div className="flex items-center gap-3">
                                                <Clock size={14} className="text-slate-400" />
                                                <span className="text-xs font-mono font-bold text-slate-500">{new Date(sub.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-5">
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-[10px] font-bold text-slate-600">
                                                    {sub.screenedBy?.name.charAt(0)}
                                                </div>
                                                <span className="font-bold text-sm text-slate-900">{sub.screenedBy?.name}</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-5">
                                            <div>
                                                <span className="text-[11px] font-bold font-mono text-blue-600 bg-blue-50 px-2 py-0.5 rounded border border-blue-100">{sub.patient?.inmateId}</span>
                                                <p className="text-[10px] text-slate-400 mt-1 uppercase font-bold">{sub.patient?.facilityLocation}</p>
                                            </div>
                                        </td>
                                        <td className="px-6 py-5">
                                            <div className="flex flex-wrap gap-1.5">
                                                {sub.symptoms.length > 0 ? sub.symptoms.map((s: string, idx: number) => (
                                                    <span key={idx} className="text-[10px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-100">{s}</span>
                                                )) : <span className="text-[10px] font-bold text-slate-400 bg-slate-50 px-2 py-0.5 rounded border border-slate-100">STABLE</span>}
                                            </div>
                                        </td>
                                        <td className="px-8 py-5 text-right">
                                            <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                <button
                                                    onClick={() => handleVerify(sub.id, false)}
                                                    className="h-10 px-4 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold rounded-xl shadow-lg shadow-emerald-500/10 transition-all flex items-center gap-2"
                                                >
                                                    <CheckCircle2 size={14} /> Verify
                                                </button>
                                                <button
                                                    onClick={() => handleVerify(sub.id, true)}
                                                    className="h-10 px-4 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl shadow-lg shadow-amber-500/10 transition-all flex items-center gap-2"
                                                >
                                                    <AlertTriangle size={14} /> Flag
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>

            {/* Flag Modal */}
            <AnimatePresence>
                {flagModalOpen && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="absolute inset-0 bg-slate-900/40 backdrop-blur-md"
                            onClick={() => setFlagModalOpen(false)}
                        />
                        <motion.div
                            initial={{ scale: 0.95, opacity: 0, y: 20 }}
                            animate={{ scale: 1, opacity: 1, y: 0 }}
                            exit={{ scale: 0.95, opacity: 0, y: 20 }}
                            className="bg-white border border-slate-200 w-full max-w-md rounded-[2.5rem] p-10 shadow-3xl relative z-10"
                        >
                            <div className="flex flex-col items-center text-center mb-8">
                                <div className="w-16 h-16 bg-amber-50 text-amber-500 rounded-2xl flex items-center justify-center mb-6 border border-amber-100">
                                    <AlertTriangle size={32} />
                                </div>
                                <h3 className="text-2xl font-bold text-slate-900">Flag Protocol Anomaly</h3>
                                <p className="text-slate-500 text-sm mt-2 font-medium">Please specify the reason for flagging this record for re-evaluation.</p>
                            </div>

                            <textarea
                                value={flagNotes}
                                onChange={e => setFlagNotes(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 p-5 rounded-2xl focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none h-32 text-sm font-medium transition-all"
                                placeholder="e.g. Inconsistent biometric data or symptomatic mismatch..."
                            />

                            <div className="mt-8 grid grid-cols-2 gap-4">
                                <Button
                                    variant="outline"
                                    onClick={() => setFlagModalOpen(false)}
                                    className="h-14 rounded-2xl font-bold text-slate-500"
                                >
                                    Cancel
                                </Button>
                                <Button
                                    onClick={submitFlag}
                                    className="h-14 bg-amber-500 hover:bg-amber-600 text-white rounded-2xl font-bold shadow-lg shadow-amber-500/10"
                                >
                                    Submit Flag
                                </Button>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
}
