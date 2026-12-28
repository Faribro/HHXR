import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requirePmSession } from "@/lib/requirePmSession";
import SamadhaanDashboard from "@/components/vision/SamadhaanDashboard";

export const dynamic = "force-dynamic";

export default async function VisionPage() {
  const guard = await requirePmSession();
  if (!guard.ok) {
    if (guard.status === 401) {
      redirect("/login?next=/vision");
    }
    redirect("/dashboard/MP");
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] bg-[#F4F6F9] flex items-center justify-center text-sm font-semibold text-[#0B3C68]">
          Loading VISION…
        </div>
      }
    >
      <SamadhaanDashboard />
    </Suspense>
  );
}
