import EtapasPage, { type EtapaTab } from "./equipos/EtapasPage";
import DespacharTab from "./equipos/despacho/DespacharTab";
import EnviarTab from "./equipos/despacho/EnviarTab";
import ExcedenteTab from "./equipos/despacho/ExcedenteTab";
import HistorialTab from "./equipos/solicitud/HistorialTab";
import RecojerTab from "./equipos/despacho/RecojerTab";

/**
 * Logística de equipos: despacho. Las mismas etapas de la app móvil de logística: x Despachar, x Enviar, Excedente y x Recojer.
 * API: /api/logistica/equipos/despacho (LogisticaEquiposDespachoController), misma regla de negocio que la app móvil.
 */
const ETAPAS: EtapaTab[] = [
  { key: "despachar", label: "x Despachar", content: <DespacharTab /> },
  { key: "enviar", label: "x Enviar", content: <EnviarTab /> },
  { key: "excedente", label: "Excedente", content: <ExcedenteTab /> },
  { key: "recojer", label: "x Recojer", content: <RecojerTab /> },
  { key: "consulta", label: "Consulta", content: <HistorialTab soloConsulta stateKey="logistica-despacho-consulta-v2" /> },
];

export default function DespachoEquipoPage() {
  return <EtapasPage title="Logística de equipos: despacho" etapas={ETAPAS} />;
}
