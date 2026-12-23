import React from "react";
import { notFound } from "next/navigation";
import { getEnvConfig } from "@/lib/env";
import { getInmateRecord } from "@/lib/sheetsEngine";
import { FollowUpFormClient } from "@/components/hhxr/FollowUpFormClient";

export const dynamic = "force-dynamic";

export default async function UpdateInmatePage({
  params,
  searchParams,
}: {
  params: Promise<{ state: string; month: string; date: string; inmateId: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const { state, month, date, inmateId } = await params;
  const { step } = await searchParams;
  const env = getEnvConfig();
  const found = await getInmateRecord(state, decodeURIComponent(inmateId));
  if (!found) {
    notFound();
  }

  return (
    <FollowUpFormClient
      state={found.state}
      record={found.record}
      yearMonth={month}
      date={date}
      routeStateParam={state}
      samadhaanOsBaseUrl={env.samadhaanOsBaseUrl}
      activeStep={step}
    />
  );
}
