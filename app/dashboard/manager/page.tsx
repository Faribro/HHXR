"use client";

import { useState, useEffect } from "react";
import { getPendingUsers, approveUser, generateCSCReport } from "@/actions/spm";
import { MonitorPlay, Check, Loader2, UserX, Download, FileSpreadsheet, List, Shield, Users, ChevronRight, Search, Clock, ShieldCheck, Mail, Phone, Calendar, ArrowRight, Table } from "lucide-react";
import * as XLSX from "xlsx";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type PendingUser = {
    id: string;
    name: string;
    email: string;
    phone: string;
    role: string;
    createdAt: Date;
};

export default function ManagerDashboard() {
    const [activeTab, setActiveTab] = useState<'access' | 'reports'>('access');
    const [users, setUsers] = useState<PendingUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [processingId, setProcessingId] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState("");

    const fetchUsers = async () => {
        setLoading(true);
        const res = await getPendingUsers();
        if (res.success && res.data) {
            setUsers(res.data);
        }
        setLoading(false);
    };

    useEffect(() => {
        fetchUsers();
    }, []);

    const handleApprove = async (id: string) => {
        setProcessingId(id);
        const res = await approveUser(id);
        if (res.success) {
            await fetchUsers();
        }
        setProcessingId(null);
    };

    const handleExport = async (type: string) => {
        try {
            const res = await generateCSCReport();
            if (res.success && res.data && res.data.length > 0) {
                const ws = XLSX.utils.json_to_sheet(res.data);
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, "Verified_Screenings");
                XLSX.writeFile(wb, `HHXR_${type}_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
            } else {
                alert("Export failed or no verified data available.");
            }
        } catch (e) {
            alert("Export failed. Please ensure all dependencies are resolved.");
        }
    };

    const filteredUsers = users.filter(u =>
        u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        u.email.toLowerCase().includes(searchQuery.toLowerCase())
    );

    return (
        <div className="space-y-10 max-w-6xl mx-auto">

            {/* Header */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-2">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <span className="px-2 py-0.5 bg-slate-900 text-white text-[10px] font-bold tracking-widest uppercase rounded border border-slate-900">Level 4 Access</span>
                    </div>
                    <h1 className="text-4xl font-bold tracking-tight text-slate-900">Command Center</h1>
                    <p className="text-slate-500 mt-2 text-lg">Infrastructure oversight and state-level data governance.</p>
                </div>

                <div className="flex items-center gap-3 p-4 bg-emerald-50 border border-emerald-100 rounded-2xl">
                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-xs font-bold text-emerald-700 uppercase tracking-widest">Network Secure</span>
                </div>
            </header>

            {/* Navigation Tabs */}
            <div className="flex p-1 bg-slate-100 rounded-2xl w-fit">
                <button
                    onClick={() => setActiveTab('access')}
                    className={`px-8 py-3 rounded-xl text-sm font-bold transition-all ${activeTab === 'access' ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                        }`}
                >
                    Access Requests
                </button>
                <button
                    onClick={() => setActiveTab('reports')}
                    className={`px-8 py-3 rounded-xl text-sm font-bold transition-all ${activeTab === 'reports' ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                        }`}
                >
                    State Reports
                </button>
            </div>

            <main>
                <AnimatePresence mode="wait">
                    {activeTab === 'access' ? (
                        <motion.div
                            key="access"
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                            className="bg-white border border-slate-200 rounded-[2.5rem] shadow-sm overflow-hidden"
                        >
                            <div className="p-8 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
                                <div>
                                    <h3 className="text-xl font-bold text-slate-900">Authorization Queue</h3>
                                    <p className="text-sm text-slate-500 mt-1">Review and approve new facility operatives.</p>
                                </div>
                                <div className="relative w-full md:w-72">
                                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                                    <Input
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Search by name or email"
                                        className="pl-12 h-12 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all"
                                    />
                                </div>
                            </div>

                            <div className="overflow-x-auto">
                                {loading ? (
                                    <div className="p-20 flex flex-col items-center justify-center gap-4 text-slate-400">
                                        <Loader2 className="animate-spin" size={32} />
                                        <p className="font-semibold">Retrieving secure records...</p>
                                    </div>
                                ) : filteredUsers.length === 0 ? (
                                    <div className="p-20 text-center text-slate-400">
                                        <UserX size={48} className="mx-auto mb-4 opacity-20" />
                                        <p className="text-lg font-bold">Queue Empty</p>
                                        <p className="text-sm">{searchQuery ? "No users match your search." : "No pending authorizations at this time."}</p>
                                    </div>
                                ) : (
                                    <table className="w-full text-left">
                                        <thead className="bg-slate-50 border-b border-slate-100">
                                            <tr className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">
                                                <th className="px-8 py-4">Operative Details</th>
                                                <th className="px-6 py-4">Contact Info</th>
                                                <th className="px-6 py-4">Assigned Role</th>
                                                <th className="px-6 py-4">Request Date</th>
                                                <th className="px-8 py-4 text-right">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {filteredUsers.map((user) => (
                                                <tr key={user.id} className="hover:bg-slate-50/50 transition-colors group">
                                                    <td className="px-8 py-6">
                                                        <div className="flex items-center gap-4">
                                                            <div className="w-10 h-10 rounded-full bg-slate-900 flex items-center justify-center text-xs font-bold text-white uppercase">
                                                                {user.name.charAt(0)}
                                                            </div>
                                                            <span className="font-bold text-slate-900">{user.name}</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-6">
                                                        <div className="space-y-1">
                                                            <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
                                                                <Mail size={12} className="text-slate-400" />
                                                                {user.email}
                                                            </div>
                                                            <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
                                                                <Phone size={12} className="text-slate-400" />
                                                                {user.phone}
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-6">
                                                        <span className="text-[10px] font-bold px-2.5 py-1 bg-slate-100 text-slate-600 rounded-full border border-slate-200 uppercase tracking-widest">
                                                            {user.role}
                                                        </span>
                                                    </td>
                                                    <td className="px-6 py-6 font-mono text-xs text-slate-400">
                                                        {new Date(user.createdAt).toLocaleDateString()}
                                                    </td>
                                                    <td className="px-8 py-6 text-right">
                                                        <Button
                                                            onClick={() => handleApprove(user.id)}
                                                            disabled={processingId === user.id}
                                                            className="h-10 px-6 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl shadow-lg shadow-emerald-500/10 font-bold text-xs"
                                                        >
                                                            {processingId === user.id ? <Loader2 size={16} className="animate-spin" /> : "Authorize"}
                                                        </Button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </motion.div>
                    ) : (
                        <motion.div
                            key="reports"
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
                        >
                            <div className="bg-white border border-slate-200 rounded-[2.5rem] p-10 flex flex-col items-center text-center shadow-sm group hover:shadow-md transition-all">
                                <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mb-6 border border-blue-100 group-hover:scale-110 transition-transform">
                                    <Download size={32} />
                                </div>
                                <h3 className="text-xl font-bold text-slate-900 mb-2">CSC Consolidate</h3>
                                <p className="text-slate-500 text-sm mb-8 font-medium leading-relaxed">Verified screenings across all facility nodes for central government reporting.</p>
                                <Button onClick={() => handleExport('CSC')} className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl font-bold flex items-center gap-2 group/btn">
                                    Generate XLSX <ArrowRight size={18} className="group-hover/btn:translate-x-1 transition-transform" />
                                </Button>
                            </div>

                            <div className="bg-white border border-slate-200 rounded-[2.5rem] p-10 flex flex-col items-center text-center shadow-sm group hover:shadow-md transition-all">
                                <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mb-6 border border-emerald-100 group-hover:scale-110 transition-transform">
                                    <FileSpreadsheet size={32} />
                                </div>
                                <h3 className="text-xl font-bold text-slate-900 mb-2">State Jurisdiction</h3>
                                <p className="text-slate-500 text-sm mb-8 font-medium leading-relaxed">Aggregated performance and screening efficacy data for the current state.</p>
                                <Button onClick={() => handleExport('State')} className="w-full h-14 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold flex items-center gap-2 group/btn">
                                    Export State Data <ArrowRight size={18} className="group-hover/btn:translate-x-1 transition-transform" />
                                </Button>
                            </div>

                            <div className="bg-white border border-slate-200 rounded-[2.5rem] p-10 flex flex-col items-center text-center shadow-sm group hover:shadow-md transition-all">
                                <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center mb-6 border border-indigo-100 group-hover:scale-110 transition-transform">
                                    <Table size={32} />
                                </div>
                                <h3 className="text-xl font-bold text-slate-900 mb-2">Annexure Matrix</h3>
                                <p className="text-slate-500 text-sm mb-8 font-medium leading-relaxed">Matching records for health facility targets and symptomatic patients.</p>
                                <Button onClick={() => handleExport('Annexure')} className="w-full h-14 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-bold flex items-center gap-2 group/btn">
                                    Annexure 1 & 2 <ArrowRight size={18} className="group-hover/btn:translate-x-1 transition-transform" />
                                </Button>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </main>

        </div>
    );
}
