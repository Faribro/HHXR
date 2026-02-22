"use client";

import { useSession, signOut } from "next-auth/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Activity, Users, ShieldCheck, Database, FileText } from "lucide-react";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    const { data: session } = useSession();
    const pathname = usePathname();
    const role = session?.user?.role;

    const getLinks = () => {
        switch (role) {
            case "SPM":
                return [{ href: "/dashboard/manager", label: "Command Center", icon: ShieldCheck }];
            case "PM":
                return [{ href: "/dashboard/project-manager", label: "Analytics Grid", icon: Activity }];
            case "ME":
                return [{ href: "/dashboard/monitoring", label: "Verification Hub", icon: Database }];
            case "PC":
                return [{ href: "/dashboard/coordinator", label: "Intake Engine", icon: Users }];
            default:
                return [];
        }
    };

    const navLinks = getLinks();

    return (
        <div className="flex flex-col md:flex-row min-h-screen bg-[#fafafa] text-slate-900 font-sans selection:bg-slate-900 selection:text-white">
            {/* Desktop Sidebar */}
            <aside className="hidden md:flex flex-col w-72 border-r border-slate-200 bg-white shadow-sm z-30">
                <div className="p-8 pb-6 flex flex-col gap-2">
                    <div className="flex items-center gap-3 mb-6">
                        <div className="bg-slate-900 p-2 text-white rounded-xl shadow-lg">
                            <Activity size={24} />
                        </div>
                        <div className="flex flex-col">
                            <h1 className="text-xl font-bold tracking-tight text-slate-900">Alliance</h1>
                            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">{role} Portal</span>
                        </div>
                    </div>
                </div>

                <nav className="flex-1 px-4 space-y-1.5 mt-2">
                    <div className="px-4 mb-2">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-[0.2em] mb-4">Main Menu</p>
                    </div>
                    {navLinks.map((link) => {
                        const Icon = link.icon;
                        const isActive = pathname === link.href;
                        return (
                            <Link
                                key={link.href}
                                href={link.href}
                                className={`flex items-center gap-3 px-4 py-3.5 rounded-2xl transition-all duration-300 group ${isActive
                                    ? "bg-slate-900 text-white shadow-lg shadow-slate-900/10"
                                    : "text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                    }`}
                            >
                                <Icon size={20} className={isActive ? "text-white" : "text-slate-400 group-hover:text-slate-600"} />
                                <span className={`font-semibold text-sm ${isActive ? "text-white" : "text-slate-600"}`}>{link.label}</span>
                            </Link>
                        );
                    })}
                </nav>

                <div className="p-6 mt-auto border-t border-slate-100 space-y-6">
                    <div className="px-2">
                        <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-2xl border border-slate-100">
                            <div className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
                            <span className="text-[10px] text-slate-600 font-bold tracking-widest uppercase">Sync: Online</span>
                        </div>
                    </div>
                    <button
                        onClick={() => signOut({ callbackUrl: "/login" })}
                        className="w-full flex items-center gap-3 px-4 py-3 text-red-600 hover:bg-red-50 rounded-2xl transition-all group"
                    >
                        <LogOut size={20} className="text-red-400 group-hover:text-red-600" />
                        <span className="font-bold text-sm">Sign Out</span>
                    </button>
                </div>
            </aside>

            {/* Main Content */}
            <main className="flex-1 overflow-y-auto w-full h-full relative">
                <div className="absolute inset-0 bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(ellipse_60%_60%_at_50%_0%,#000_70%,transparent_100%)] pointer-events-none opacity-30" />
                <div className="relative z-10 p-6 md:p-10 pb-24 md:pb-10 max-w-7xl mx-auto min-h-screen">
                    {children}
                </div>
            </main>

            {/* Mobile Bottom Nav */}
            <nav className="md:hidden fixed bottom-6 left-6 right-6 bg-white/80 backdrop-blur-xl border border-slate-200/60 shadow-2xl rounded-[2.5rem] p-3 z-50 flex items-center justify-around">
                {navLinks.map((link) => {
                    const Icon = link.icon;
                    const isActive = pathname === link.href;
                    return (
                        <Link
                            key={link.href}
                            href={link.href}
                            className={`flex flex-col items-center gap-1.5 p-3 rounded-full transition-all ${isActive ? "bg-slate-900 text-white shadow-lg" : "text-slate-500"
                                }`}
                        >
                            <Icon size={24} />
                        </Link>
                    );
                })}
                <button
                    onClick={() => signOut({ callbackUrl: "/login" })}
                    className="flex flex-col items-center gap-1.5 p-3 rounded-full text-red-500 bg-red-50/50"
                >
                    <LogOut size={24} />
                </button>
            </nav>
        </div>
    );
}
