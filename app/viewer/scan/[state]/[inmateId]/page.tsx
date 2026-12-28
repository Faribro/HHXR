import React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions, canAccessState } from "@/lib/auth";
import { resolveInmateMediaStatus } from "@/lib/inmateMediaResolver";
import { DicomScanViewer } from "@/components/hhxr/DicomScanViewer";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ state: string; inmateId: string }>;
  searchParams: Promise<{ date?: string; facility?: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { inmateId } = await params;
  const decoded = decodeURIComponent(inmateId);
  return {
    title: `${decoded} · Screening Scan — SAMADHAAN HHXR`,
  };
}

export default async function ViewerScanPage({ params, searchParams }: PageProps) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.role) {
    redirect("/login");
  }

  const { state, inmateId } = await params;
  const sp = await searchParams;
  const decodedState = decodeURIComponent(state).toUpperCase();
  const decodedId = decodeURIComponent(inmateId).trim();

  if (!canAccessState(session.user.role, session.user.states, decodedState)) {
    redirect("/unauthorized");
  }

  const status = await resolveInmateMediaStatus({
    inmateId: decodedId,
    state: decodedState,
    date: sp.date,
    facility: sp.facility,
  });

  return (
    <DicomScanViewer
      stateCode={decodedState}
      inmateId={decodedId}
      date={sp.date}
      facility={sp.facility}
      initialMatches={status.dcm.matches}
      hasPdf={status.pdf.available}
    />
  );
}
