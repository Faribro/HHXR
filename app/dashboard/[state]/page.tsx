import React from "react";
import { notFound } from "next/navigation";
import { getStateMonths } from "@/lib/sheetsEngine";
import { StateMonthsClient } from "@/components/hhxr/StateMonthsClient";

export const dynamic = "force-dynamic";

export default async function StateDashboardPage({
  params,
}: {
  params: Promise<{ state: string }>;
}) {
  const { state } = await params;
  const data = await getStateMonths(state, 2026);
  if (!data) {
    notFound();
  }
  return <StateMonthsClient initialData={data} />;
}
