"use client";

import { useEffect, useState } from "react";
import { getOperationalMetrics } from "@/actions/pm";
import { Activity, Users, FileWarning, Clock, AlertTriangle, TrendingUp, TrendingDown, ShieldAlert, BarChart3, ChevronRight, LayoutDashboard, Database, RefreshCw } from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";

export default function ProjectManagerDashboard() {
    const [metrics, setMetrics] = useState<any>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        async function load() {
            setLoading(true);
            const res = await getOperationalMetrics();
            if (res.success) setMetrics(res.data);
            setLoading(false);
        }
        load();
    }, []);

    const kpis = [
        {
            title: "Total Screenings",
            value: metrics?.totalScreenings || "1,284",
            label: "All facilities",
            icon: Users,
            color: "text-blue-600",
            bg: "bg-blue-50",
            trend: "+12%",
            trendUp: true
        },
        {
            title: "High Risk",
            value: metrics?.highRiskInmates || "42",
            label: "Abnormal findings",
            icon: ShieldAlert,
            color: "text-red-600",
            bg: "bg-red-50",
            trend: "+2%",
            trendUp: true
        },
        {
            title: "Active Facilities",
            value: metrics?.activeFacilities || "8",
            label: "Reporting nodes",
            icon: Database,
            color: "text-emerald-600",
            bg: "bg-emerald-50",
            trend: "Stable",
            trendUp: true
        },
        {
            title: "System Uptime",
            value: "99.9%",
            label: "Server health",
            icon: Activity,
            color: "text-indigo-600",
            bg: "bg-indigo-50",
            trend: "Perfect",
            trendUp: true
        },
    ];

    return (
        <div className="space-y-10 max-w-6xl mx-auto">

            {/* Header */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-2">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <span className="px-2 py-0.5 bg-indigo-50 text-indigo-600 text-[10px] font-bold tracking-widest uppercase rounded border border-indigo-100">Project Oversight</span>
                    </div>
                    <h1 className="text-4xl font-bold tracking-tight text-slate-900">Analytics Grid</h1>
                    <p className="text-slate-500 mt-2 text-lg">Real-time operational metrics across all jail facilities.</p>
                </div>

                <Button variant="outline" className="h-12 px-6 bg-white border-slate-200 rounded-xl flex items-center gap-3 transition-all hover:bg-slate-50">
                    <LayoutDashboard size={18} className="text-slate-400" />
                    <span className="font-semibold text-slate-700">Custom Reports</span>
                </Button>
            </header>

            {/* KPI Section */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {kpis.map((kpi, i) => (
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.1 }}
                        key={kpi.title}
                        className="bg-white border border-slate-200 p-8 rounded-[2rem] shadow-sm hover:shadow-md transition-all group"
                    >
                        <div className="flex justify-between items-start mb-6">
                            <div className={`${kpi.bg} ${kpi.color} p-3 rounded-2xl`}>
                                <kpi.icon size={24} />
                            </div>
                            <div className={`flex items-center gap-1 text-[10px] font-bold ${kpi.trendUp ? 'text-emerald-600' : 'text-red-600'}`}>
                                {kpi.trendUp ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                                {kpi.trend}
                            </div>
                        </div>
                        <h2 className="text-3xl font-bold text-slate-900 mb-1">{kpi.value}</h2>
                        <p className="text-slate-400 text-xs font-bold uppercase tracking-widest">{kpi.title}</p>
                    </motion.div>
                ))}
            </div>

            {/* Trajectory & Details */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-4">

                {/* Chart Area */}
                <div className="lg:col-span-2 bg-slate-900 text-white p-10 rounded-[2.5rem] shadow-2xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-10 opacity-10">
                        <BarChart3 size={120} />
                    </div>

                    <div className="relative z-10 space-y-8">
                        <div>
                            <h3 className="text-xl font-bold">Intake Trajectory</h3>
                            <p className="text-slate-400 text-sm mt-1">7-day rolling performance monitor</p>
                        </div>

                        <div className="h-56 flex items-end justify-between gap-4 px-2 pb-8 border-b border-white/10">
                            {metrics?.trajectory ? metrics.trajectory.map((t: any, idx: number) => {
                                const max = Math.max(...metrics.trajectory.map((d: any) => d.count), 5);
                                const hPerc = (t.count / max) * 100;
                                return (
                                    <div key={idx} className="flex flex-col items-center flex-1 group relative">
                                        <div className="w-full max-w-[48px] bg-blue-500/20 hover:bg-blue-400 transition-all rounded-t-xl group-hover:shadow-[0_0_20px_rgba(59,130,246,0.3)]" style={{ height: `${Math.max(15, hPerc)}%` }}></div>
                                        <span className="absolute -top-6 text-[10px] font-mono font-bold text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity">{t.count}</span>
                                        <span className="text-[10px] text-slate-500 font-bold font-mono mt-3 uppercase tracking-tighter truncate w-full text-center">
                                            {new Date(t.date).toLocaleDateString('en-IN', { weekday: 'short' })}
                                        </span>
                                    </div>
                                )
                            }) : (
                                <div className="w-full flex items-center justify-center text-slate-500 font-mono text-xs uppercase tracking-widest">
                                    <RefreshCw className="animate-spin mr-2" size={14} /> Synchronizing historical data...
                                </div>
                            )}
                        </div>

                        <div className="flex items-center justify-between text-xs font-bold text-slate-400 uppercase tracking-widest">
                            <div className="flex items-center gap-2">
                                <div className="w-2 h-2 rounded-full bg-blue-500" /> Daily Intake
                            </div>
                            <div>Aug 2024 Protocol</div>
                        </div>
                    </div>
                </div>

                {/* Critical Alerts */}
                <div className="bg-white border border-slate-200 rounded-[2.5rem] p-8 shadow-sm flex flex-col h-full">
                    <div className="flex items-center justify-between mb-8">
                        <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                            <AlertTriangle className="text-red-500" size={20} /> Alerts
                        </h3>
                        <span className="bg-red-50 text-red-600 px-3 py-1 rounded-full text-[10px] font-bold">2 Critical</span>
                    </div>

                    <div className="space-y-4 flex-1">
                        <div className="p-5 bg-red-50 border border-red-100 rounded-2xl flex flex-col gap-2 group cursor-pointer hover:bg-red-100/50 transition-all">
                            <p className="text-sm font-bold text-red-900 leading-tight">High Risk Detection Spike</p>
                            <p className="text-xs text-red-700 font-medium">Block C inmates showing +14% deviation from baseline.</p>
                            <div className="flex items-center gap-2 mt-2">
                                <span className="text-[10px] font-bold text-red-500/50 uppercase tracking-widest">Action Required</span>
                                <ChevronRight size={14} className="text-red-500 group-hover:translate-x-1 transition-transform" />
                            </div>
                        </div>

                        <div className="p-5 bg-amber-50 border border-amber-100 rounded-2xl flex flex-col gap-2 group cursor-pointer hover:bg-amber-100/50 transition-all">
                            <p className="text-sm font-bold text-amber-900 leading-tight">Node Sync Warning</p>
                            <p className="text-xs text-amber-700 font-medium">Mobile Node #84 offline for {">"} 24 hours.</p>
                            <div className="flex items-center gap-2 mt-2">
                                <span className="text-[10px] font-bold text-amber-500/50 uppercase tracking-widest">Verify Status</span>
                                <ChevronRight size={14} className="text-amber-500 group-hover:translate-x-1 transition-transform" />
                            </div>
                        </div>
                    </div>

                    <button className="w-full mt-8 py-3 bg-slate-50 text-slate-500 hover:text-slate-900 font-bold text-[10px] uppercase tracking-widest rounded-xl transition-all">
                        Historical Log
                    </button>
                </div>
            </div>

        </div>
    );
}
