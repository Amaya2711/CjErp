import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { DecodeHintType } from "@zxing/library";

type Props = {
  onLeido: (valor: string) => void;
  onCerrar: () => void;
  /** El usuario prefiere digitar la serie: se cierra el escáner y se enfoca el campo. */
  onManual: () => void;
};

// API nativa del navegador (Chrome/Android): más rápida y fiable que la librería. No está en los tipos de TypeScript.
type DetectorNativo = { detect(fuente: HTMLVideoElement | HTMLCanvasElement): Promise<{ rawValue: string }[]> };
type DetectorCtor = (new (opciones?: { formats?: string[] }) => DetectorNativo) & { getSupportedFormats?: () => Promise<string[]> };
const DetectorNativoCtor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;

const FORMATOS_PREFERIDOS = ["code_128", "code_39", "code_93", "codabar", "itf", "ean_13", "ean_8", "upc_a", "upc_e", "qr_code", "data_matrix", "pdf417"];

const RESTRICCIONES: MediaStreamConstraints = {
  video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  audio: false,
};

/**
 * Escáner en vivo del código de barras / QR de la serie (cámara trasera, marco central).
 * Requiere conexión segura (HTTPS o localhost) y permiso de cámara. Si no hay cámara en vivo, queda leer una foto del código o digitar.
 * El valor leído solo rellena el campo Serie: el backend vuelve a validar la serie al despachar.
 */
