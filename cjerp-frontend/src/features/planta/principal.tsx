import EtapasPage, { type EtapaTab } from "../logistica/gestionequipos/equipos/EtapasPage";
import DashboardPlantaTab from "./principal/DashboardPlantaTab";
import EtapaPlantaTab from "./principal/EtapaPlantaTab";
import ReportePlantaTab from "./principal/ReportePlantaTab";
import SolicitudPlantaTab from "./principal/SolicitudPlantaTab";

/**
 * Planta (migración de FrmPlanta, sistema antiguo): solicitud de materiales de planta y su seguimiento
 * Asignar → Requerir → Comprar → Recepcionar → Fabricar → Galvanizar → Despachar, más Reporte y Dashboard.
 * Backend: PlantaController (/api/planta/principal) → PlantaService → SP de CjERP.Backend/Database/Planta (PV: no ejecutados).
 * Requiere ítem SegMenu con esta ruta (script Database/Planta/09) y SharePoint:FolderPaths:planta para los anexos.
 * Reutiliza EtapasPage (pestañas) de Logística de equipos.
 */
const ETAPAS: EtapaTab[] = [
  { key: "solicitud", label: "Solicitud", content: <SolicitudPlantaTab /> },
  { key: "asignar", label: "x Asignar", content: <EtapaPlantaTab key="ASIGNAR" etapa="ASIGNAR" /> },
  { key: "requerir", label: "x Requerir", content: <EtapaPlantaTab key="REQUERIR" etapa="REQUERIR" /> },
  { key: "comprar", label: "x Comprar", content: <EtapaPlantaTab key="COMPRAR" etapa="COMPRAR" /> },
  { key: "recepcionar", label: "x Recepcionar", content: <EtapaPlantaTab key="RECEPCIONAR" etapa="RECEPCIONAR" /> },
  { key: "fabricar", label: "x Fabricar", content: <EtapaPlantaTab key="FABRICAR" etapa="FABRICAR" /> },
  { key: "galvanizar", label: "x Galvanizar", content: <EtapaPlantaTab key="GALVANIZAR" etapa="GALVANIZAR" /> },
  { key: "despachar", label: "x Despachar", content: <EtapaPlantaTab key="DESPACHAR" etapa="DESPACHAR" /> },
  { key: "dashboard", label: "Dashboard", content: <DashboardPlantaTab /> },
  { key: "reporte", label: "Reporte", content: <ReportePlantaTab /> },
];

export default function PlantaPrincipalPage() {
  return <EtapasPage title="Planta" etapas={ETAPAS} />;
}
