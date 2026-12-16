import httpClient from "./httpClient";
import type {
  PlanillaBoletaPdfBase64ResponseDto,
  PlanillaXmlCargaMasivaResponseDto,
} from "../models/planillaBoleta";

const BASE_URL = "/recursoshumanos/planillas";
const PDF_BASE_URL = "/planilla-boleta";

function buildFilesFormData(files: File[]): FormData {
  const formData = new FormData();

  files.forEach((file) => {
    formData.append("archivos", file);
  });

  return formData;
}

export async function validarXmlPlanilla(
  files: File[]
): Promise<PlanillaXmlCargaMasivaResponseDto> {
  return await httpClient.post<PlanillaXmlCargaMasivaResponseDto>(
    `${BASE_URL}/validar-xml`,
    buildFilesFormData(files),
    { timeout: 180000 }
  );
}

export async function importarXmlPlanilla(
  files: File[]
): Promise<PlanillaXmlCargaMasivaResponseDto> {
  return await httpClient.post<PlanillaXmlCargaMasivaResponseDto>(
    `${BASE_URL}/importar-xml`,
    buildFilesFormData(files),
    { timeout: 600000 }
  );
}

export async function descargarPdfBoleta(idBoleta: number): Promise<Blob> {
  return await httpClient.get<Blob>(`${PDF_BASE_URL}/pdf/${idBoleta}`, {
    responseType: "blob",
  });
}

export async function obtenerPdfBase64(idBoleta: number): Promise<PlanillaBoletaPdfBase64ResponseDto> {
  return await httpClient.get<PlanillaBoletaPdfBase64ResponseDto>(`${PDF_BASE_URL}/pdf-base64/${idBoleta}`);
}

export async function descargarZipPeriodo(periodo: string): Promise<Blob> {
  return await httpClient.get<Blob>(`${PDF_BASE_URL}/pdf-masivo/${encodeURIComponent(periodo)}`, {
    responseType: "blob",
    timeout: 120000,
  });
}

export type PlanillaBoletaPersonalDto = {
  idEmpleado: number;
  nombreEmpleado: string;
  nroDocumento: string;
  empresa: string;
  idBoleta?: number | null;
  netoPagar?: number | null;
};

export async function listarPeriodosBoletas(): Promise<string[]> {
  return await httpClient.get<string[]>(`${BASE_URL}/boletas/periodos`);
}

export async function listarPersonalBoletas(periodo: string): Promise<PlanillaBoletaPersonalDto[]> {
  return await httpClient.get<PlanillaBoletaPersonalDto[]>(`${BASE_URL}/boletas/personal`, {
    params: { periodo },
    timeout: 120000,
  });
}

export async function descargarPdfBoletaPersonal(idBoleta: number): Promise<Blob> {
  return await httpClient.get<Blob>(`${BASE_URL}/boletas/${idBoleta}/pdf`, {
    responseType: "blob",
    timeout: 120000,
  });
}

export async function descargarZipBoletasPeriodo(periodo: string): Promise<Blob> {
  return await httpClient.get<Blob>(`${BASE_URL}/boletas/zip/${encodeURIComponent(periodo)}`, {
    responseType: "blob",
    timeout: 300000,
  });
}
