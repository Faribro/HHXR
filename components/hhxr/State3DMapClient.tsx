"use client";

import React from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";

const GisAtlasCanvas = dynamic(() => import("./GisAtlasCanvas"), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 w-screen h-[100dvh] flex items-center justify-center bg-[#E2E8F0]">
      <div className="bg-white border-[1.5px] border-[#0F172A] rounded-[2px] shadow-[3px_3px_0_#0F172A] px-4 py-2.5 text-[12px] font-bold text-[#0F172A]">
        Loading Map…
      </div>
    </div>
  ),
});

export function State3DMapClient() {
  const { data: session } = useSession();
  const role = session?.user?.role || null;
  const statesArr = Array.isArray(session?.user?.states) ? session.user.states : [];
  const isPm = role === "PM" || statesArr.includes("*");
  const firstState =
    statesArr[0] && statesArr[0] !== "*"
      ? statesArr[0].toUpperCase()
      : undefined;

  const backHref = isPm ? "/dashboard/pm" : `/dashboard/${firstState || "MP"}`;

  return (
    <main className="fixed inset-0 w-screen h-[100dvh] overflow-hidden bg-[#E2E8F0]">
      <GisAtlasCanvas backHref={backHref} />
    </main>
  );
}
