import React from "react";
import { getEnvConfig } from "@/lib/env";
import { getPmSummary } from "@/lib/sheetsEngine";
import { PmConsolidatedClient } from "@/components/hhxr/PmConsolidatedClient";

export const dynamic = "force-dynamic";

export default async function PmDashboardPage() {
  const env = getEnvConfig();
  const data = await getPmSummary(2026);
  return <PmConsolidatedClient initialData={data} hhxrArchiveUrl={env.samadhaanHhxrFolderUrl} />;
}
