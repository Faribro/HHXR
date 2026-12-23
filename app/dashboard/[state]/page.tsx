import React from "react";
import { notFound } from "next/navigation";
import { getStateMonths } from "@/lib/sheetsEngine";
import { AVAILABLE_YEARS } from "@/lib/monthNav";
import { StateMonthsClient } from "@/components/hhxr/StateMonthsClient";

export const dynamic = "force-dynamic";

export default async function StateDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ state: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { state } = await params;
  const sp = await searchParams;
  const parsedYear = Number(sp.year);
  const year = AVAILABLE_YEARS.includes(parsedYear)
    ? parsedYear
    : AVAILABLE_YEARS[0];
  const data = await getStateMonths(state, year);
  if (!data) {
    notFound();
  }
  return <StateMonthsClient initialData={data} />;
}
