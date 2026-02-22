"use client";

import { useState } from "react";
import { BrainCircuit, Fingerprint, ActivitySquare, ShieldCheck, Plus, Wifi, WifiOff, CloudUpload, Search, ArrowRight, Clock, MapPin, User, ChevronRight } from "lucide-react";
import { useSession } from "next-auth/react";
import { useSyncEngine } from "@/hooks/useSyncEngine";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function CoordinatorDashboard() {
    const { data: session } = useSession();
    const userId = session?.user?.id;
    const { isOnline, pendingCount, isSyncing } = useSyncEngine(userId);

    const [searchQuery, setSearchQuery] = useState("");

    // Mock data for recent registrations
    const recentRegistrations = [
        { id: "1", name: "Suresh Kumar", inmateId: "TH-9921", time: "10 mins ago", status: "Synced", location: "Block A" },
        { id: "2", name: "Amit Singh", inmateId: "TH-8823", time: "1 hour ago", status: "Pending", location: "Block C" },
        { id: "3", name: "Rahul Verma", inmateId: "TH-7712", time: "2 hours ago", status: "Synced", location: "Block B" },
    ];

    return (
        <div className="space-y-10 max-w-6xl mx-auto">

            {/* Header section */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-2">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <span className="px-2 py-0.5 bg-blue-50 text-blue-600 text-[10px] font-bold tracking-widest uppercase rounded border border-blue-100">Active Session</span>
                    </div>
                    <h1 className="text-4xl font-bold tracking-tight text-slate-900">Health Intake</h1>
                    <p className="text-slate-500 mt-2 text-lg">Manage patient registrations and TB screenings.</p>
                </div>

                <Link href="/dashboard/coordinator/new-patient">
                    <Button className="h-14 px-8 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl shadow-xl shadow-slate-900/10 flex items-center gap-3 transition-all hover:scale-[1.02] active:scale-[0.98]">
                        <Plus size={20} />
                        <span className="font-semibold">New Patient Intake</span>
                    </Button>
                </Link>
            </header>

            {/* Stats Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white border border-slate-200 p-8 rounded-[2rem] shadow-sm hover:shadow-md transition-shadow group relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 text-slate-100 group-hover:text-blue-50 transition-colors">
                        <ActivitySquare size={80} />
                    </div>
                    <p className="text-slate-500 font-bold text-xs uppercase tracking-widest mb-1">Today&apos;s Screenings</p>
                    <h2 className="text-4xl font-bold text-slate-900">14</h2>
                    <div className="mt-4 flex items-center gap-2 text-xs font-semibold text-emerald-600">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        <span>Increased by 12% today</span>
                    </div>
                </div>

                <div className="bg-white border border-slate-200 p-8 rounded-[2rem] shadow-sm hover:shadow-md transition-shadow relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 text-slate-100 group-hover:text-amber-50 transition-colors">
                        <CloudUpload size={80} />
                    </div>
                    <p className="text-slate-500 font-bold text-xs uppercase tracking-widest mb-1">Sync Queue</p>
                    <h2 className="text-4xl font-bold text-slate-900">{pendingCount}</h2>
                    <div className={`mt-4 flex items-center gap-2 text-xs font-semibold ${pendingCount > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                        {pendingCount > 0 ? (
                            <><div className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" /> <span>Awaiting synchronization</span></>
                        ) : (
                            <span>All records synced</span>
                        )}
                    </div>
                </div>

                <div className="bg-white border border-slate-200 p-8 rounded-[2rem] shadow-sm hover:shadow-md transition-shadow relative overflow-hidden group">
                    <div className="absolute top-0 right-0 p-4 text-slate-100 group-hover:text-emerald-50 transition-colors">
                        <Wifi size={80} />
                    </div>
                    <p className="text-slate-500 font-bold text-xs uppercase tracking-widest mb-1">System Status</p>
                    <h2 className="text-4xl font-bold text-emerald-600">Online</h2>
                    <div className="mt-4 flex items-center gap-2 text-xs font-semibold text-slate-400">
                        <span>Latency: 24ms</span>
                    </div>
                </div>
            </div>

            {/* List Section */}
            <div className="bg-white border border-slate-200 rounded-[2.5rem] shadow-sm overflow-hidden mt-6">
                <div className="p-8 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h3 className="text-xl font-bold text-slate-900">Recent Intake Protocols</h3>
                        <p className="text-sm text-slate-500 mt-1">Activity from the last 24 hours.</p>
                    </div>
                    <div className="relative w-full md:w-72">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <Input
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search Inmate ID or Name"
                            className="pl-12 h-12 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all"
                        />
                    </div>
                </div>

                <div className="divide-y divide-slate-100">
                    {recentRegistrations.map((item) => (
                        <div key={item.id} className="p-6 hover:bg-slate-50 transition-colors flex items-center justify-between group cursor-pointer">
                            <div className="flex items-center gap-5">
                                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${item.status === 'Synced' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-amber-50 text-amber-600 border border-amber-100'}`}>
                                    <User size={24} />
                                </div>
                                <div>
                                    <h4 className="font-bold text-slate-900 group-hover:text-slate-900 transition-colors">{item.name}</h4>
                                    <div className="flex items-center gap-3 mt-1">
                                        <span className="text-xs font-mono font-bold text-slate-400">{item.inmateId}</span>
                                        <span className="w-1 h-1 rounded-full bg-slate-300" />
                                        <span className="text-xs text-slate-500 flex items-center gap-1"><MapPin size={12} /> {item.location}</span>
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-8">
                                <div className="hidden md:flex flex-col items-end">
                                    <span className="text-xs text-slate-400 flex items-center gap-1"><Clock size={12} /> {item.time}</span>
                                    <span className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${item.status === 'Synced' ? 'text-emerald-500' : 'text-amber-500'}`}>{item.status}</span>
                                </div>
                                <ChevronRight className="text-slate-300 group-hover:text-slate-900 transition-transform group-hover:translate-x-1" size={20} />
                            </div>
                        </div>
                    ))}
                </div>

                <div className="p-6 bg-slate-50 text-center">
                    <button className="text-xs font-bold text-slate-500 hover:text-slate-900 transition-colors uppercase tracking-[0.2em]">View All Screenings</button>
                </div>
            </div>

            {/* Offline Engine Helper */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
                <div className="p-8 bg-slate-900 text-white rounded-[2.5rem] relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-8 opacity-10">
                        <BrainCircuit size={120} />
                    </div>
                    <h3 className="text-xl font-bold mb-2">Edge Computing Mode</h3>
                    <p className="text-slate-400 text-sm leading-relaxed mb-6">
                        System automatically detects bandwidth fluctuations. All data is cryptographically hashed and stored in local IndexedDB before relaying to central database.
                    </p>
                    <div className="flex gap-4">
                        <div className="px-4 py-2 bg-white/10 rounded-xl border border-white/5 border-t-white/10 text-xs font-mono">
                            BUFFER: {pendingCount} PKTS
                        </div>
                        <div className="px-4 py-2 bg-white/10 rounded-xl border border-white/5 border-t-white/10 text-xs font-mono">
                            LATENCY: 0.002s
                        </div>
                    </div>
                </div>

                <div className="p-8 bg-blue-600 text-white rounded-[2.5rem] relative overflow-hidden flex flex-col justify-center">
                    <div className="absolute top-0 right-0 p-8 opacity-10">
                        <ShieldCheck size={120} />
                    </div>
                    <h3 className="text-xl font-bold mb-4">Neural Protocol</h3>
                    <p className="text-blue-100 text-sm leading-relaxed mb-6">
                        Every patient registration requires a 3D-mapped biometric hash to prevent duplicate entries across state facilities.
                    </p>
                    <Link href="/dashboard/coordinator/new-patient">
                        <Button className="w-full h-12 bg-white text-blue-600 hover:bg-blue-50 font-bold border-none transition-all rounded-xl">
                            Run Verification
                        </Button>
                    </Link>
                </div>
            </div>

        </div>
    );
}
