import { useEffect, useState } from "react";
import { descargarImagen, origenDeImagen } from "../api/enviosApi";

type Props = { referencia: string; titulo: string; onCerrar: () => void; /** Función de descarga (por defecto la de X ENVIAR; cada etapa usa su propio endpoint y permiso). */ descargar?: (referencia: string) => Promise<Blob>; /** Foto ya disponible en el celular (recién cargada): se muestra directamente. */ urlLocal?: string };

/**
 * Muestra una foto guardada en logística. El servidor la busca en el gestor del sistema ANTIGUO o en SharePoint (sistema NUEVO) según la referencia;
 * aquí solo se descarga (con la sesión) y se enseña. Si es un PDF, se ofrece abrirlo.
 */
export default function VisorFoto({ referencia, titulo, onCerrar, urlLocal, descargar = descargarImagen }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [esPdf, setEsPdf] = useState(false);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);
  const origen = origenDeImagen(referencia);

  useEffect(() => {
    let cancelado = false;
    let creada: string | null = null;
    if (urlLocal) {
      setUrl(urlLocal);
      setEsPdf(false);
      setCargando(false);
      return;
    }
    descargar(referencia)
      .then((blob) => {
        if (cancelado) return;
        creada = URL.createObjectURL(blob);
        setEsPdf(blob.type.includes("pdf"));
        setUrl(creada);
      })
      .catch(async (e: unknown) => {
        // La respuesta de error llega como blob (responseType blob): se lee para mostrar el motivo real del servidor.
        let detalle = "";
        try {
          const data = (e as { response?: { data?: unknown } }).response?.data;
          if (data instanceof Blob) detalle = (JSON.parse(await data.text()) as { message?: string }).message ?? "";
        } catch {
          /* sin detalle */
        }
        if (!cancelado) setError(`No se pudo recuperar la foto del sistema ${origen ?? ""}.${detalle ? ` ${detalle}` : " Puede que ya no exista en ese servidor."}`.replace("  ", " "));
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
      if (creada) URL.revokeObjectURL(creada);
    };
  }, [referencia, origen, urlLocal, descargar]);

  return (
    <div className="visor" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="visor-cab">
        <strong>{titulo}</strong>
        <button type="button" className="sec" onClick={onCerrar}>Cerrar</button>
      </div>
      <div className="visor-cuerpo">
        {cargando && <p>Cargando foto…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {url && !esPdf && (
          <img src={url} alt={titulo} onError={() => setError("El archivo no se puede mostrar como imagen.")} />
        )}
        {url && esPdf && (
          <a className="enlace-pdf" href={url} target="_blank" rel="noreferrer">Abrir el PDF</a>
        )}
      </div>
    </div>
  );
}
