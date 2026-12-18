using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using CjERP.Infrastructure.Services.Sunat.Gre;
using CjERP.Shared.Configuration;
using Dapper;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using QuestPDF.Fluent;

namespace CjERP.Infrastructure.Services;

/// <summary>
/// GRE remitente (tipo 09). SQL inline sobre GreSerie/GreGuia/GreGuiaDetalle (script Database/Logistica/44). Con SunatGre:EnvioHabilitado = false
/// (por defecto) solo genera y firma el XML; el envio a SUNAT se activa con certificado, credenciales y URL confirmados.
/// </summary>
public sealed class GuiaRemisionService : IGuiaRemisionService
{
    private static readonly Regex SoloDigitos = new("^[0-9]+$", RegexOptions.Compiled);

    private readonly ISqlCommandFactory _sql;
    private readonly SunatGreSettings _gre;
    private readonly SunatSireSettings _sire;
    private readonly SunatGreClient _cliente;
    private readonly IAuditoriaCambiosService _auditoria;
    private readonly ILogger<GuiaRemisionService> _logger;

    public GuiaRemisionService(
        ISqlCommandFactory sql,
        IOptions<SunatGreSettings> gre,
        IOptions<SunatSireSettings> sire,
        SunatGreClient cliente,
        IAuditoriaCambiosService auditoria,
        ILogger<GuiaRemisionService> logger)
    {
        _sql = sql;
        _gre = gre.Value;
        _sire = sire.Value;
        _cliente = cliente;
        _auditoria = auditoria;
        _logger = logger;
    }

    private CommandDefinition Cmd(string sql, object? p, System.Data.IDbTransaction? tx, CancellationToken ct)
        => new(sql, p, tx, _sql.DefaultCommandTimeoutSeconds, null, CommandFlags.Buffered, ct);

    private const string ColumnasGuia = @"IdGuia, RucEmisor, RazonSocialEmisor, Serie, Numero, FechaEmision, CONVERT(VARCHAR(10), FechaTraslado, 23) AS FechaTraslado,
        MotivoCodigo, MotivoDescripcion, ModalidadCodigo, PesoBrutoTotal, UnidadPeso, DestinatarioTipoDoc, DestinatarioNroDoc, DestinatarioNombre,
        PartidaUbigeo, PartidaDireccion, LlegadaUbigeo, LlegadaDireccion, TransportistaRuc, TransportistaNombre, TransportistaMtc, Observaciones,
        NroSolicitud, Estado, Ambiente, Ticket, CodRespuesta, MensajeSunat, CertificadoInfo,
        CAST(CASE WHEN XmlFirmado IS NULL THEN 0 ELSE 1 END AS BIT) AS TieneXml, CAST(CASE WHEN CdrBase64 IS NULL THEN 0 ELSE 1 END AS BIT) AS TieneCdr,
        UsuarioCreacion, FechaCreacion";

    public async Task<GreConfigDto> ObtenerConfiguracionAsync(CancellationToken ct = default)
    {
        await using var cn = _sql.CreateConnection();
        var emisores = new List<GreEmisorDto>();
        foreach (var e in _sire.ObtenerEmpresas())
        {
            var nombre = await NombreEmpresaAsync(cn, e.Ruc, ct);
            emisores.Add(new GreEmisorDto { Ruc = e.Ruc.Trim(), RazonSocial = nombre ?? e.Ruc.Trim() });
        }

        var series = (await cn.QueryAsync<GreSerieDto>(Cmd("SELECT Ruc, Serie, Ultimo FROM dbo.GreSerie WHERE Activo = 1 ORDER BY Ruc, Serie", null, null, ct))).ToList();
        return new GreConfigDto
        {
            EnvioHabilitado = _gre.EnvioHabilitado,
            CertificadoConfigurado = !string.IsNullOrWhiteSpace(_gre.CertificadoPfxBase64) || !string.IsNullOrWhiteSpace(_gre.CertificadoRuta),
            CertificadoAutofirmadoPermitido = _gre.PermitirCertificadoAutofirmado,
            ApiBaseUrl = _gre.ApiBaseUrl,
            Emisores = emisores,
            Series = series
        };
    }

