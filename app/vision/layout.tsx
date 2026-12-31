import React from "react";
import { redirect } from "next/navigation";
import { requirePmSession } from "@/lib/requirePmSession";
import { TopHeader } from "@/components/hhxr/TopHeader";
import "@/components/vision/vision.css";

export const dynamic = "force-dynamic";

export default async function VisionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const guard = await requirePmSession();
  if (!guard.ok) {
    if (guard.status === 401) {
      redirect("/login?next=/vision");
    }
    redirect("/dashboard/MP");
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F6F1]">
      <TopHeader mode="pm" userRole={guard.session?.user?.role || null} />
      <div className="vision-shell flex-1 min-w-0 bg-[#F7F6F1]">{children}</div>
    </div>
  );
}
