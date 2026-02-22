"use client";

import { useEffect, useState } from "react";
import { getSystemAuditLogs } from "@/actions/audit";
import { Terminal, DatabaseBackup, Activity, ShieldAlert, Cpu, ChevronRight, Search, ShieldCheck, Database, HardDrive, RefreshCw, AlertCircle, TerminalSquare } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function SuperAdminDashboard() {
    const [logs, setLogs] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");

    useEffect(() => {
        async function load() {
            setLoading(true);
            const res = await getSystemAuditLogs(50);
            if (res.success && res.data) setLogs(res.data);
            setLoading(false);
        }
        load();
    }, []);

    const filteredLogs = logs.filter(log =>
        log.user?.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        log.action.toLowerCase().includes(searchQuery.toLowerCase())
    );

    return (
        <div className="space-y-10 max-w-6xl mx-auto">

            {/* Header */}
            <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-2">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <span className="px-2 py-0.5 bg-red-50 text-red-600 text-[10px] font-bold tracking-widest uppercase rounded border border-red-100 italic">Restricted Access</span>
                    </div>
                    <h1 className="text-4xl font-bold tracking-tight text-slate-900">God&apos;s View</h1>
                    <p className="text-slate-500 mt-2 text-lg">Master infrastructure control and immutable audit logs.</p>
                </div>

                <div className="flex items-center gap-3 p-4 bg-slate-900 text-white rounded-2xl shadow-xl shadow-slate-900/10">
                    <Cpu className="text-red-500" size={20} />
                    <span className="text-xs font-bold tracking-widest uppercase">Root Protocol Active</span>
                </div>
            </header>

            {/* Core Infrastructure Controls */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="bg-white border border-slate-200 p-8 rounded-[2.5rem] shadow-sm flex items-center justify-between group hover:shadow-md transition-all">
                    <div className="flex items-center gap-6">
                        <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center border border-red-100 group-hover:scale-110 transition-transform">
                            <DatabaseBackup size={32} />
                        </div>
                        <div>
                            <h3 className="text-xl font-bold text-slate-900">Database Snapshot</h3>
                            <p className="text-slate-500 text-sm font-medium mt-1">Generate complete SQL dump of current state.</p>
                        </div>
                    </div>
                    <Button variant="outline" className="border-red-100 text-red-600 hover:bg-red-50 font-bold rounded-xl h-12 px-6">
                        Trigger Backup
                    </Button>
                </div>

                <div className="bg-white border border-slate-200 p-8 rounded-[2.5rem] shadow-sm flex items-center justify-between group hover:shadow-md transition-all">
                    <div className="flex items-center gap-6">
                        <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center border border-indigo-100 group-hover:scale-110 transition-transform">
                            <ShieldAlert size={32} />
                        </div>
                        <div>
                            <h3 className="text-xl font-bold text-slate-900">Infrastructure Relay</h3>
                            <p className="text-slate-500 text-sm font-medium mt-1">Flush banned IPs and clear proxy cache.</p>
                        </div>
                    </div>
                    <Button variant="outline" className="border-indigo-100 text-indigo-600 hover:bg-indigo-50 font-bold rounded-xl h-12 px-6">
                        Flush Cache
                    </Button>
                </div>
            </div>

            {/* Audit Trail */}
            <div className="bg-white border border-slate-200 rounded-[2.5rem] shadow-sm overflow-hidden mt-6">
                <div className="p-8 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-slate-900 text-white rounded-2xl flex items-center justify-center">
                            <TerminalSquare size={24} />
                        </div>
                        <div>
                            <h3 className="text-xl font-bold text-slate-900">Secure Audit Trail</h3>
                            <p className="text-sm text-slate-500 mt-1">Immutable log of system-level mutations.</p>
                        </div>
                    </div>
                    <div className="relative w-full md:w-72">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <Input
                            value={searchQuery}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
                            placeholder="Actor Name or Action"
                            className="pl-12 h-12 bg-slate-50 border-slate-200 rounded-xl focus:bg-white transition-all font-medium"
                        />
                    </div>
                </div>

                <div className="overflow-x-auto">
                    {loading ? (
                        <div className="p-24 flex flex-col items-center justify-center gap-4 text-slate-400">
                            <RefreshCw className="animate-spin" size={32} />
                            <p className="font-semibold tracking-widest uppercase text-xs">Connecting to Audit Engine...</p>
                        </div>
                    ) : filteredLogs.length === 0 ? (
                        <div className="p-20 text-center text-slate-400">
                            <ShieldCheck size={48} className="mx-auto mb-4 opacity-10" />
                            <p className="text-lg font-bold">No Records Detected</p>
                            <p className="text-sm">{searchQuery ? "No audit logs match your search." : "Audit chain is currently in sync."}</p>
                        </div>
                    ) : (
                        <table className="w-full text-left">
                            <thead className="bg-slate-50 border-b border-slate-100">
                                <tr className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em]">
                                    <th className="px-8 py-4">Timestamp</th>
                                    <th className="px-6 py-4">Actor</th>
                                    <th className="px-6 py-4">Operation</th>
                                    <th className="px-6 py-4">Identity Context</th>
                                    <th className="px-8 py-4 text-right">Data Signature</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredLogs.map((log) => (
                                    <tr key={log.id} className="hover:bg-slate-50/50 transition-colors group">
                                        <td className="px-8 py-6">
                                            <div className="flex flex-col">
                                                <span className="text-xs font-bold text-slate-900">{new Date(log.createdAt).toLocaleDateString()}</span>
                                                <span className="text-[10px] font-mono text-slate-400 mt-1">{new Date(log.createdAt).toLocaleTimeString()}</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-6 font-bold text-sm text-slate-700">
                                            {log.user?.name || log.userId}
                                        </td>
                                        <td className="px-6 py-6">
                                            <span className={`px-2.5 py-1 text-[10px] font-bold rounded-full border uppercase tracking-widest ${log.action.includes('EXPORT') ? 'bg-indigo-50 text-indigo-600 border-indigo-100' :
                                                log.action.includes('RESET') ? 'bg-amber-50 text-amber-600 border-amber-100' :
                                                    'bg-emerald-50 text-emerald-600 border-emerald-100'
                                                }`}>
                                                {log.action}
                                            </span>
                                        </td>
                                        <td className="px-6 py-6">
                                            <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                                                {log.user?.role || "SYSTEM"}
                                            </span>
                                        </td>
                                        <td className="px-8 py-6 text-right">
                                            <p className="text-[10px] font-mono text-slate-400 max-w-[180px] truncate ml-auto">
                                                {log.details ? JSON.stringify(log.details) : `Tgt: ${log.entity} [${log.entityId || 'N/A'}]`}
                                            </p>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>

        </div>
    );
}
