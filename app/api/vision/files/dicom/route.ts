import { pmGuardResponse, requirePmSession } from "@/lib/requirePmSession";
import { NextRequest } from 'next/server'
import { streamClinicalFile } from '@/lib/vision/serverFileResolver'

export async function GET(request: NextRequest) {
  const __pmGuard = await requirePmSession();
  if (!__pmGuard.ok) return pmGuardResponse(__pmGuard);

  return streamClinicalFile(request, 'dicom')
}

export async function HEAD(request: NextRequest) {
  const __pmGuard = await requirePmSession();
  if (!__pmGuard.ok) return pmGuardResponse(__pmGuard);

  return streamClinicalFile(request, 'dicom')
}
