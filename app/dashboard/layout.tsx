import React from "react";
import { GateArrivalVeil } from "@/components/hhxr/GateArrivalVeil";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      <GateArrivalVeil>{children}</GateArrivalVeil>
    </div>
  );
}
