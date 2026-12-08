import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import AppPage from "../../../components/base/AppPage";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import {
  ACCESO_BANCO_BLOQUEADO_EVENT,
  bancoPagosService,
  type BancoCorreoLectura,
  type BancoCorreoPagosConfig,
  type BancoCorreoPagosLog,
  type BancoPago,
} from "../../../api/bancoPagosService";
import { getHttpErrorMessage } from "../../../utils/httpError";

/**
 * Pagos bancarios (Scotiabank, BCP) leídos del correo de Gmail por un job diario o a demanda.
 * Solo registro y consulta de gastos: no concilia ni envía resultados por correo.
 * Montos siempre en la moneda real del recibo: nunca se suman monedas distintas (los totales van por moneda).
 */

type TabKey = "pagos" | "no-reconocidos" | "corridas";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "pagos", label: "Pagos" },
  { key: "no-reconocidos", label: "No reconocidos" },
  { key: "corridas", label: "Lectura de correo" },
];

const BANCOS = ["SCOTIABANK", "BCP", "BBVA", "INTERBANK"];

const MEDIOS: Array<{ value: string; label: string }> = [
  { value: "", label: "Todos" },
  { value: "TRANSFERENCIA", label: "Transferencia" },
  { value: "PAGO_SERVICIO", label: "Pago de servicio" },
  { value: "TARJETA_CREDITO", label: "Tarjeta de crédito" },
  { value: "TARJETA_DEBITO", label: "Tarjeta de débito" },
  { value: "TARJETA", label: "Tarjeta (sin clasificar)" },
];

const AMBITOS: Array<{ value: string; label: string }> = [
  { value: "", label: "Todos" },
  { value: "EMPRESA", label: "Empresa" },
  { value: "PERSONAL", label: "Personal" },
];

const etiquetaMedio = (valor?: string | null) => MEDIOS.find((m) => m.value === valor)?.label ?? valor ?? "";
const etiquetaAmbito = (valor?: string | null) => AMBITOS.find((a) => a.value === valor)?.label ?? valor ?? "";

const MONEDAS: Array<{ value: string; label: string }> = [
  { value: "", label: "Todas" },
  { value: "1", label: "Soles" },
  { value: "2", label: "Dólares" },
  { value: "3", label: "Euros" },
];

function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return isoDate(date);
}

export default function PagosBancoPage() {
  const [tab, setTab] = useState<TabKey>("pagos");
  const [desbloqueado, setDesbloqueado] = useState(false);

  useEffect(() => {
    // Si el servidor deja de aceptar el token (venció o se reinició) se vuelve a pedir la clave.
    const bloquear = () => setDesbloqueado(false);
    window.addEventListener(ACCESO_BANCO_BLOQUEADO_EVENT, bloquear);
    return () => {
      window.removeEventListener(ACCESO_BANCO_BLOQUEADO_EVENT, bloquear);
      // Al salir de la pantalla se descarta el acceso: la próxima vez se pide la clave de nuevo.
      bancoPagosService.cerrarAcceso();
    };
  }, []);

  if (!desbloqueado) {
    return (
      <AppPage title="Pagos bancarios (correo)">
        <ClaveGate onDesbloqueado={() => setDesbloqueado(true)} />
      </AppPage>
    );
  }

  return (
    <AppPage title="Pagos bancarios (correo)">
      <div style={styles.tabs} role="tablist">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            style={{ ...styles.tab, ...(tab === item.key ? styles.tabActive : null) }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === "pagos" ? <PagosTab /> : null}
      {tab === "no-reconocidos" ? <NoReconocidosTab /> : null}
      {tab === "corridas" ? <CorridasTab /> : null}
    </AppPage>
  );
}

// ---------------------------------------------------------------- Clave de acceso

