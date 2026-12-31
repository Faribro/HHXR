import React from "react";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getEnvConfig } from "@/lib/env";
import { getPmSummary } from "@/lib/sheetsEngine";
import { PmConsolidatedClient } from "@/components/hhxr/PmConsolidatedClient";

export const dynamic = "force-dynamic";

export default async function PmDashboardPage() {
  const env = getEnvConfig();
  const [data, session] = await Promise.all([
    getPmSummary(2026),
    getServerSession(authOptions),
  ]);
  return (
    <PmConsolidatedClient
      initialData={data}
      hhxrArchiveUrl={env.samadhaanHhxrFolderUrl}
      userRole={session?.user?.role || null}
    />
  );
}
