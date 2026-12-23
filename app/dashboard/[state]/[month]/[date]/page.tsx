import React from "react";
import { notFound } from "next/navigation";
import { getEnvConfig } from "@/lib/env";
import { getDailyLinelist } from "@/lib/sheetsEngine";
import { DailyLinelistClient } from "@/components/hhxr/DailyLinelistClient";

export const dynamic = "force-dynamic";

export default async function DailyLinelistPage({
  params,
}: {
  params: Promise<{ state: string; month: string; date: string }>;
}) {
  const { state, month, date } = await params;
  const env = getEnvConfig();
  const data = await getDailyLinelist(state, month, date);
  if (!data) {
    notFound();
  }
  return (
    <DailyLinelistClient
      initialData={data}
      routeStateParam={state}
      samadhaanOsBaseUrl={env.samadhaanOsBaseUrl}
    />
  );
}
