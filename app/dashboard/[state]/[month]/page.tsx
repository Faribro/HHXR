import React from "react";
import { notFound } from "next/navigation";
import { getVertexCalendar } from "@/lib/sheetsEngine";
import { VertexCalendar } from "@/components/hhxr/vertex";

export const dynamic = "force-dynamic";

export default async function StateMonthCalendarPage({
  params,
}: {
  params: Promise<{ state: string; month: string }>;
}) {
  const { state, month } = await params;
  const data = await getVertexCalendar(state, month);
  if (!data) {
    notFound();
  }
  return <VertexCalendar initialData={data} routeStateParam={state} />;
}