    public async Task<IReadOnlyList<GreGuiaDto>> ListarAsync(string? estado, string? desde, string? hasta, CancellationToken ct = default)
    {
        await using var cn = _sql.CreateConnection();
        var sql = $@"SELECT TOP (500) {ColumnasGuia} FROM dbo.GreGuia
            WHERE (@Estado IS NULL OR Estado = @Estado)
              AND (@Desde IS NULL OR FechaCreacion >= @Desde)
              AND (@Hasta IS NULL OR FechaCreacion < DATEADD(DAY, 1, @Hasta))
            ORDER BY IdGuia DESC";
        var rows = await cn.QueryAsync<GreGuiaDto>(Cmd(sql, new
        {
            Estado = string.IsNullOrWhiteSpace(estado) ? null : estado.Trim().ToUpperInvariant(),
            Desde = ParseFecha(desde),
            Hasta = ParseFecha(hasta)
        }, null, ct));
        var lista = rows.ToList();
        lista.ForEach(CompletarNumero);
        return lista;
    }

    public async Task<GreGuiaDto?> ObtenerAsync(int idGuia, CancellationToken ct = default)
    {
        await using var cn = _sql.CreateConnection();
        return await ObtenerInternoAsync(cn, idGuia, ct);
    }

    public async Task<GreGuiaDto> GuardarAsync(GreGuardarDto dto, string usuario, CancellationToken ct = default)
    {
        Validar(dto);
        await using var cn = _sql.CreateConnection();
        await cn.OpenAsync(ct);

        var ruc = (dto.RucEmisor ?? "").Trim();
        var emisor = _sire.ObtenerEmpresas().FirstOrDefault(e => e.Ruc.Trim() == ruc)
            ?? throw new InvalidOperationException("El RUC emisor no tiene credenciales SUNAT configuradas.");
        var serie = dto.Serie.Trim().ToUpperInvariant();
        var serieOk = await cn.ExecuteScalarAsync<int>(Cmd("SELECT COUNT(1) FROM dbo.GreSerie WHERE Ruc = @Ruc AND Serie = @Serie AND Activo = 1", new { Ruc = ruc, Serie = serie }, null, ct));
        if (serieOk == 0) throw new InvalidOperationException($"La serie {serie} no esta registrada y activa para el RUC {ruc} (tabla GreSerie).");
        var razon = await NombreEmpresaAsync(cn, emisor.Ruc, ct) ?? ruc;

        await using var tx = await cn.BeginTransactionAsync(ct);
        int idGuia;
        var p = new
        {
            dto.IdGuia, Ruc = ruc, Razon = razon, Serie = serie, dto.FechaTraslado,
            dto.MotivoCodigo, dto.MotivoDescripcion, dto.ModalidadCodigo, dto.PesoBrutoTotal, dto.UnidadPeso,
            dto.DestinatarioTipoDoc, dto.DestinatarioNroDoc, dto.DestinatarioNombre,
            dto.PartidaUbigeo, dto.PartidaDireccion, dto.LlegadaUbigeo, dto.LlegadaDireccion,
            dto.TransportistaRuc, dto.TransportistaNombre, dto.TransportistaMtc, dto.Observaciones, dto.NroSolicitud, Usuario = Corto(usuario)
        };

        if (dto.IdGuia is null or 0)
        {
            idGuia = await cn.ExecuteScalarAsync<int>(Cmd(@"
                INSERT dbo.GreGuia (RucEmisor, RazonSocialEmisor, Serie, FechaTraslado, MotivoCodigo, MotivoDescripcion, ModalidadCodigo, PesoBrutoTotal, UnidadPeso,
                    DestinatarioTipoDoc, DestinatarioNroDoc, DestinatarioNombre, PartidaUbigeo, PartidaDireccion, LlegadaUbigeo, LlegadaDireccion,
                    TransportistaRuc, TransportistaNombre, TransportistaMtc, Observaciones, NroSolicitud, UsuarioCreacion)
                VALUES (@Ruc, @Razon, @Serie, @FechaTraslado, @MotivoCodigo, @MotivoDescripcion, @ModalidadCodigo, @PesoBrutoTotal, @UnidadPeso,
                    @DestinatarioTipoDoc, @DestinatarioNroDoc, @DestinatarioNombre, @PartidaUbigeo, @PartidaDireccion, @LlegadaUbigeo, @LlegadaDireccion,
                    @TransportistaRuc, @TransportistaNombre, @TransportistaMtc, @Observaciones, @NroSolicitud, @Usuario);
                SELECT CAST(SCOPE_IDENTITY() AS INT);", p, tx, ct));
        }
        else
        {
            idGuia = dto.IdGuia.Value;
            var estado = await cn.ExecuteScalarAsync<string?>(Cmd("SELECT Estado FROM dbo.GreGuia WITH (UPDLOCK) WHERE IdGuia = @IdGuia", new { IdGuia = idGuia }, tx, ct));
            if (estado is null) throw new InvalidOperationException("La guia no existe.");
            if (estado != "BORRADOR") throw new InvalidOperationException($"Solo se puede modificar una guia en BORRADOR (estado actual: {estado}).");
            await cn.ExecuteAsync(Cmd(@"
                UPDATE dbo.GreGuia SET RucEmisor=@Ruc, RazonSocialEmisor=@Razon, Serie=@Serie, FechaTraslado=@FechaTraslado, MotivoCodigo=@MotivoCodigo,
                    MotivoDescripcion=@MotivoDescripcion, ModalidadCodigo=@ModalidadCodigo, PesoBrutoTotal=@PesoBrutoTotal, UnidadPeso=@UnidadPeso,
                    DestinatarioTipoDoc=@DestinatarioTipoDoc, DestinatarioNroDoc=@DestinatarioNroDoc, DestinatarioNombre=@DestinatarioNombre,
                    PartidaUbigeo=@PartidaUbigeo, PartidaDireccion=@PartidaDireccion, LlegadaUbigeo=@LlegadaUbigeo, LlegadaDireccion=@LlegadaDireccion,
                    TransportistaRuc=@TransportistaRuc, TransportistaNombre=@TransportistaNombre, TransportistaMtc=@TransportistaMtc,
                    Observaciones=@Observaciones, NroSolicitud=@NroSolicitud, UsuarioModificacion=@Usuario, FechaModificacion=GETDATE()
                WHERE IdGuia=@IdGuia", p, tx, ct));
            await cn.ExecuteAsync(Cmd("DELETE FROM dbo.GreGuiaDetalle WHERE IdGuia = @IdGuia", new { IdGuia = idGuia }, tx, ct));
        }

        var item = 0;
        foreach (var d in dto.Detalle)
        {
            item++;
            await cn.ExecuteAsync(Cmd(@"
                INSERT dbo.GreGuiaDetalle (IdGuia, Item, Cantidad, UnidadCodigo, Descripcion, CodigoBien, CodPap, Posicion)
                VALUES (@IdGuia, @Item, @Cantidad, @Unidad, @Descripcion, @CodigoBien, @CodPap, @Posicion)",
                new { IdGuia = idGuia, Item = item, d.Cantidad, Unidad = string.IsNullOrWhiteSpace(d.UnidadCodigo) ? "NIU" : d.UnidadCodigo.Trim().ToUpperInvariant(),
                      Descripcion = d.Descripcion.Trim(), d.CodigoBien, d.CodPap, d.Posicion }, tx, ct));
        }

        await tx.CommitAsync(ct);
        return (await ObtenerInternoAsync(cn, idGuia, ct))!;
    }

    public async Task<GreEmitirResultadoDto> EmitirAsync(int idGuia, string usuario, CancellationToken ct = default)
    {
        await using var cn = _sql.CreateConnection();
        await cn.OpenAsync(ct);
        var guia = await ObtenerInternoAsync(cn, idGuia, ct) ?? throw new InvalidOperationException("La guia no existe.");
        if (guia.Estado is not ("BORRADOR" or "ERROR"))
            throw new InvalidOperationException($"La guia ya fue emitida (estado {guia.Estado}).");
        if (guia.Detalle.Count == 0) throw new InvalidOperationException("La guia no tiene bienes.");

        // Validacion previa (no consume correlativo si el XML no se puede armar).
        var prueba = Clonar(guia);
        prueba.Numero = 1;
        prueba.FechaEmision = DateTime.Now;
        GreXmlBuilder.Construir(prueba);
        var (cert, autofirmado) = GreXmlSigner.CargarCertificado(_gre, guia.RucEmisor);
        using var certUso = cert;

        // Correlativo y fecha de emision (hora de Lima), una sola vez: un reintento tras ERROR conserva el numero.
        if (guia.Numero is null)
        {
            var numero = await cn.ExecuteScalarAsync<int?>(Cmd(
                "UPDATE dbo.GreSerie SET Ultimo = Ultimo + 1 OUTPUT inserted.Ultimo WHERE Ruc = @Ruc AND Serie = @Serie AND Activo = 1",
                new { Ruc = guia.RucEmisor, Serie = guia.Serie }, null, ct))
                ?? throw new InvalidOperationException($"La serie {guia.Serie} no esta activa para el RUC {guia.RucEmisor}.");
            guia.Numero = numero;
            guia.FechaEmision = HoraLima();
            await cn.ExecuteAsync(Cmd("UPDATE dbo.GreGuia SET Numero = @Numero, FechaEmision = @Fecha WHERE IdGuia = @IdGuia",
                new { Numero = numero, Fecha = guia.FechaEmision, IdGuia = idGuia }, null, ct));
        }
        else
        {
            guia.FechaEmision ??= HoraLima();
        }

        var nombreBase = GreXmlBuilder.NombreBase(guia.RucEmisor, guia.Serie, guia.Numero!.Value);
        var firmado = GreXmlSigner.Firmar(GreXmlBuilder.Construir(guia), cert, autofirmado, nombreBase);
        var ambiente = _gre.EnvioHabilitado ? "PRODUCCION" : "PRUEBA";
        await cn.ExecuteAsync(Cmd(@"UPDATE dbo.GreGuia SET Estado='FIRMADA', XmlFirmado=@Xml, HashZip=@Hash, CertificadoInfo=@Cert, Ambiente=@Ambiente,
                MensajeSunat=NULL, UsuarioModificacion=@Usuario, FechaModificacion=GETDATE() WHERE IdGuia=@IdGuia",
            new { Xml = firmado.XmlFirmado, Hash = firmado.HashZipHex, Cert = firmado.CertificadoInfo, Ambiente = ambiente, Usuario = Corto(usuario), IdGuia = idGuia }, null, ct));
        await AuditarAsync(idGuia, "Estado", guia.Estado, "FIRMADA", usuario, ct);

        if (!_gre.EnvioHabilitado)
        {
            return await ResultadoAsync(cn, idGuia, false,
                "XML generado y firmado. El envio a SUNAT esta deshabilitado (SunatGre:EnvioHabilitado = false): modo prueba, no se llamo a SUNAT.", ct);
        }

        try
        {
            var ticket = await _cliente.EnviarAsync(guia.RucEmisor, guia.Serie, guia.Numero.Value, firmado.NombreZip, firmado.Zip, firmado.HashZipHex, ct);
            await cn.ExecuteAsync(Cmd("UPDATE dbo.GreGuia SET Estado='ENVIADA', Ticket=@Ticket WHERE IdGuia=@IdGuia", new { Ticket = ticket, IdGuia = idGuia }, null, ct));
            await AuditarAsync(idGuia, "Estado", "FIRMADA", "ENVIADA", usuario, ct);
        }
        catch (Exception ex) when (ex is InvalidOperationException or HttpRequestException or TaskCanceledException)
        {
            _logger.LogWarning(ex, "[GRE] Fallo el envio de la guia {IdGuia}.", idGuia);
            await cn.ExecuteAsync(Cmd("UPDATE dbo.GreGuia SET Estado='ERROR', MensajeSunat=@M WHERE IdGuia=@IdGuia", new { M = Recortar(ex.Message, 1000), IdGuia = idGuia }, null, ct));
            return await ResultadoAsync(cn, idGuia, false, "No se pudo enviar a SUNAT: " + ex.Message + " Puede reintentar con Emitir (conserva el mismo numero).", ct);
        }

        // Espera corta del resultado; si SUNAT sigue procesando, queda ENVIADA y se consulta luego.
        var limite = DateTime.UtcNow.AddSeconds(Math.Max(5, _gre.EsperaMaximaSegundos));
        GreEmitirResultadoDto res;
        do
        {
            await Task.Delay(TimeSpan.FromSeconds(Math.Max(1, _gre.IntervaloConsultaSegundos)), ct);
            res = await ConsultarTicketAsync(idGuia, usuario, ct);
        } while (res.Guia.Estado == "ENVIADA" && DateTime.UtcNow < limite);
        return res;
    }

    public async Task<GreEmitirResultadoDto> ConsultarTicketAsync(int idGuia, string usuario, CancellationToken ct = default)
    {
        await using var cn = _sql.CreateConnection();
        var guia = await ObtenerInternoAsync(cn, idGuia, ct) ?? throw new InvalidOperationException("La guia no existe.");
        if (string.IsNullOrWhiteSpace(guia.Ticket)) throw new InvalidOperationException("La guia no tiene ticket de SUNAT.");
        if (guia.Estado is "ACEPTADA" or "RECHAZADA") return new GreEmitirResultadoDto { Guia = guia, Mensaje = $"La guia ya esta {guia.Estado}." };

        var est = await _cliente.ConsultarTicketAsync(guia.RucEmisor, guia.Ticket!, ct);
        var nuevo = est.CodRespuesta switch { "0" => "ACEPTADA", "98" => "ENVIADA", _ => "RECHAZADA" };
        await cn.ExecuteAsync(Cmd("UPDATE dbo.GreGuia SET Estado=@Estado, CodRespuesta=@Cod, MensajeSunat=@Msg, CdrBase64=COALESCE(@Cdr, CdrBase64), UsuarioModificacion=@Usuario, FechaModificacion=GETDATE() WHERE IdGuia=@IdGuia",
            new { Estado = nuevo, Cod = est.CodRespuesta, Msg = Recortar(est.Mensaje ?? (nuevo == "ENVIADA" ? "En proceso en SUNAT." : null), 1000), Cdr = est.CdrBase64, Usuario = Corto(usuario), IdGuia = idGuia }, null, ct));
        if (nuevo != guia.Estado) await AuditarAsync(idGuia, "Estado", guia.Estado, nuevo, usuario, ct);
        return await ResultadoAsync(cn, idGuia, true, nuevo switch { "ACEPTADA" => "SUNAT acepto la guia.", "ENVIADA" => "SUNAT aun esta procesando el ticket.", _ => "SUNAT rechazo la guia: " + (est.Mensaje ?? est.CodRespuesta) }, ct);
    }

    public async Task EliminarBorradorAsync(int idGuia, string usuario, CancellationToken ct = default)
    {
        await using var cn = _sql.CreateConnection();
        await cn.OpenAsync(ct);
        await using var tx = await cn.BeginTransactionAsync(ct);
        var estado = await cn.ExecuteScalarAsync<string?>(Cmd("SELECT Estado FROM dbo.GreGuia WITH (UPDLOCK) WHERE IdGuia = @IdGuia", new { IdGuia = idGuia }, tx, ct));
        if (estado is null) throw new InvalidOperationException("La guia no existe.");
        if (estado != "BORRADOR") throw new InvalidOperationException("Solo se puede eliminar una guia en BORRADOR (una emitida conserva su correlativo).");
        await cn.ExecuteAsync(Cmd("DELETE FROM dbo.GreGuiaDetalle WHERE IdGuia = @IdGuia; DELETE FROM dbo.GreGuia WHERE IdGuia = @IdGuia", new { IdGuia = idGuia }, tx, ct));
        await tx.CommitAsync(ct);
        await AuditarAsync(idGuia, "Registro", "BORRADOR", "ELIMINADO", usuario, ct, "DELETE");
    }

    public async Task<GreArchivoDto> ObtenerXmlAsync(int idGuia, CancellationToken ct = default)
    {
        await using var cn = _sql.CreateConnection();
        var guia = await ObtenerInternoAsync(cn, idGuia, ct) ?? throw new InvalidOperationException("La guia no existe.");
        var xml = await cn.ExecuteScalarAsync<string?>(Cmd("SELECT XmlFirmado FROM dbo.GreGuia WHERE IdGuia = @IdGuia", new { IdGuia = idGuia }, null, ct))
            ?? throw new InvalidOperationException("La guia aun no tiene XML firmado.");
        return new GreArchivoDto { NombreArchivo = GreXmlBuilder.NombreBase(guia.RucEmisor, guia.Serie, guia.Numero ?? 0) + ".xml", ContentType = "application/xml", Contenido = new UTF8Encoding(false).GetBytes(xml) };
    }

    public async Task<GreArchivoDto> ObtenerCdrAsync(int idGuia, CancellationToken ct = default)
    {
        await using var cn = _sql.CreateConnection();
        var guia = await ObtenerInternoAsync(cn, idGuia, ct) ?? throw new InvalidOperationException("La guia no existe.");
        var cdr = await cn.ExecuteScalarAsync<string?>(Cmd("SELECT CdrBase64 FROM dbo.GreGuia WHERE IdGuia = @IdGuia", new { IdGuia = idGuia }, null, ct))
            ?? throw new InvalidOperationException("La guia aun no tiene CDR.");
        return new GreArchivoDto { NombreArchivo = "R-" + GreXmlBuilder.NombreBase(guia.RucEmisor, guia.Serie, guia.Numero ?? 0) + ".zip", ContentType = "application/zip", Contenido = Convert.FromBase64String(cdr) };
    }

    public async Task<GreArchivoDto> ObtenerPdfAsync(int idGuia, CancellationToken ct = default)
    {
        await using var cn = _sql.CreateConnection();
        var guia = await ObtenerInternoAsync(cn, idGuia, ct) ?? throw new InvalidOperationException("La guia no existe.");
        var bytes = new GuiaRemisionPdfDocument(guia).GeneratePdf();
        return new GreArchivoDto { NombreArchivo = $"{guia.RucEmisor}-09-{guia.Serie}-{guia.Numero?.ToString(CultureInfo.InvariantCulture) ?? "BORRADOR"}.pdf", ContentType = "application/pdf", Contenido = bytes };
    }

    // ---------- internos ----------

    private async Task<GreGuiaDto?> ObtenerInternoAsync(Microsoft.Data.SqlClient.SqlConnection cn, int idGuia, CancellationToken ct)
    {
        var g = await cn.QueryFirstOrDefaultAsync<GreGuiaDto>(Cmd($"SELECT {ColumnasGuia} FROM dbo.GreGuia WHERE IdGuia = @IdGuia", new { IdGuia = idGuia }, null, ct));
        if (g is null) return null;
        var det = await cn.QueryAsync<GreDetalleDto>(Cmd(
            "SELECT Item, Cantidad, UnidadCodigo, Descripcion, CodigoBien, CodPap, Posicion FROM dbo.GreGuiaDetalle WHERE IdGuia = @IdGuia ORDER BY Item", new { IdGuia = idGuia }, null, ct));
        g.Detalle = det.ToList();
        CompletarNumero(g);
        return g;
    }

    private async Task<GreEmitirResultadoDto> ResultadoAsync(Microsoft.Data.SqlClient.SqlConnection cn, int idGuia, bool enviado, string mensaje, CancellationToken ct)
        => new() { Guia = (await ObtenerInternoAsync(cn, idGuia, ct))!, EnviadoASunat = enviado, Mensaje = mensaje };

    private static void CompletarNumero(GreGuiaDto g)
        => g.NumeroCompleto = g.Numero is null ? $"{g.Serie}-(borrador)" : $"{g.Serie}-{g.Numero.Value.ToString("D8", CultureInfo.InvariantCulture)}";

    private async Task<string?> NombreEmpresaAsync(Microsoft.Data.SqlClient.SqlConnection cn, string ruc, CancellationToken ct)
        => await cn.ExecuteScalarAsync<string?>(Cmd(
            "SELECT TOP (1) NULLIF(LTRIM(RTRIM(ValorIni)), '') FROM dbo.Constante WHERE Campo = 'EMPRESA_cj' AND LTRIM(RTRIM(Adicional)) = @Ruc ORDER BY Correlativo",
            new { Ruc = ruc.Trim() }, null, ct));

    private Task AuditarAsync(int idGuia, string campo, string? antes, string? despues, string usuario, CancellationToken ct, string accion = "UPDATE")
        => _auditoria.RegistrarLoteAsync(new[]
        {
            new AuditoriaCambioDto { Modulo = "LOGISTICA", Entidad = "GreGuia", IdRegistro = idGuia.ToString(CultureInfo.InvariantCulture), Accion = accion,
                Seccion = "GRE", Campo = campo, ValorAnterior = antes, ValorNuevo = despues, UsuarioAccion = Corto(usuario) }
        }, ct);

    private static void Validar(GreGuardarDto d)
    {
        void Req(string? v, string n) { if (string.IsNullOrWhiteSpace(v)) throw new InvalidOperationException($"Falta {n}."); }
        Req(d.RucEmisor, "el RUC emisor"); Req(d.Serie, "la serie"); Req(d.FechaTraslado, "la fecha de traslado");
        Req(d.DestinatarioNroDoc, "el documento del destinatario"); Req(d.DestinatarioNombre, "el nombre del destinatario");
        Req(d.PartidaDireccion, "la direccion de partida"); Req(d.LlegadaDireccion, "la direccion de llegada");
        if (!DateTime.TryParseExact(d.FechaTraslado, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _)) throw new InvalidOperationException("Fecha de traslado invalida (yyyy-MM-dd).");
        if (d.PesoBrutoTotal <= 0) throw new InvalidOperationException("El peso bruto total debe ser mayor a 0.");
        if (!Regex.IsMatch(d.Serie.Trim(), "^[A-Za-z0-9]{4}$")) throw new InvalidOperationException("La serie debe tener 4 caracteres (ej. T001).");
        if (!Regex.IsMatch(d.PartidaUbigeo ?? "", "^[0-9]{6}$") || !Regex.IsMatch(d.LlegadaUbigeo ?? "", "^[0-9]{6}$")) throw new InvalidOperationException("El ubigeo de partida y llegada debe tener 6 digitos.");
        if (d.DestinatarioTipoDoc == "1" && !Regex.IsMatch(d.DestinatarioNroDoc.Trim(), "^[0-9]{8}$")) throw new InvalidOperationException("El DNI debe tener 8 digitos.");
        if (d.DestinatarioTipoDoc == "6" && !Regex.IsMatch(d.DestinatarioNroDoc.Trim(), "^[0-9]{11}$")) throw new InvalidOperationException("El RUC del destinatario debe tener 11 digitos.");
        if (d.ModalidadCodigo == "01")
        {
            if (string.IsNullOrWhiteSpace(d.TransportistaRuc) || !SoloDigitos.IsMatch(d.TransportistaRuc.Trim()) || d.TransportistaRuc.Trim().Length != 11) throw new InvalidOperationException("En modalidad publica el RUC del transportista debe tener 11 digitos.");
            Req(d.TransportistaNombre, "la razon social del transportista");
        }
        if (d.Detalle.Count == 0) throw new InvalidOperationException("Agregue al menos un bien.");
        foreach (var x in d.Detalle)
        {
            if (x.Cantidad <= 0) throw new InvalidOperationException("Todas las cantidades deben ser mayores a 0.");
            Req(x.Descripcion, "la descripcion del bien");
        }
    }

    private static GreGuiaDto Clonar(GreGuiaDto g) => new()
    {
        RucEmisor = g.RucEmisor, RazonSocialEmisor = g.RazonSocialEmisor, Serie = g.Serie, Numero = g.Numero, FechaEmision = g.FechaEmision, FechaTraslado = g.FechaTraslado,
        MotivoCodigo = g.MotivoCodigo, MotivoDescripcion = g.MotivoDescripcion, ModalidadCodigo = g.ModalidadCodigo, PesoBrutoTotal = g.PesoBrutoTotal, UnidadPeso = g.UnidadPeso,
        DestinatarioTipoDoc = g.DestinatarioTipoDoc, DestinatarioNroDoc = g.DestinatarioNroDoc, DestinatarioNombre = g.DestinatarioNombre,
        PartidaUbigeo = g.PartidaUbigeo, PartidaDireccion = g.PartidaDireccion, LlegadaUbigeo = g.LlegadaUbigeo, LlegadaDireccion = g.LlegadaDireccion,
        TransportistaRuc = g.TransportistaRuc, TransportistaNombre = g.TransportistaNombre, TransportistaMtc = g.TransportistaMtc, Observaciones = g.Observaciones, Detalle = g.Detalle
    };

    private static DateTime HoraLima()
    {
        try { return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById("America/Lima")); }
        catch (TimeZoneNotFoundException) { return DateTime.UtcNow.AddHours(-5); }
    }

    private static DateTime? ParseFecha(string? s) => DateTime.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;
    private static string Corto(string u) => string.IsNullOrWhiteSpace(u) ? "sistema" : (u.Length > 30 ? u[..30] : u);
    private static string? Recortar(string? s, int max) => s is null ? null : (s.Length > max ? s[..max] : s);
}
