import React, { useEffect, useMemo, useState } from "react";
import {
  aprobarOrdenCompra,
  buscarOrdenCompraCabecera,
  type OrdenCompraCabeceraDto,
} from "../../../api/ordenCompraService";
import { getAuthUser, hasFullPageActionAccess } from "../../../utils/authStorage";
import { getHttpErrorMessage } from "../../../utils/httpError";
import {
  seguridadPermisosAccionesService,
  type PermisoAccionDto,
} from "../../seguridad/services/seguridadPermisosAccionesService";

// Misma regla que oc_v2: 2da y 3ra validación requieren permiso de pestaña; la 1ra es libre.
const CLAVES_NIVEL: Record<2 | 3, string> = { 2: "tab.validacion_2", 3: "tab.validacion_3" };
const RUTAS_OC = ["/finanzas/facturacionfinanciera/oc_v1", "/finanzas/facturacionfinanciera/oc_v2"];

type Props = {
  idOc: number;
  onClose: () => void;
  /** Se llama tras aprobar con éxito (para refrescar la grilla). */
  onApproved: (mensaje: string) => void;
};

// Mismo criterio que getNivelPendiente de oc_v2: el nivel que falta según los aprobadores guardados.
function nivelPendiente(oc: OrdenCompraCabeceraDto): 0 | 1 | 2 | 3 | 4 {
  const estado = (oc.estado ?? "").toLowerCase();
  if (oc.idEstado === 6 || estado.includes("rechaz")) return 0;
  if (!oc.idAprobador1 || oc.idAprobador1 <= 0) return 1;
  if (!oc.idAprobador2 || oc.idAprobador2 <= 0) return 2;
  if (!oc.idAprobador3 || oc.idAprobador3 <= 0) return 3;
  return 4;
}

function formatoMonto(valor: number, moneda: string) {
  const texto = Number.isFinite(valor)
    ? valor.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "0.00";
  return `${moneda || ""} ${texto}`.trim();
}

const ORDINAL = { 1: "1ra", 2: "2da", 3: "3ra" } as const;

