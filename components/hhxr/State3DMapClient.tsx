"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { TopHeader } from "./TopHeader";

const GisAtlasCanvas = dynamic(() => import("./GisAtlasCanvas"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[calc(100vh-56px)] min-h-[560px] flex items-center justify-center bg-[#E2E8F0]">
      <div className="bg-white border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] px-4 py-2.5 text-[12px] font-bold text-[#0F172A]">
        Loading 3D Multi-Terrain GIS Atlas…
      </div>
    </div>
  ),
});

export function State3DMapClient() {
  const { data: session } = useSession();
  const [scopeLabel, setScopeLabel] = useState<string>("");

  const isPm = session?.user?.role === "PM";
  const firstState =
    Array.isArray(session?.user?.states) &&
    session.user.states[0] &&
    session.user.states[0] !== "*"
      ? session.user.states[0].toUpperCase()
      : undefined;

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <TopHeader
        mode={isPm ? "pm" : "state"}
        stateCode={firstState}
        stateName={isPm ? undefined : scopeLabel || firstState}
      />
      <main className="flex-1">
        <GisAtlasCanvas onScopeChange={setScopeLabel} />
      </main>
    </div>
  );
}
