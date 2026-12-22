import { getEnvConfig } from "./env";

export interface ImagingLinks {
  patientId: string;
  dicomUrl: string;
  pdfUrl: string;
  archiveFolderUrl: string;
}

export function buildSamadhaanImagingLinks(patientId: string): ImagingLinks {
  const env = getEnvConfig();
  const encodedId = encodeURIComponent(patientId.trim());
  return {
    patientId: patientId.trim(),
    dicomUrl: `${env.samadhaanOsBaseUrl}/api/v1/files/dicom?patient_id=${encodedId}`,
    pdfUrl: `${env.samadhaanOsBaseUrl}/api/v1/files/pdf?patient_id=${encodedId}`,
    archiveFolderUrl: env.samadhaanHhxrFolderUrl,
  };
}