/** Pide la clave (Constante clave_banco). Se valida en el servidor; aquí nunca se conoce ni se guarda. */
function ClaveGate({ onDesbloqueado }: { onDesbloqueado: () => void }) {
  const [clave, setClave] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const ingresar = async (event: FormEvent) => {
    event.preventDefault();
    if (!clave) {
      setMessage("Ingrese la clave.");
      return;
    }

    setBusy(true);
    setMessage("");
    try {
      await bancoPagosService.validarClave(clave);
      setClave("");
      onDesbloqueado();
    } catch (error) {
      setClave("");
      setMessage(getHttpErrorMessage(error, "No se pudo validar la clave."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void ingresar(event)} style={styles.gate} autoComplete="off">
      <h2 style={styles.heading}>Acceso restringido</h2>
      <p style={styles.hint}>Ingrese la clave para ver los pagos bancarios.</p>
      <label style={styles.label}>
        Clave
        <input
          type="password"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          autoFocus
          autoComplete="new-password"
          style={styles.input}
        />
      </label>
      {message && <p role="alert" style={styles.error}>{message}</p>}
      <button type="submit" disabled={busy} style={{ ...styles.button, marginTop: 12 }}>
        {busy ? "Validando..." : "Ingresar"}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------- Pagos

function PagosTab() {
  const [banco, setBanco] = useState("");
  const [desde, setDesde] = useState(daysAgo(30));
  const [hasta, setHasta] = useState(isoDate(new Date()));
  const [moneda, setMoneda] = useState("");
  const [medio, setMedio] = useState("");
  const [ambito, setAmbito] = useState("");
  const [rows, setRows] = useState<BancoPago[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const buscar = useCallback(async () => {
    setLoading(true);
    setMessage("");
    try {
      const data = await bancoPagosService.listarPagos({
        banco: banco || undefined,
        desde: desde || undefined,
        hasta: hasta || undefined,
        tipoMoneda: moneda ? Number(moneda) : undefined,
        medioPago: medio || undefined,
        ambito: ambito || undefined,
      });
      setRows(data);
      if (data.length === 0) setMessage("No hay pagos para los filtros seleccionados.");
    } catch (error) {
      setMessage(getHttpErrorMessage(error, "No se pudieron cargar los pagos."));
    } finally {
      setLoading(false);
    }
  }, [banco, desde, hasta, moneda, medio, ambito]);

  useEffect(() => {
    // Carga inicial (últimos 30 días); después se consulta con el botón Buscar.
    let cancelled = false;
    bancoPagosService
      .listarPagos({ desde: daysAgo(30), hasta: isoDate(new Date()) })
      .then((data) => {
        if (cancelled) return;
        setRows(data);
        if (data.length === 0) setMessage("No hay pagos para los filtros seleccionados.");
      })
      .catch((error) => {
        if (!cancelled) setMessage(getHttpErrorMessage(error, "No se pudieron cargar los pagos."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const columns = useMemo<GridColumn<BancoPago>[]>(
    () => [
      { dataField: "fechaPago", caption: "Fecha del pago", dataType: "datetime", width: 150, sortOrder: "desc" },
      { dataField: "banco", caption: "Banco", width: 110 },
      { dataField: "ambito", caption: "Ámbito", width: 100, calculateCellValue: (row) => etiquetaAmbito(row.ambito) },
      { dataField: "medioPago", caption: "Medio de pago", width: 150, calculateCellValue: (row) => etiquetaMedio(row.medioPago) },
      { dataField: "moneda", caption: "Moneda", width: 90, groupIndex: 0 },
      { dataField: "monto", caption: "Monto", dataType: "number", format: { type: "fixedPoint", precision: 2 }, alignment: "right", width: 110 },
      { dataField: "comision", caption: "Comisión", dataType: "number", format: { type: "fixedPoint", precision: 2 }, alignment: "right", width: 90 },
      { dataField: "itf", caption: "ITF", dataType: "number", format: { type: "fixedPoint", precision: 2 }, alignment: "right", width: 80, visible: false },
      { dataField: "totalCargado", caption: "Total cargado", dataType: "number", format: { type: "fixedPoint", precision: 2 }, alignment: "right", width: 120 },
      { dataField: "beneficiarioNombre", caption: "Enviado a / comercio", minWidth: 180 },
      { dataField: "concepto", caption: "Concepto / mensaje", minWidth: 160 },
      { dataField: "tipoOperacion", caption: "Operación", minWidth: 160 },
      { dataField: "canal", caption: "Canal", width: 130 },
      { dataField: "nroOperacion", caption: "Nº operación", width: 120 },
      { dataField: "cuentaOrigenTipo", caption: "Cuenta origen", width: 130 },
      { dataField: "cuentaOrigenNumero", caption: "Nº cuenta origen", width: 130, visible: false },
      { dataField: "destinoNombre", caption: "Destino (titular)", minWidth: 170, visible: false },
      { dataField: "destinoCuenta", caption: "Destino (cuenta)", minWidth: 150, visible: false },
      { dataField: "beneficiarioTelefono", caption: "Teléfono", width: 110, visible: false },
      { dataField: "fechaOperacion", caption: "Fecha operación (recibo)", dataType: "datetime", width: 160, visible: false },
      { dataField: "fechaCorreo", caption: "Fecha del correo", dataType: "datetime", width: 150, visible: false },
    ],
    [],
  );

  return (
    <>
      <section style={styles.filters}>
        <label style={styles.label}>
          Banco
          <select value={banco} onChange={(e) => setBanco(e.target.value)} style={styles.input}>
            <option value="">Todos</option>
            {BANCOS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </label>
        <label style={styles.label}>
          Desde
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} style={styles.input} />
        </label>
        <label style={styles.label}>
          Hasta
          <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} style={styles.input} />
        </label>
        <label style={styles.label}>
          Moneda
          <select value={moneda} onChange={(e) => setMoneda(e.target.value)} style={styles.input}>
            {MONEDAS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </label>
        <label style={styles.label}>
          Ámbito
          <select value={ambito} onChange={(e) => setAmbito(e.target.value)} style={styles.input}>
            {AMBITOS.map((a) => (
              <option key={a.value} value={a.value}>{a.label}</option>
            ))}
          </select>
        </label>
        <label style={styles.label}>
          Medio de pago
          <select value={medio} onChange={(e) => setMedio(e.target.value)} style={styles.input}>
            {MEDIOS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void buscar()} disabled={loading} style={styles.button}>
          {loading ? "Buscando..." : "Buscar"}
        </button>
      </section>
      {message && <p role="status" style={styles.message}>{message}</p>}
      <DataGridPro<BancoPago>
        dataSource={rows}
        columns={columns}
        keyExpr="id"
        height="65vh"
        loading={loading}
        noDataText="No hay pagos para los filtros seleccionados."
        stateStoringKey="pagosbanco"
        showSearchPanel
        showGroupPanel
        exportFileName="pagos_bancarios"
        autoExpandAll
        paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
        summary={{
          totalItems: [{ column: "id", type: "count", label: "Pagos" }],
          // Los montos se suman solo dentro de cada moneda (grupo): nunca se mezclan soles con dólares.
          groupItems: [{ column: "monto", type: "sum", label: "Total", format: { type: "fixedPoint", precision: 2 } }],
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------- No reconocidos

function NoReconocidosTab() {
  const [estado, setEstado] = useState("NO_RECONOCIDO");
  const [data, setData] = useState<{ estado: string; rows: BancoCorreoLectura[] } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    bancoPagosService
      .listarLecturas(estado || undefined, 500)
      .then((rows) => {
        if (!cancelled) setData({ estado, rows });
      })
      .catch((error) => {
        if (!cancelled) {
          setMessage(getHttpErrorMessage(error, "No se pudieron cargar los correos."));
          setData({ estado, rows: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [estado, reloadKey]);

  const rows = data?.rows ?? [];
  const loading = data?.estado !== estado;

  const reprocesar = async () => {
    setBusy(true);
    try {
      const result = await bancoPagosService.reprocesar();
      setMessage(result.mensaje || "Reproceso terminado.");
      setReloadKey((k) => k + 1);
    } catch (error) {
      setMessage(getHttpErrorMessage(error, "No se pudo reprocesar."));
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo<GridColumn<BancoCorreoLectura>[]>(
    () => [
      { dataField: "fechaCorreo", caption: "Fecha del correo", dataType: "datetime", width: 150, sortOrder: "desc" },
      { dataField: "banco", caption: "Banco", width: 110 },
      { dataField: "estado", caption: "Estado", width: 140 },
      { dataField: "asunto", caption: "Asunto", minWidth: 260 },
      { dataField: "detalle", caption: "Detalle", minWidth: 260 },
      { dataField: "fechaLectura", caption: "Leído", dataType: "datetime", width: 150, visible: false },
    ],
    [],
  );

  return (
    <>
      <section style={styles.filters}>
        <label style={styles.label}>
          Estado
          <select value={estado} onChange={(e) => setEstado(e.target.value)} style={styles.input}>
            <option value="NO_RECONOCIDO">No reconocidos</option>
            <option value="DUPLICADO">Duplicados</option>
            <option value="PROCESADO">Procesados</option>
            <option value="">Todos</option>
          </select>
        </label>
        <button type="button" onClick={() => setReloadKey((k) => k + 1)} disabled={loading} style={styles.button}>Actualizar</button>
        <button type="button" onClick={() => void reprocesar()} disabled={busy} style={styles.buttonSecondary}>
          Reprocesar no reconocidos
        </button>
      </section>
      <p style={styles.hint}>
        Son correos del banco que no se pudieron interpretar (faltan campos como el monto). Se conserva su contenido: tras
        corregir el lector del banco, «Reprocesar» los convierte en pagos sin volver a leer Gmail.
      </p>
      {message && <p role="status" style={styles.message}>{message}</p>}
      <DataGridPro<BancoCorreoLectura>
        dataSource={rows}
        columns={columns}
        keyExpr="id"
        height="60vh"
        loading={loading}
        noDataText="No hay correos con ese estado."
        stateStoringKey="pagosbanco-lecturas"
        showSearchPanel
        allowExport={false}
        paging={{ pageSize: 50, pageSizes: [50, 100, 250] }}
      />
    </>
  );
}

// ---------------------------------------------------------------- Lectura de correo (job)

function CorridasTab() {
  const [config, setConfig] = useState<BancoCorreoPagosConfig | null>(null);
  const [history, setHistory] = useState<BancoCorreoPagosLog[]>([]);
  const [activo, setActivo] = useState(false);
  const [time, setTime] = useState("06:00");
  const [diasIniciales, setDiasIniciales] = useState("30");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  /** Id máximo del historial al lanzar la carga: se espera una corrida manual con id mayor que termine. */
  const [esperando, setEsperando] = useState<number | null>(null);

  const applyData = useCallback((configResponse: BancoCorreoPagosConfig, historyResponse: BancoCorreoPagosLog[]) => {
    setConfig(configResponse);
    setHistory(historyResponse);
    setActivo(configResponse.activo);
    setTime(configResponse.horaEjecucion || "06:00");
    setDiasIniciales(String(configResponse.diasIniciales ?? 30));
  }, []);

  const reload = useCallback(async () => {
    const [configResponse, historyResponse] = await Promise.all([
      bancoPagosService.obtenerConfiguracion(),
      bancoPagosService.obtenerHistorial(),
    ]);
    applyData(configResponse, historyResponse);
  }, [applyData]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([bancoPagosService.obtenerConfiguracion(), bancoPagosService.obtenerHistorial()])
      .then(([configResponse, historyResponse]) => {
        if (!cancelled) applyData(configResponse, historyResponse);
      })
      .catch((error) => {
        if (!cancelled)
          setMessage(getHttpErrorMessage(error, "No se pudo cargar la configuración. ¿Se ejecutó el script Finanzas/20 en la base de datos?"));
      });
    return () => {
      cancelled = true;
    };
  }, [applyData]);

  // Tras "Ejecutar ahora": consulta el historial cada 5 s hasta que la corrida termine (máx. 15 min) y avisa en pantalla.
  useEffect(() => {
    if (esperando === null) return;
    let cancelled = false;
    let intentos = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const consultar = async () => {
      intentos += 1;
      try {
        const [configResponse, historyResponse] = await Promise.all([
          bancoPagosService.obtenerConfiguracion(),
          bancoPagosService.obtenerHistorial(),
        ]);
        if (cancelled) return;
        setConfig(configResponse);
        setHistory(historyResponse);

        const terminada = historyResponse.find((h) => h.id > esperando && h.tipoEjecucion === "MANUAL" && h.estado !== "INICIADO");
        if (terminada) {
          setMessage(
            terminada.estado === "COMPLETADO"
              ? `Terminó la lectura. ${terminada.mensaje ?? ""}`
              : `La lectura terminó con error. ${terminada.detalleError ?? terminada.mensaje ?? ""}`,
          );
          setEsperando(null);
          return;
        }
      } catch {
        // Si una consulta falla se sigue intentando en el siguiente ciclo.
      }

      if (cancelled) return;
      if (intentos >= 180) {
        setMessage("La lectura sigue en curso. Revise el historial más tarde.");
        setEsperando(null);
        return;
      }
      timer = setTimeout(() => void consultar(), 5000);
    };

    timer = setTimeout(() => void consultar(), 3000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [esperando]);

  const guardar = async () => {
    const dias = Number(diasIniciales);
    if (!Number.isInteger(dias) || dias < 1 || dias > 365) {
      setMessage("Los días iniciales deben ser un número entre 1 y 365.");
      return;
    }

    setBusy(true);
    try {
      await bancoPagosService.actualizarConfiguracion({ activo, horaEjecucion: time, diasIniciales: dias });
      setMessage(activo ? "Configuración guardada. La lectura se hará todos los días a la hora indicada." : "Configuración guardada. La lectura diaria está desactivada.");
      await reload();
    } catch (error) {
      setMessage(getHttpErrorMessage(error, "No se pudo guardar la configuración."));
    } finally {
      setBusy(false);
    }
  };

  const ejecutar = async () => {
    if (hasta && !desde) {
      setMessage("Indique también la fecha desde para usar un rango.");
      return;
    }
    if (desde && hasta && hasta < desde) {
      setMessage("La fecha hasta no puede ser anterior a la fecha desde.");
      return;
    }

    const texto = desde && hasta
      ? `Se leerán los correos entregados del ${desde} al ${hasta}. Los ya registrados no se duplican. ¿Continuar?`
      : desde
        ? `Se leerán los correos entregados desde el ${desde} hasta hoy. Los ya registrados no se duplican. ¿Continuar?`
        : "Se leerán los correos nuevos desde la última lectura correcta. ¿Continuar?";
    if (!window.confirm(texto)) return;

    setBusy(true);
    try {
      const result = await bancoPagosService.ejecutar(desde || undefined, hasta || undefined);
      setMessage(
        `Lectura en curso (${result.jobId}). Esta pantalla avisará al terminar.` +
          (result.avisoPorCorreo ? " También recibirá un correo con el resultado." : ""),
      );
      setEsperando(history.reduce((max, h) => Math.max(max, h.id), 0));
    } catch (error) {
      setMessage(getHttpErrorMessage(error, "No se pudo encolar la lectura."));
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo<GridColumn<BancoCorreoPagosLog>[]>(
    () => [
      { dataField: "fechaInicioEjecucion", caption: "Fecha", dataType: "datetime", width: 150, sortOrder: "desc" },
      { dataField: "tipoEjecucion", caption: "Tipo", width: 110 },
      { dataField: "estado", caption: "Estado", width: 110 },
      { dataField: "desdeFecha", caption: "Desde", dataType: "date", width: 100 },
      { dataField: "correosLeidos", caption: "Correos", dataType: "number", alignment: "right", width: 90 },
      { dataField: "pagosNuevos", caption: "Pagos nuevos", dataType: "number", alignment: "right", width: 110 },
      { dataField: "duplicados", caption: "Duplicados", dataType: "number", alignment: "right", width: 100 },
      { dataField: "noReconocidos", caption: "No reconocidos", dataType: "number", alignment: "right", width: 120 },
      { dataField: "duracionSegundos", caption: "Duración (s)", dataType: "number", alignment: "right", width: 100 },
      { dataField: "usuario", caption: "Usuario", width: 110 },
      { dataField: "mensaje", caption: "Resultado", minWidth: 280 },
      { dataField: "detalleError", caption: "Error", minWidth: 220 },
    ],
    [],
  );

  return (
    <>
      <div style={styles.cards}>
        <section style={styles.card}>
          <h2 style={styles.heading}>Estado</h2>
          <p><strong>Lectura diaria:</strong> {config?.activo ? "ACTIVA" : "INACTIVA"}</p>
          <p><strong>Hora:</strong> {config?.horaEjecucion || "06:00"} (Perú)</p>
          <p><strong>Casilla de Gmail:</strong> {config?.credencialesConfiguradas ? "configurada" : "SIN CONFIGURAR en el servidor"}</p>
          <p><strong>Última lectura:</strong> {config?.ultimaEjecucion ? new Date(config.ultimaEjecucion).toLocaleString("es-PE") : "Pendiente"} · {config?.ultimoEstado || "-"}</p>
        </section>

        <section style={styles.card}>
          <h2 style={styles.heading}>Programación diaria</h2>
          <label style={styles.check}>
            <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
            Leer el correo todos los días
          </label>
          <div style={styles.row}>
            <label style={styles.label}>
              Hora
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} style={styles.input} />
            </label>
            <label style={styles.label}>
              Días a leer en la primera corrida
              <input type="number" min={1} max={365} value={diasIniciales} onChange={(e) => setDiasIniciales(e.target.value)} style={styles.input} />
            </label>
          </div>
          <button type="button" disabled={busy} onClick={() => void guardar()} style={styles.button}>Guardar</button>
        </section>

        <section style={styles.card}>
          <h2 style={styles.heading}>Ejecutar ahora</h2>
          <p style={styles.hint}>
            Lee los correos nuevos de Scotiabank y BCP y registra sus pagos. Los correos ya leídos no se duplican.
          </p>
          <div style={styles.row}>
            <label style={styles.label}>
              Desde (opcional)
              <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} style={styles.input} />
            </label>
            <label style={styles.label}>
              Hasta (opcional)
              <input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} style={styles.input} />
            </label>
          </div>
          <p style={styles.hint}>
            Para la carga inicial indique un rango (máximo 1 año por vez). Sin fechas lee solo lo nuevo desde la última lectura.
          </p>
          <button type="button" disabled={busy || esperando !== null} onClick={() => void ejecutar()} style={styles.button}>
            {esperando !== null ? "Leyendo correos..." : "Ejecutar ahora"}
          </button>
          <button type="button" disabled={busy} onClick={() => void reload()} style={{ ...styles.buttonSecondary, marginLeft: 8 }}>Actualizar historial</button>
        </section>
      </div>

      {message && <p role="status" style={styles.message}>{message}</p>}

      <DataGridPro<BancoCorreoPagosLog>
        dataSource={history}
        columns={columns}
        keyExpr="id"
        height="40vh"
        noDataText="Sin lecturas registradas."
        stateStoringKey="pagosbanco-corridas"
        showSearchPanel={false}
        allowExport={false}
        paging={{ pageSize: 25, pageSizes: [25, 50, 100] }}
      />
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  gate: { maxWidth: 360, margin: "48px auto", background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 24 },
  error: { color: "#b42318", background: "#fef3f2", border: "1px solid #fecdca", borderRadius: 6, padding: 8, margin: "8px 0 0", fontSize: 13 },
  tabs: { display: "flex", gap: 4, borderBottom: "1px solid #d8dee8", marginBottom: 16 },
  tab: { background: "transparent", border: 0, borderBottom: "3px solid transparent", padding: "10px 16px", cursor: "pointer", color: "#40566d", fontSize: 14 },
  tabActive: { color: "#1f6f8b", borderBottomColor: "#1f6f8b", fontWeight: 600 },
  filters: { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end", marginBottom: 12 },
  label: { display: "flex", flexDirection: "column", gap: 4, color: "#40566d", fontSize: 13 },
  input: { padding: "6px 8px", border: "1px solid #c3cdd9", borderRadius: 6, minWidth: 130 },
  button: { background: "#1f6f8b", color: "#fff", border: 0, borderRadius: 6, padding: "9px 14px", cursor: "pointer" },
  buttonSecondary: { background: "#fff", color: "#1f6f8b", border: "1px solid #1f6f8b", borderRadius: 6, padding: "8px 14px", cursor: "pointer" },
  message: { padding: 10, background: "#eef7f5", border: "1px solid #b5ded5", borderRadius: 6 },
  hint: { color: "#64748b", fontSize: 13, margin: "0 0 12px" },
  cards: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16, marginBottom: 16 },
  card: { background: "#fff", border: "1px solid #d8dee8", borderRadius: 8, padding: 18 },
  heading: { marginTop: 0, color: "#1f3b57", fontSize: 17 },
  check: { display: "flex", alignItems: "center", gap: 8, marginBottom: 12, color: "#40566d" },
  row: { display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 },
};