export default function AprobarOcPopup({ idOc, onClose, onApproved }: Props) {
  const authUser = getAuthUser();
  const userId = Number(authUser?.idEmpleado ?? authUser?.codEmp ?? 0);
  const [oc, setOc] = useState<OrdenCompraCabeceraDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [aprobando, setAprobando] = useState(false);
  const [error, setError] = useState("");
  const [mensajes, setMensajes] = useState<string[]>([]);
  const [permisos, setPermisos] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError("");
        const cabeceras = await buscarOrdenCompraCabecera({ idOc: String(idOc) });
        if (cancelled) return;
        const encontrada = (cabeceras ?? []).find((item) => item.idOc === idOc) ?? null;
        setOc(encontrada);
        if (!encontrada) setError(`No se encontró la orden de compra ${idOc}.`);
      } catch (err) {
        if (!cancelled) setError(getHttpErrorMessage(err, "No se pudo consultar la orden de compra."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [idOc]);

  useEffect(() => {
    if (hasFullPageActionAccess(authUser)) {
      setPermisos({ [CLAVES_NIVEL[2]]: true, [CLAVES_NIVEL[3]]: true });
      return;
    }
    const empleados = [...new Set([authUser?.codEmp, authUser?.idEmpleado]
      .map((v) => Math.trunc(Number(v ?? 0)))
      .filter((v) => Number.isFinite(v) && v > 0))];
    if (empleados.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const sets = await Promise.all(
          empleados.flatMap((idEmpleado) =>
            RUTAS_OC.map((rutaPagina) =>
              seguridadPermisosAccionesService.listar({ rutaPagina, idEmpleado, tipoElemento: "tab" }),
            ),
          ),
        );
        if (cancelled) return;
        setPermisos(
          sets.flat().reduce<Record<string, boolean>>((acc, p: PermisoAccionDto) => {
            const key = p.claveAccion?.trim().toLowerCase();
            if (key) acc[key] = Boolean(acc[key] || (p.esActivo && p.puedeVer && p.puedeEjecutar));
            return acc;
          }, {}),
        );
      } catch {
        if (!cancelled) setPermisos({});
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nivel = oc ? nivelPendiente(oc) : null;
  const tienePermisoNivel = (n: 1 | 2 | 3) => n === 1 || Boolean(permisos[CLAVES_NIVEL[n as 2 | 3]]);
  const pendiente = nivel !== null && nivel >= 1 && nivel <= 3 ? (nivel as 1 | 2 | 3) : null;

  // Solo se habilita la validación que toca (la pendiente) y solo si hay permiso; la siguiente se activa
  // cuando esta quede aprobada y se refresque la OC.
  const puedeNivel = (n: 1 | 2 | 3) => pendiente === n && tienePermisoNivel(n);

  const aviso = useMemo(() => {
    if (!oc || nivel === null) return "";
    if (nivel === 0) return "La orden de compra está rechazada y no se puede aprobar.";
    if (nivel === 4) return "La orden de compra ya tiene sus tres validaciones aprobadas.";
    if (pendiente !== null && !tienePermisoNivel(pendiente)) return `No tiene permiso para la ${ORDINAL[pendiente]} validación.`;
    return "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oc, nivel, pendiente, permisos]);

  const cerrar = () => {
    if (aprobando) return;
    if (mensajes.length > 0) onApproved(mensajes.join(" "));
    else onClose();
  };

  const aprobarNivel = async (n: 1 | 2 | 3) => {
    if (!oc || !puedeNivel(n)) return;
    try {
      setAprobando(true);
      setError("");
      const respuesta = await aprobarOrdenCompra({
        idsOc: [oc.idOc],
        nivel: n,
        idAprobador: userId > 0 ? userId : undefined,
        observacion: `Aprobacion desde pagos v2 - nivel ${n}`,
      });
      // Usuarios con permiso_oc: el backend aprueba los tres niveles de una vez.
      const directa =
        n !== 3 &&
        (respuesta.aprobaciones ?? []).length > 0 &&
        (respuesta.aprobaciones ?? []).every((item) => item.nivel === 3);
      setMensajes((prev) => [
        ...prev,
        `OC ${oc.idOc}: ${ORDINAL[directa ? 3 : n]} validación aprobada${directa ? " (aprobación directa)" : ""}.`,
      ]);
      // Refresca la OC: así se activa la siguiente validación.
      const cab = await buscarOrdenCompraCabecera({ idOc: String(oc.idOc) });
      setOc((cab ?? []).find((item) => item.idOc === oc.idOc) ?? oc);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo aprobar la orden de compra."));
    } finally {
      setAprobando(false);
    }
  };

  const fila = (etiqueta: string, valor: React.ReactNode) => (
    <div style={{ display: "flex", gap: 8, fontSize: 13 }}>
      <span style={{ width: 120, color: "#64748B", fontWeight: 600 }}>{etiqueta}</span>
      <span style={{ color: "#0F172A", flex: 1 }}>{valor || "-"}</span>
    </div>
  );

  return (
    <div
      role="presentation"
      onClick={cerrar}
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center" }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Aprobar orden de compra"
        onClick={(event) => event.stopPropagation()}
        style={{ background: "#fff", borderRadius: 12, padding: 20, width: 460, maxWidth: "92vw", display: "flex", flexDirection: "column", gap: 12, boxShadow: "0 20px 40px rgba(0,0,0,0.25)" }}
      >
        <div>
          <div style={{ fontSize: 11, fontWeight: 800, color: "#047857", textTransform: "uppercase" }}>Aprobar orden de compra</div>
          <h3 style={{ margin: "4px 0 0", fontSize: 18 }}>OC {idOc}</h3>
          {nivel && nivel >= 1 && nivel <= 3 ? (
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "#475569" }}>
              Pendiente de la {ORDINAL[nivel as 1 | 2 | 3]} validación.
            </p>
          ) : null}
        </div>

        {loading ? <div style={{ fontSize: 13 }}>Cargando orden de compra...</div> : null}

        {oc ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {fila("Cliente", oc.nombreCliente)}
            {fila("Proyecto", oc.nombreProyecto)}
            {fila("Solicitante", oc.solicitante)}
            {fila("Responsable", oc.responsable)}
            {fila("Validador", nivel === 2 ? oc.validador2 : nivel === 3 ? oc.validador3 : (oc.validador ?? oc.validadorCabecera))}
            {fila("Comprobante", oc.comprobante)}
            {fila("Estado", oc.estado)}
            {fila("Total", formatoMonto(oc.total, oc.moneda))}
          </div>
        ) : null}

        {mensajes.length > 0 ? <div style={{ fontSize: 12, color: "#065F46", background: "#D1FAE5", borderRadius: 6, padding: "6px 8px" }}>{mensajes.join(" ")}</div> : null}
        {aviso ? <div style={{ fontSize: 12, color: "#92400E", background: "#FEF3C7", borderRadius: 6, padding: "6px 8px" }}>{aviso}</div> : null}
        {error ? <div style={{ fontSize: 12, color: "#B91C1C", background: "#FEE2E2", borderRadius: 6, padding: "6px 8px" }}>{error}</div> : null}

        {oc && pendiente !== null ? (
          <div style={{ fontSize: 11, color: "#64748B" }}>
            Las validaciones se aprueban en orden: al aprobar una se activa la siguiente.
          </div>
        ) : null}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          {([1, 2, 3] as const).map((n) => {
            const habilitado = !aprobando && !loading && Boolean(oc) && puedeNivel(n);
            const yaAprobado = pendiente === null ? nivel === 4 : n < pendiente;
            return (
              <button
                key={n}
                type="button"
                onClick={() => void aprobarNivel(n)}
                disabled={!habilitado}
                title={yaAprobado ? "Validación ya aprobada" : !habilitado && pendiente !== null && !tienePermisoNivel(n) ? "Sin permiso para esta validación" : undefined}
                style={{ background: yaAprobado ? "#94A3B8" : "#047857", color: "#fff", border: 0, borderRadius: 6, padding: "8px 12px", fontWeight: 700, cursor: habilitado ? "pointer" : "not-allowed", opacity: habilitado ? 1 : 0.5 }}
              >
                {yaAprobado ? `✓ ${ORDINAL[n]} validación` : `Aprobar ${ORDINAL[n]} validación`}
              </button>
            );
          })}
          <button
            type="button"
            onClick={cerrar}
            disabled={aprobando}
            style={{ background: "#fff", color: "#1D4ED8", border: "1px solid #93C5FD", borderRadius: 6, padding: "8px 14px", fontWeight: 700, cursor: "pointer" }}
          >
            {mensajes.length > 0 ? "Cerrar" : "Cancelar"}
          </button>
        </div>
      </div>
    </div>
  );
}
