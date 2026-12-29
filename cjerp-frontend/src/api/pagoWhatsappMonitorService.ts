import httpClient from "./httpClient";

export type PagoWhatsappLogRow = {
  id: number;
  correlativo: number;
  idSolicitante?: number | null;
  solicitante?: string | null;
  telefono?: string | null;
  estado: string;
  mensaje?: string | null;
  plantilla?: string | null;
  fechaCreacion: string;
  totalPagar?: number | null;
  moneda?: string | null;
};

export type PagoWhatsappMonitorConfig = {
  resumenActivo: boolean;
  hora: string;
  plantillaAviso: string;
  plantillaResumen: string;
  logDisponible: boolean;
};

export type PagoWhatsappMonitorData = { config: PagoWhatsappMonitorConfig; filas: PagoWhatsappLogRow[] };

export const pagoWhatsappMonitorService = {
  obtenerHistorial(params: { desde?: string; hasta?: string; estado?: string; top?: number }) {
    return httpClient.get<PagoWhatsappMonitorData>("/admin/pago-whatsapp/historial", { params });
  },
};
