import React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { Download, ExternalLink, FileImage } from "lucide-react";
import { authOptions, canAccessState } from "@/lib/auth";
import { resolveInmateMediaStatus } from "@/lib/inmateMediaResolver";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ state: string; inmateId: string }>;
  searchParams: Promise<{ date?: string; facility?: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { inmateId } = await params;
  const decoded = decodeURIComponent(inmateId);
  return {
    title: `${decoded} · Diagnostic Report — SAMADHAAN HHXR`,
  };
}

export default async function ViewerReportPage({ params, searchParams }: PageProps) {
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

  const qs = new URLSearchParams();
  if (sp.date) qs.set("date", sp.date);
  if (sp.facility) qs.set("facility", sp.facility);
  const qsStr = qs.toString();

  const pdfInlineUrl = status.pdf.fileId
    ? `/api/media/inmate/${encodeURIComponent(decodedState)}/${encodeURIComponent(decodedId)}/pdf?fileId=${encodeURIComponent(status.pdf.fileId)}${qsStr ? `&${qsStr}` : ""}`
    : null;
  const pdfDownloadUrl = status.pdf.fileId
    ? `/api/media/inmate/${encodeURIComponent(decodedState)}/${encodeURIComponent(decodedId)}/pdf?fileId=${encodeURIComponent(status.pdf.fileId)}&download=1${qsStr ? `&${qsStr}` : ""}`
    : null;
  const scanUrl = `/viewer/scan/${encodeURIComponent(decodedState)}/${encodeURIComponent(decodedId)}${
    qsStr ? `?${qsStr}` : ""
  }`;

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F6F1]">
      <header className="bg-[#FFF8E6] border-b-2 border-[#0F172A] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="bg-[#0F172A] text-white px-2 py-0.5 text-[10.5px] font-mono font-extrabold">
            {decodedState}
          </span>
          <span className="font-mono text-sm font-extrabold text-[#0F172A]">
            {decodedId}
          </span>
          {sp.facility && (
            <span className="text-xs font-semibold text-[#475569] truncate">
              {sp.facility}
            </span>
          )}
          {status.pdf.fileName && (
            <span className="text-[11px] font-mono text-[#047857] truncate max-w-[260px]">
              {status.pdf.fileName}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <a
            href={scanUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 border-[1.5px] border-[#0F172A] bg-[#F0FDF4] px-2.5 py-1 font-bold text-[#15803D] shadow-[2px_2px_0_#0F172A] hover:bg-[#DCFCE7]"
          >
            <FileImage className="w-3.5 h-3.5" />
            View Screening Scan (.dcm)
            <ExternalLink className="w-3 h-3" />
          </a>
          {pdfInlineUrl && (
            <a
              href={pdfInlineUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 border-[1.5px] border-[#0F172A] bg-white px-2.5 py-1 font-bold text-[#0F172A] shadow-[2px_2px_0_#0F172A] hover:bg-[#FEF3C7]"
            >
              Open Raw PDF
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {pdfDownloadUrl && (
            <a
              href={pdfDownloadUrl}
              className="inline-flex items-center gap-1.5 border-[1.5px] border-[#0F172A] bg-[#FFE4E6] px-2.5 py-1 font-bold text-[#9F1239] shadow-[2px_2px_0_#0F172A] hover:bg-[#FECDD3]"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </a>
          )}
        </div>
      </header>

      <main className="flex-1 flex flex-col">
        {pdfInlineUrl ? (
          <iframe
            src={pdfInlineUrl}
            title={`${decodedId} Diagnostic Report`}
            className="w-full flex-1 min-h-[calc(100vh-56px)] border-0 bg-white"
          />
        ) : (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-lg w-full border-2 border-[#0F172A] bg-[#FFF8E6] shadow-[4px_4px_0_#0F172A] p-6">
              <h1 className="text-sm font-extrabold uppercase tracking-[0.06em] text-[#0F172A]">
                Diagnostic Report Not Found in Archive
              </h1>
              <p className="mt-2 text-xs font-medium text-[#334155]">
                No matching <code className="font-mono font-bold">.pdf</code> report was located for{" "}
                <strong className="font-mono">{decodedId}</strong> ({decodedState})
                {sp.date ? ` on ${sp.date}` : ""}.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <a
                  href={`/viewer/report/${encodeURIComponent(decodedState)}/${encodeURIComponent(decodedId)}${qsStr ? `?${qsStr}` : ""}`}
                  className="inline-flex items-center gap-1.5 border-[1.5px] border-[#0F172A] bg-white px-3 py-1.5 text-xs font-bold shadow-[2px_2px_0_#0F172A] hover:bg-[#FEF3C7]"
                >
                  Retry Drive Search
                </a>
                <a
                  href={scanUrl}
                  className="inline-flex items-center gap-1.5 border-[1.5px] border-[#0F172A] bg-[#F0FDF4] px-3 py-1.5 text-xs font-bold text-[#15803D] shadow-[2px_2px_0_#0F172A]"
                >
                  View Screening Scan (.dcm)
                </a>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