export default function EscanerSerie({ onLeido, onCerrar, onManual }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const inputFoto = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [leyendo, setLeyendo] = useState(false);
  const [iniciando, setIniciando] = useState(true);
  // El callback cambia en cada render del padre; se guarda en una ref para no reiniciar la cámara.
  const alLeer = useRef(onLeido);
  alLeer.current = onLeido;
  // Zoom: "hw" = zoom real de la cámara (Chrome/Android); "dig" = recorte digital del centro (solo con detector nativo).
  const [modoZoom, setModoZoom] = useState<"hw" | "dig" | "none">("none");
  const [niveles, setNiveles] = useState<number[]>([1]);
  const [zoom, setZoom] = useState(1);
  const pista = useRef<MediaStreamTrack | undefined>(undefined);
  const zoomDigital = useRef(1);
  const camaraDisponible = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

  useEffect(() => {
    if (!camaraDisponible || !video.current) return;
    const elemento = video.current;
    let cancelado = false;
    let flujo: MediaStream | undefined;
    let controles: IScannerControls | undefined;
    let temporizador: number | undefined;

    const fallo = (e: unknown) => {
      if (cancelado) return;
      const nombre = (e as { name?: string })?.name;
      setIniciando(false);
      setError(
        nombre === "NotAllowedError"
          ? "No se dio permiso a la cámara. Permítala en el navegador o digite la serie."
          : "No se pudo abrir la cámara. Digite la serie o lea una foto del código.",
      );
    };

    // Detecta el zoom real de la cámara; si no lo hay y existe el detector nativo, usa zoom digital.
    const prepararZoom = (nativo: boolean) => {
      const t = (elemento.srcObject as MediaStream | null)?.getVideoTracks()[0];
      pista.current = t;
      if (!t) return;
      const caps = (t.getCapabilities?.() ?? {}) as { zoom?: { min: number; max: number } };
      // Enfoque continuo si el dispositivo lo permite (ayuda con etiquetas pequeñas de cerca).
      void t.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => undefined);
      if (caps.zoom && caps.zoom.max > caps.zoom.min) {
        const lista = [1, 2, 3, 4, 5].filter((z) => z >= caps.zoom!.min && z <= caps.zoom!.max);
        if (lista.length > 1) {
          setNiveles(lista);
          return setModoZoom("hw");
        }
      }
      if (nativo) {
        setNiveles([1, 2, 3, 4]);
        setModoZoom("dig");
      }
    };

    const entregar = (texto: string) => {
      if (cancelado) return;
      cancelado = true;
      alLeer.current(texto);
    };

    async function iniciarNativo(Ctor: DetectorCtor) {
      const soportados = (await Ctor.getSupportedFormats?.().catch(() => undefined)) ?? FORMATOS_PREFERIDOS;
      const formatos = FORMATOS_PREFERIDOS.filter((f) => soportados.includes(f));
      const detector = new Ctor({ formats: formatos.length ? formatos : undefined });
      flujo = await navigator.mediaDevices.getUserMedia(RESTRICCIONES);
      if (cancelado) return flujo.getTracks().forEach((t) => t.stop());
      elemento.srcObject = flujo;
      await elemento.play();
      setIniciando(false);
      prepararZoom(true);
      const lienzo = document.createElement("canvas");
      const ciclo = async () => {
        if (cancelado) return;
        try {
          const n = zoomDigital.current;
          let fuente: HTMLVideoElement | HTMLCanvasElement = elemento;
          if (n > 1 && elemento.videoWidth) {
            const w = Math.round(elemento.videoWidth / n);
            const h = Math.round(elemento.videoHeight / n);
            lienzo.width = w;
            lienzo.height = h;
            lienzo.getContext("2d")?.drawImage(elemento, (elemento.videoWidth - w) / 2, (elemento.videoHeight - h) / 2, w, h, 0, 0, w, h);
            fuente = lienzo;
          }
          const codigos = await detector.detect(fuente);
          if (codigos.length > 0 && codigos[0].rawValue) return entregar(codigos[0].rawValue);
        } catch {
          /* fotograma sin imagen aún */
        }
        temporizador = window.setTimeout(ciclo, 120);
      };
      void ciclo();
    }

    async function iniciarLibreria() {
      const lector = new BrowserMultiFormatReader(new Map([[DecodeHintType.TRY_HARDER, true]]), { delayBetweenScanAttempts: 100 });
      const c = await lector.decodeFromConstraints(RESTRICCIONES, elemento, (resultado, _err, ctrl) => {
        if (resultado && !cancelado) {
          ctrl.stop();
          entregar(resultado.getText());
        }
      });
      controles = c;
      setIniciando(false);
      prepararZoom(false);
      if (cancelado) c.stop();
    }

    (DetectorNativoCtor ? iniciarNativo(DetectorNativoCtor) : iniciarLibreria()).catch(fallo);

    return () => {
      cancelado = true;
      if (temporizador) window.clearTimeout(temporizador);
      controles?.stop();
      flujo?.getTracks().forEach((t) => t.stop());
    };
  }, [camaraDisponible]);

  function cambiarZoom(n: number) {
    setZoom(n);
    if (modoZoom === "hw") void pista.current?.applyConstraints({ advanced: [{ zoom: n } as MediaTrackConstraintSet] }).catch(() => undefined);
    else zoomDigital.current = n;
  }

  // Respaldo: leer una foto del código (la librería lee imágenes; sirve cuando no hay cámara en vivo).
  async function desdeFoto(archivo: File | undefined) {
    if (!archivo) return;
    setError("");
    setLeyendo(true);
    const url = URL.createObjectURL(archivo);
    try {
      const lector = new BrowserMultiFormatReader(new Map([[DecodeHintType.TRY_HARDER, true]]));
      const r = await lector.decodeFromImageUrl(url);
      alLeer.current(r.getText());
    } catch {
      setError("No se detectó ningún código en la foto. Acérquese, enfoque bien y reintente, o digite la serie.");
    } finally {
      URL.revokeObjectURL(url);
      setLeyendo(false);
    }
  }

  return (
    <div className="escaner" role="dialog" aria-modal="true" aria-label="Escanear código de barras">
      {camaraDisponible && <video ref={video} className="escaner-video" muted playsInline style={modoZoom === "dig" ? { transform: `scale(${zoom})` } : undefined} />}

      <button type="button" className="escaner-cerrar" onClick={onCerrar} aria-label="Cerrar escáner">✕</button>
      <h2 className="escaner-titulo">Escanea el código de barras</h2>

      <div className="escaner-marco" aria-hidden="true">
        <span className="esq esq-ai" /><span className="esq esq-ad" /><span className="esq esq-bi" /><span className="esq esq-bd" />
      </div>

      <div className="escaner-pie">
        {camaraDisponible && iniciando && !error && <p className="escaner-msg">Abriendo la cámara…</p>}
        {!camaraDisponible && (
          <p className="escaner-msg">
            La cámara en vivo necesita conexión segura (HTTPS). Abra la app con la dirección https o lea una foto del código.
          </p>
        )}
        {error && <p className="escaner-msg escaner-error" role="alert">{error}</p>}

        {modoZoom !== "none" && niveles.length > 1 && (
          <div className="escaner-zoom" role="group" aria-label="Zoom">
            {niveles.map((n) => (
              <button key={n} type="button" className={n === zoom ? "activo" : ""} onClick={() => cambiarZoom(n)}>x{n}</button>
            ))}
          </div>
        )}

        <input ref={inputFoto} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void desdeFoto(e.target.files?.[0])} />
        <button type="button" className="escaner-manual" onClick={onManual}>Ingresar código manualmente</button>
        <button type="button" className="escaner-enlace" disabled={leyendo} onClick={() => inputFoto.current?.click()}>
          {leyendo ? "Leyendo…" : "Leer desde una foto"}
        </button>
      </div>
    </div>
  );
}
