using System.Data;
using System.Globalization;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;

namespace CjERP.Api.Services;

public sealed record EmpleadoDniEstado(int IdEmpleado, string? NroDocumento, bool TieneFrente, bool TieneReverso, string? RutaFrente, string? RutaReverso);

public interface IEmpleadoDniService
{
    /// <param name="esContrata">true = la clave es dbo.ContrataPersona.IdContrata (en vez de EmpleadoCj.IdEmpleado).</param>
    Task<EmpleadoDniEstado?> ObtenerAsync(int idEmpleado, CancellationToken ct = default, bool esContrata = false);

    /// <summary>Sube la imagen a SharePoint (carpeta DNI) y actualiza EmpleadoCj.DniImg (o ContrataPersona.DniImg). lado = FRENTE | REVERSO.</summary>
    Task<EmpleadoDniEstado> SubirAsync(int idEmpleado, string lado, IFormFile archivo, string usuario, CancellationToken ct = default, bool esContrata = false);

    Task<(byte[] Contenido, string ContentType)?> DescargarAsync(int idEmpleado, string lado, CancellationToken ct = default, bool esContrata = false);
}

/// <summary>
/// Imagen del DNI asociada a dbo.EmpleadoCj (cualquier cargo). Archivo en SharePoint CJ-PROYECTOS / APLICATIVOS EXTERNOS / DNI;
/// la columna DniImg guarda las rutas (ver Database/Recursoshumanos/20_EmpleadoCj_DniImg.sql).
/// </summary>
public sealed class EmpleadoDniService(
    ISqlCommandFactory sql,
    ISharePointCommercialUploadService sharePoint,
    IAuditoriaCambiosService auditoria,
    ILogger<EmpleadoDniService> logger) : IEmpleadoDniService
{
    private const string Carpeta = "DNI";
    private const long MaxBytes = 8 * 1024 * 1024;
    private static readonly Dictionary<string, string> Tipos = new(StringComparer.OrdinalIgnoreCase)
    {
        [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".png"] = "image/png", [".webp"] = "image/webp", [".pdf"] = "application/pdf"
    };

    public async Task<EmpleadoDniEstado?> ObtenerAsync(int idEmpleado, CancellationToken ct = default, bool esContrata = false)
    {
        var fila = await LeerAsync(idEmpleado, esContrata, ct);
        return fila is null ? null : Armar(fila);
    }

    public async Task<EmpleadoDniEstado> SubirAsync(int idEmpleado, string lado, IFormFile archivo, string usuario, CancellationToken ct = default, bool esContrata = false)
    {
        var sufijo = LadoSufijo(lado);
        if (archivo is null || archivo.Length == 0) throw new InvalidOperationException("Seleccione la imagen del DNI.");
        if (archivo.Length > MaxBytes) throw new InvalidOperationException("La imagen del DNI no debe superar 8 MB.");
        var extension = Path.GetExtension(archivo.FileName);
        if (string.IsNullOrWhiteSpace(extension) || !Tipos.TryGetValue(extension, out var contentType))
            throw new InvalidOperationException("Formato no permitido. Use JPG, PNG, WEBP o PDF.");

        var fila = await LeerAsync(idEmpleado, esContrata, ct) ?? throw new InvalidOperationException(esContrata ? "La contrata no existe." : "El empleado no existe.");
        var estadoActual = Armar(fila);

        var documento = new string((fila.NroDocumento ?? "SIN_DOC").Where(char.IsLetterOrDigit).ToArray());
        var nombre = $"{(esContrata ? "C" : string.Empty)}{idEmpleado}_{(documento.Length == 0 ? "SIN_DOC" : documento)}_{sufijo}_{DateTime.UtcNow.AddHours(-5):yyyyMMddHHmmss}{extension.ToLowerInvariant()}";

        await using var stream = new MemoryStream();
        await archivo.CopyToAsync(stream, ct);
        var subido = await sharePoint.UploadBytesAsync(stream.ToArray(), nombre, Carpeta, contentType, null, ct);

        var rutaFrente = sufijo == "F" ? subido.StoragePath : estadoActual.RutaFrente;
        var rutaReverso = sufijo == "R" ? subido.StoragePath : estadoActual.RutaReverso;
        var nuevo = string.Join(';', new[] { rutaFrente, rutaReverso }.Where(r => !string.IsNullOrWhiteSpace(r)));

        await using var connection = sql.CreateConnection();
        if (esContrata)
        {
            await connection.ExecuteAsync(sql.Create(
                "UPDATE dbo.ContrataPersona SET DniImg = NULLIF(@DniImg, ''), FechaMod = SYSDATETIME() WHERE IdContrata = @IdContrata;",
                new { IdContrata = idEmpleado, DniImg = nuevo }, CommandType.Text, ct));
        }
        else
        {
            await connection.QueryFirstAsync(
                sql.Create("dbo.sp_EmpleadoCj_DniImg_Actualizar", new { IdEmpleado = idEmpleado, DniImg = nuevo }, CommandType.StoredProcedure, ct));
        }

        try
        {
            await auditoria.RegistrarAsync(new AuditoriaCambioDto
            {
                Modulo = "RRHH",
                Entidad = esContrata ? "ContrataPersona" : "EmpleadoCj",
                IdRegistro = idEmpleado.ToString(CultureInfo.InvariantCulture),
                Accion = "UPDATE",
                Seccion = "DNI",
                Campo = "DniImg",
                ValorAnterior = fila.DniImg,
                ValorNuevo = nuevo,
                UsuarioAccion = usuario,
                Observacion = $"Carga de DNI ({(sufijo == "F" ? "frente" : "reverso")})."
            });
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "No se pudo auditar la carga de DNI del empleado {IdEmpleado}.", idEmpleado);
        }

        return new EmpleadoDniEstado(idEmpleado, fila.NroDocumento, !string.IsNullOrWhiteSpace(rutaFrente), !string.IsNullOrWhiteSpace(rutaReverso), rutaFrente, rutaReverso);
    }

    public async Task<(byte[] Contenido, string ContentType)?> DescargarAsync(int idEmpleado, string lado, CancellationToken ct = default, bool esContrata = false)
    {
        var estado = await ObtenerAsync(idEmpleado, ct, esContrata);
        var ruta = LadoSufijo(lado) == "F" ? estado?.RutaFrente : estado?.RutaReverso;
        if (string.IsNullOrWhiteSpace(ruta)) return null;
        var bytes = await sharePoint.DownloadFileAsync(ruta, ct);
        var tipo = Tipos.TryGetValue(Path.GetExtension(ruta), out var t) ? t : "application/octet-stream";
        return (bytes, tipo);
    }

    private static string LadoSufijo(string? lado) => (lado ?? string.Empty).Trim().ToUpperInvariant() switch
    {
        "FRENTE" or "F" => "F",
        "REVERSO" or "R" => "R",
        _ => throw new InvalidOperationException("Lado inválido: use FRENTE o REVERSO.")
    };

    private async Task<FilaDni?> LeerAsync(int idEmpleado, bool esContrata, CancellationToken ct)
    {
        await using var connection = sql.CreateConnection();
        if (esContrata)
        {
            return await connection.QueryFirstOrDefaultAsync<FilaDni>(sql.Create(
                "SELECT IdContrata AS IdEmpleado, NroDocumento, DniImg FROM dbo.ContrataPersona WHERE IdContrata = @Id;",
                new { Id = idEmpleado }, CommandType.Text, ct));
        }

        return await connection.QueryFirstOrDefaultAsync<FilaDni>(
            sql.Create("dbo.sp_EmpleadoCj_DniImg_Obtener", new { IdEmpleado = idEmpleado }, CommandType.StoredProcedure, ct));
    }

    private static EmpleadoDniEstado Armar(FilaDni fila)
    {
        string? frente = null, reverso = null;
        foreach (var ruta in (fila.DniImg ?? string.Empty).Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var nombre = Path.GetFileNameWithoutExtension(ruta);
            if (nombre.Contains("_F_", StringComparison.Ordinal)) frente = ruta;
            else if (nombre.Contains("_R_", StringComparison.Ordinal)) reverso = ruta;
        }

        return new EmpleadoDniEstado(fila.IdEmpleado, fila.NroDocumento, frente is not null, reverso is not null, frente, reverso);
    }

    private sealed class FilaDni
    {
        public int IdEmpleado { get; set; }
        public string? NroDocumento { get; set; }
        public string? DniImg { get; set; }
    }
}
