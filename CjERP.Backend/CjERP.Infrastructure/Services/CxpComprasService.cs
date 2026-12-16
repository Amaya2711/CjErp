using System.Data;
using System.Globalization;
using System.Net;
using System.Text;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;

namespace CjERP.Infrastructure.Services;

/// <summary>
/// Carga del txt SIRE/SUNAT de COMPRAS (RCE, propuesta) a dbo.CxpDocumentos sin duplicar (clave: RucComprador + CAR SUNAT).
/// Independiente de las ventas (dbo.CxcDocumentos). Montos siempre en la moneda real; el equivalente en soles va en columna aparte.
/// </summary>
public sealed class CxpComprasService : ICxpComprasService
{
    private const decimal ToleranciaDescuadre = 0.02m;

    private readonly ISqlCommandFactory _sqlCommandFactory;
    private readonly IAuditoriaCambiosService _auditoria;

    public CxpComprasService(ISqlCommandFactory sqlCommandFactory, IAuditoriaCambiosService auditoria)
    {
        _sqlCommandFactory = sqlCommandFactory;
        _auditoria = auditoria;
    }

    private sealed class Registro
    {
        public string CarSunat = string.Empty;
        public string Ruc = string.Empty;
        public Dictionary<string, object?> P = new();
        public CxpCargaFilaDto Fila = new();
    }

    public async Task<CxpCargaResponseDto> CargarAsync(CxcCargaSireRequestDto request, string? usuario, CancellationToken cancellationToken = default)
    {
        var archivo = (request.NombreArchivo ?? string.Empty).Trim();
        var lineas = (request.Contenido ?? string.Empty)
            .Replace("\r\n", "\n").Replace('\r', '\n')
            .Split('\n')
            .Select((texto, i) => (texto, linea: i + 1))
            .Where(x => !string.IsNullOrWhiteSpace(x.texto))
            .ToList();

        if (lineas.Count < 2)
        {
            throw new InvalidOperationException("El archivo esta vacio o no tiene filas de datos.");
        }

        var cabecera = lineas[0].texto.TrimStart('﻿').Split('|').Select(NormalizarEncabezado).ToList();
        var idx = new Dictionary<string, int>();
        for (var i = 0; i < cabecera.Count; i++)
        {
            idx.TryAdd(cabecera[i], i);
        }

        // Validacion de formato: distingue compras (RCE) de ventas (RVIE) y de detracciones antes de leer filas.
        if (idx.ContainsKey("valorfacturadoexportacion") || (idx.ContainsKey("bigravada") && !idx.ContainsKey("bigravadodg")))
        {
            throw new InvalidOperationException("Este archivo es del registro de VENTAS (RVIE). Cargue las ventas en su pestana; aqui solo se aceptan compras (RCE).");
        }

        if (!idx.ContainsKey("carsunat") && NormalizarEncabezado(lineas[0].texto).Contains("numeroconstancia"))
        {
            throw new InvalidOperationException("Este archivo parece ser de detracciones, no un registro de compras SIRE.");
        }

        var faltan = new[] { "ruc", "periodo", "carsunat", "fechadeemision", "nrodocidentidad", "bigravadodg", "igvipmdg", "valoradqng", "totalcp", "moneda" }
            .Where(c => !idx.ContainsKey(c)).ToList();
        if (faltan.Count > 0)
        {
            throw new InvalidOperationException($"El archivo no tiene el formato de compras SIRE esperado. Faltan las columnas: {string.Join(", ", faltan)}.");
        }

        string Txt(string[] c, string k) => idx.TryGetValue(k, out var p) && p < c.Length ? Limpiar(c[p]) : string.Empty;
        decimal Dec(string[] c, string k) =>
            decimal.TryParse(Txt(c, k), NumberStyles.Number | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var v) ? v : 0m;
        decimal? DecN(string[] c, string k) =>
            Txt(c, k).Length == 0 ? null : decimal.TryParse(Txt(c, k), NumberStyles.Number | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var v) ? v : null;
        // SUNAT manda 01/01/0001 cuando no hay fecha: se trata como vacia.
        DateTime? Fec(string[] c, string k) =>
            DateTime.TryParseExact(Txt(c, k), new[] { "dd/MM/yyyy", "d/M/yyyy" }, CultureInfo.InvariantCulture, DateTimeStyles.None, out var v) && v.Year >= 1900 ? v : null;
        static string? N(string s) => string.IsNullOrWhiteSpace(s) ? null : s;

        var registros = new List<Registro>();
        var vistos = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var (texto, linea) in lineas.Skip(1))
        {
            var c = texto.Split('|');
            var car = Txt(c, "carsunat");
            var ruc = Txt(c, "ruc");
            var fila = new CxpCargaFilaDto
            {
                Linea = linea,
                CarSunat = car,
                RucComprador = N(ruc),
                FechaEmision = Fec(c, "fechadeemision"),
                TipoCp = N(Txt(c, "tipocpdoc")),
                SerieCp = N(Txt(c, "seriedelcdp")),
                NroCp = N(Txt(c, "nrocpodocnroinicialrango")),
                NroDocProveedor = N(Txt(c, "nrodocidentidad")),
                RazonSocialProveedor = N(Txt(c, "apellidosnombresrazonsocial")),
                Moneda = N(Txt(c, "moneda")),
                TipoCambio = DecN(c, "tipodecambio") ?? DecN(c, "tipocambio"),
                TotalCp = Dec(c, "totalcp")
            };
            var reg = new Registro { CarSunat = car, Ruc = ruc, Fila = fila };

            if (string.IsNullOrWhiteSpace(car) || car.Length > 40)
            {
                fila.Estado = "INVALIDO";
                fila.Motivo = "CAR SUNAT vacio o invalido.";
            }
            else if (string.IsNullOrWhiteSpace(ruc) || ruc.Length > 15)
            {
                fila.Estado = "INVALIDO";
                fila.Motivo = "RUC de la empresa compradora vacio o invalido.";
            }
            else if (fila.FechaEmision is null)
            {
                fila.Estado = "INVALIDO";
                fila.Motivo = "Fecha de emision invalida.";
            }
            else if (string.IsNullOrWhiteSpace(fila.Moneda))
            {
                fila.Estado = "INVALIDO";
                fila.Motivo = "Moneda vacia.";
            }
            else if (!vistos.Add($"{ruc}|{car}"))
            {
                fila.Estado = "REPETIDO_EN_ARCHIVO";
                fila.Motivo = "El CAR SUNAT ya aparece antes en este mismo archivo.";
            }
            else
            {
                fila.Estado = "NUEVO";
                var biDg = Dec(c, "bigravadodg"); var igDg = Dec(c, "igvipmdg");
                var biDgng = Dec(c, "bigravadodgng"); var igDgng = Dec(c, "igvipmdgng");
                var biDng = Dec(c, "bigravadodng"); var igDng = Dec(c, "igvipmdng");
                var adqNg = Dec(c, "valoradqng"); var isc = Dec(c, "isc"); var icb = Dec(c, "icbper"); var otros = Dec(c, "otrostribcargos");
                fila.Advertencia = Advertencias(fila, texto, Txt(c, "fechavctopago"), biDg + igDg + biDgng + igDgng + biDng + igDng + adqNg + isc + icb + otros);

                reg.P = new Dictionary<string, object?>
                {
                    ["CarSunat"] = car,
                    ["RucComprador"] = ruc,
                    ["RazonSocialComprador"] = N(Txt(c, "apellidosynombresorazonsocial")),
                    ["Periodo"] = N(Txt(c, "periodo")),
                    ["FechaEmision"] = fila.FechaEmision,
                    ["FechaVencimiento"] = Fec(c, "fechavctopago"),
                    ["TipoCp"] = fila.TipoCp,
                    ["SerieCp"] = fila.SerieCp,
                    ["AnioDua"] = N(Txt(c, "ano")),
                    ["NroCp"] = fila.NroCp,
                    ["NroFinalRango"] = N(Txt(c, "nrofinalrango")),
                    ["TipoDocIdentidad"] = N(Txt(c, "tipodocidentidad")),
                    ["NroDocProveedor"] = fila.NroDocProveedor,
                    ["RazonSocialProveedor"] = fila.RazonSocialProveedor,
                    ["BiGravadaDg"] = biDg, ["IgvDg"] = igDg,
                    ["BiGravadaDgng"] = biDgng, ["IgvDgng"] = igDgng,
                    ["BiGravadaDng"] = biDng, ["IgvDng"] = igDng,
                    ["ValorAdqNg"] = adqNg, ["Isc"] = isc, ["Icbper"] = icb, ["OtrosTributos"] = otros,
                    ["TotalCp"] = fila.TotalCp,
                    ["Moneda"] = fila.Moneda,
                    ["TipoCambio"] = fila.TipoCambio,
                    ["FechaEmisionDocModificado"] = Fec(c, "fechaemisiondocmodificado"),
                    ["TipoCpModificado"] = N(Txt(c, "tipocpmodificado")),
                    ["SerieCpModificado"] = N(Txt(c, "seriecpmodificado")),
                    ["CodDamDsi"] = N(Txt(c, "coddamodsi")),
                    ["NroCpModificado"] = N(Txt(c, "nrocpmodificado")),
                    ["ClasifBienesServicios"] = N(Txt(c, "clasifdebssysss")),
                    ["IdProyectoOperadores"] = N(Txt(c, "idproyectooperadores")),
                    ["PorcParticipacion"] = DecN(c, "porcpart"),
                    ["Imb"] = N(Txt(c, "imb")),
                    ["CarOrigen"] = N(Txt(c, "carorigindeoi")),
                    ["Detraccion"] = N(Txt(c, "detraccion")),
                    ["TipoNota"] = N(Txt(c, "tipodenota")),
                    ["EstadoComprobante"] = N(Txt(c, "estcomp")),
                    ["Incal"] = N(Txt(c, "incal")),
                    ["ArchivoOrigen"] = N(archivo),
                    ["UsuarioCarga"] = usuario
                };
            }

            registros.Add(reg);
        }

        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);

        // Control de duplicados contra la base (misma empresa compradora + CAR SUNAT).
        var existentes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var grupo in registros.Where(r => r.Fila.Estado == "NUEVO").GroupBy(r => r.Ruc))
        {
            foreach (var lote in grupo.Select(r => r.CarSunat).Chunk(1000))
            {
                var encontrados = await connection.QueryAsync<string>(_sqlCommandFactory.Create(
                    "SELECT CarSunat FROM dbo.CxpDocumentos WHERE RucComprador = @Ruc AND CarSunat IN @Cars;",
                    new { Ruc = grupo.Key, Cars = lote }, CommandType.Text, cancellationToken));
                foreach (var e in encontrados)
                {
                    existentes.Add($"{grupo.Key}|{e}");
                }
            }
        }

        foreach (var r in registros.Where(r => r.Fila.Estado == "NUEVO" && existentes.Contains($"{r.Ruc}|{r.CarSunat}")))
        {
            r.Fila.Estado = "YA_EXISTE";
            r.Fila.Motivo = "Ya fue cargado anteriormente.";
        }

        var validos = registros.Where(r => r.Fila.Estado != "INVALIDO").Select(r => r.Fila).ToList();
        var response = new CxpCargaResponseDto
        {
            SoloAnalizar = request.SoloAnalizar,
            TotalFilas = registros.Count,
            Nuevos = registros.Count(r => r.Fila.Estado == "NUEVO"),
            YaExisten = registros.Count(r => r.Fila.Estado == "YA_EXISTE"),
            RepetidosEnArchivo = registros.Count(r => r.Fila.Estado == "REPETIDO_EN_ARCHIVO"),
            Invalidos = registros.Count(r => r.Fila.Estado == "INVALIDO"),
            ConAdvertencia = registros.Count(r => !string.IsNullOrEmpty(r.Fila.Advertencia)),
            Periodos = registros.Select(r => r.P.TryGetValue("Periodo", out var p) ? p as string : null)
                .Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p!).Distinct().OrderBy(p => p).ToList(),
            RucsComprador = registros.Select(r => r.Ruc).Where(r => r.Length > 0).Distinct().OrderBy(r => r).ToList(),
            Totales = validos.Where(f => f.Estado != "REPETIDO_EN_ARCHIVO")
                .GroupBy(f => (Ruc: f.RucComprador ?? string.Empty, Mon: f.Moneda ?? string.Empty))
                .Select(g => new CxpCargaTotalDto { RucComprador = g.Key.Ruc, Moneda = g.Key.Mon, Comprobantes = g.Count(), Total = g.Sum(f => f.TotalCp) })
                .OrderBy(t => t.RucComprador).ThenBy(t => t.Moneda).ToList(),
            Filas = registros.Select(r => r.Fila).ToList()
        };

        if (!request.SoloAnalizar && response.Nuevos > 0)
        {
            const string insertSql = @"
INSERT INTO dbo.CxpDocumentos
(CarSunat, RucComprador, RazonSocialComprador, Periodo, FechaEmision, FechaVencimiento, TipoCp, SerieCp, AnioDua, NroCp, NroFinalRango,
 TipoDocIdentidad, NroDocProveedor, RazonSocialProveedor, BiGravadaDg, IgvDg, BiGravadaDgng, IgvDgng, BiGravadaDng, IgvDng,
 ValorAdqNg, Isc, Icbper, OtrosTributos, TotalCp, Moneda, TipoCambio, FechaEmisionDocModificado, TipoCpModificado, SerieCpModificado,
 CodDamDsi, NroCpModificado, ClasifBienesServicios, IdProyectoOperadores, PorcParticipacion, Imb, CarOrigen, Detraccion, TipoNota,
 EstadoComprobante, Incal, ArchivoOrigen, UsuarioCarga)
SELECT @CarSunat, @RucComprador, @RazonSocialComprador, @Periodo, @FechaEmision, @FechaVencimiento, @TipoCp, @SerieCp, @AnioDua, @NroCp, @NroFinalRango,
 @TipoDocIdentidad, @NroDocProveedor, @RazonSocialProveedor, @BiGravadaDg, @IgvDg, @BiGravadaDgng, @IgvDgng, @BiGravadaDng, @IgvDng,
 @ValorAdqNg, @Isc, @Icbper, @OtrosTributos, @TotalCp, @Moneda, @TipoCambio, @FechaEmisionDocModificado, @TipoCpModificado, @SerieCpModificado,
 @CodDamDsi, @NroCpModificado, @ClasifBienesServicios, @IdProyectoOperadores, @PorcParticipacion, @Imb, @CarOrigen, @Detraccion, @TipoNota,
 @EstadoComprobante, @Incal, @ArchivoOrigen, @UsuarioCarga
WHERE NOT EXISTS (SELECT 1 FROM dbo.CxpDocumentos WHERE RucComprador = @RucComprador AND CarSunat = @CarSunat);";

            await using var tx = await connection.BeginTransactionAsync(cancellationToken);
            var insertados = 0;
            foreach (var r in registros.Where(r => r.Fila.Estado == "NUEVO"))
            {
                insertados += await connection.ExecuteAsync(new CommandDefinition(insertSql, new DynamicParameters(r.P), tx, cancellationToken: cancellationToken));
            }

            await tx.CommitAsync(cancellationToken);
            response.Insertados = insertados;
            response.Grabado = true;
            response.YaExisten += response.Nuevos - insertados;
            response.Nuevos = insertados;
        }

        response.Mensaje = request.SoloAnalizar
            ? $"Analisis: {response.Nuevos} nuevo(s), {response.YaExisten} ya existente(s), {response.RepetidosEnArchivo} repetido(s) en el archivo, {response.Invalidos} invalido(s), {response.ConAdvertencia} con advertencia. No se grabo nada."
            : $"Carga: {response.Insertados} compra(s) insertada(s). {response.YaExisten} omitida(s) por ya existir, {response.RepetidosEnArchivo} repetida(s) en el archivo, {response.Invalidos} invalida(s).";
        return response;
    }

    public async Task<CxpResumenDto> ObtenerResumenAsync(int anio, CancellationToken cancellationToken = default)
    {
        if (anio < 2000 || anio > 2100)
        {
            throw new ArgumentException("El año no es valido.");
        }

        var prefijo = anio.ToString(CultureInfo.InvariantCulture) + "%";

        // Moneda real sin convertir. TotalSoles = TC del registro, en columna aparte; null si algun registro no trae tipo de cambio.
        var sqlMeses = $@"
SELECT d.Periodo, ISNULL(d.Moneda, '') AS Moneda, {EmpresaExpr} AS Empresa, COUNT(*) AS Comprobantes,
       {SumBase} AS BaseGravada, SUM(d.ValorAdqNg) AS NoGravado, {SumIgv} AS Igv, SUM(d.TotalCp) AS Total,
       {SumSoles} AS TotalSoles
FROM dbo.CxpDocumentos d {EmpresaJoin}
WHERE d.IdActivo = 1 AND d.Periodo LIKE @Prefijo
GROUP BY d.Periodo, ISNULL(d.Moneda, ''), {EmpresaExpr}
ORDER BY d.Periodo, ISNULL(d.Moneda, '');";

        var sqlProveedores = $@"
SELECT d.Periodo, ISNULL(d.NroDocProveedor, '') AS NroDocProveedor, MAX(d.RazonSocialProveedor) AS RazonSocialProveedor,
       ISNULL(d.Moneda, '') AS Moneda, {EmpresaExpr} AS Empresa, COUNT(*) AS Comprobantes,
       {SumBase} AS BaseGravada, SUM(d.ValorAdqNg) AS NoGravado, {SumIgv} AS Igv, SUM(d.TotalCp) AS Total,
       {SumSoles} AS TotalSoles
FROM dbo.CxpDocumentos d {EmpresaJoin}
WHERE d.IdActivo = 1 AND d.Periodo LIKE @Prefijo
GROUP BY d.Periodo, ISNULL(d.NroDocProveedor, ''), ISNULL(d.Moneda, ''), {EmpresaExpr}
ORDER BY d.Periodo, SUM(d.TotalCp) DESC;";

        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        var p = new { Prefijo = prefijo };
        var meses = (await connection.QueryAsync<CxpResumenMesDto>(_sqlCommandFactory.Create(sqlMeses, p, CommandType.Text, cancellationToken))).ToList();
        var provs = (await connection.QueryAsync<CxpResumenProveedorDto>(_sqlCommandFactory.Create(sqlProveedores, p, CommandType.Text, cancellationToken))).ToList();
        var ultima = await connection.ExecuteScalarAsync<DateTime?>(_sqlCommandFactory.Create(
            "SELECT MAX(FechaCarga) FROM dbo.CxpDocumentos WHERE IdActivo = 1 AND Periodo LIKE @Prefijo;", p, CommandType.Text, cancellationToken));

        foreach (var m in meses.Cast<CxpResumenMontosDto>().Concat(provs))
        {
            m.Otros = m.Total - m.BaseGravada - m.NoGravado - m.Igv;
        }

        return new CxpResumenDto { Anio = anio, UltimaCarga = ultima, Meses = meses, Proveedores = provs };
    }

    public async Task<List<CxpDocumentoDetalleDto>> ListarDetallePeriodoAsync(string periodo, CancellationToken cancellationToken = default)
    {
        var per = (periodo ?? string.Empty).Trim();
        if (per.Length != 6 || !per.All(char.IsDigit))
        {
            throw new ArgumentException("El periodo debe tener el formato yyyyMM (p. ej. 202610).");
        }

        var sql = $@"
SELECT d.CarSunat, d.Periodo, {EmpresaExpr} AS Empresa, d.RucComprador, d.FechaEmision, d.FechaVencimiento, d.TipoCp, d.SerieCp, d.NroCp,
       d.NroDocProveedor, d.RazonSocialProveedor,
       (d.BiGravadaDg + d.BiGravadaDgng + d.BiGravadaDng) AS BaseGravada, d.ValorAdqNg AS NoGravado,
       (d.IgvDg + d.IgvDgng + d.IgvDng) AS Igv, d.TotalCp AS Total, d.Moneda, d.TipoCambio,
       CASE WHEN d.Moneda = 'PEN' THEN d.TotalCp WHEN d.TipoCambio > 0 THEN d.TotalCp * d.TipoCambio END AS TotalSoles,
       d.EstadoComprobante, d.ArchivoOrigen, d.FechaCarga,
       d.Declarada, d.PeriodoDeclaracion, d.FechaDeclaracion, d.UsuarioDeclaracion
FROM dbo.CxpDocumentos d {EmpresaJoin}
WHERE d.IdActivo = 1 AND d.Periodo = @Periodo
ORDER BY d.FechaEmision, d.SerieCp, d.NroCp;";

        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        var rows = (await connection.QueryAsync<CxpDocumentoDetalleDto>(
            _sqlCommandFactory.Create(sql, new { Periodo = per }, CommandType.Text, cancellationToken))).ToList();
        foreach (var r in rows)
        {
            r.Otros = r.Total - r.BaseGravada - r.NoGravado - r.Igv;
        }

        return rows;
    }

    public async Task<CxpDeclaracionResultadoDto> MarcarDeclaracionAsync(CxpDeclaracionRequestDto request, string usuario, CancellationToken cancellationToken = default)
    {
        var docs = (request.Documentos ?? new())
            .Where(d => !string.IsNullOrWhiteSpace(d.RucComprador) && !string.IsNullOrWhiteSpace(d.CarSunat))
            .GroupBy(d => (d.RucComprador.Trim(), d.CarSunat.Trim()))
            .Select(g => g.Key)
            .ToList();
        if (docs.Count == 0) throw new ArgumentException("Seleccione al menos un documento.");
        if (docs.Count > 5000) throw new ArgumentException("Maximo 5000 documentos por operacion.");

        string? periodoDecl = null;
        if (request.Declarada)
        {
            periodoDecl = (request.PeriodoDeclaracion ?? string.Empty).Trim();
            if (periodoDecl.Length != 6 || !periodoDecl.All(char.IsDigit) || int.Parse(periodoDecl[4..], CultureInfo.InvariantCulture) is < 1 or > 12)
            {
                throw new ArgumentException("Indique el periodo de la declaracion (mes y año, formato yyyyMM).");
            }
        }

        var cambios = new List<AuditoriaCambioDto>();
        var actualizados = 0;
        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var tx = await connection.BeginTransactionAsync(cancellationToken);
        try
        {
            foreach (var (ruc, car) in docs)
            {
                // Valor anterior (para auditar y para no tocar lo que ya esta igual).
                var previoFila = (await connection.QueryAsync<(bool Declarada, string? PeriodoDeclaracion)>(new CommandDefinition(
                    "SELECT Declarada, PeriodoDeclaracion FROM dbo.CxpDocumentos WITH (UPDLOCK) WHERE IdActivo = 1 AND RucComprador = @Ruc AND CarSunat = @Car;",
                    new { Ruc = ruc, Car = car }, tx, cancellationToken: cancellationToken))).ToList();
                if (previoFila.Count == 0) continue; // no existe o esta inactivo
                var previo = previoFila[0];
                if (previo.Declarada == request.Declarada && (!request.Declarada || previo.PeriodoDeclaracion == periodoDecl)) continue;

                actualizados += await connection.ExecuteAsync(new CommandDefinition(
                    @"UPDATE dbo.CxpDocumentos
                      SET Declarada = @Declarada, PeriodoDeclaracion = @Periodo,
                          FechaDeclaracion = CASE WHEN @Declarada = 1 THEN SYSDATETIME() END,
                          UsuarioDeclaracion = CASE WHEN @Declarada = 1 THEN @Usuario END
                      WHERE IdActivo = 1 AND RucComprador = @Ruc AND CarSunat = @Car;",
                    new { Declarada = request.Declarada, Periodo = periodoDecl, Usuario = usuario, Ruc = ruc, Car = car }, tx, cancellationToken: cancellationToken));

                var id = $"{ruc}|{car}";
                cambios.Add(new AuditoriaCambioDto
                {
                    Modulo = "FINANZAS", Entidad = "CxpDocumentos", IdRegistro = id, Accion = "UPDATE", Seccion = "DECLARACION_SUNAT", Campo = "Declarada",
                    ValorAnterior = previo.Declarada ? "1" : "0", ValorNuevo = request.Declarada ? "1" : "0", UsuarioAccion = usuario
                });
                if (previo.PeriodoDeclaracion != periodoDecl)
                {
                    cambios.Add(new AuditoriaCambioDto
                    {
                        Modulo = "FINANZAS", Entidad = "CxpDocumentos", IdRegistro = id, Accion = "UPDATE", Seccion = "DECLARACION_SUNAT", Campo = "PeriodoDeclaracion",
                        ValorAnterior = previo.PeriodoDeclaracion, ValorNuevo = periodoDecl, UsuarioAccion = usuario
                    });
                }
            }

            await tx.CommitAsync(cancellationToken);
        }
        catch
        {
            await tx.RollbackAsync(CancellationToken.None);
            throw;
        }

        if (cambios.Count > 0) await _auditoria.RegistrarLoteAsync(cambios, cancellationToken);

        return new CxpDeclaracionResultadoDto
        {
            Solicitados = docs.Count,
            Actualizados = actualizados,
            SinCambio = docs.Count - actualizados,
            Mensaje = request.Declarada
                ? $"{actualizados} documento(s) marcado(s) como declarado(s) en {periodoDecl![4..]}-{periodoDecl[..4]}. {docs.Count - actualizados} sin cambio."
                : $"{actualizados} documento(s) marcado(s) como pendiente(s) de declarar. {docs.Count - actualizados} sin cambio."
        };
    }

    private const string SumBase = "SUM(d.BiGravadaDg + d.BiGravadaDgng + d.BiGravadaDng)";
    private const string SumIgv = "SUM(d.IgvDg + d.IgvDgng + d.IgvDng)";

    private const string SolesFila = "CASE WHEN d.Moneda = 'PEN' THEN d.TotalCp WHEN d.TipoCambio > 0 THEN d.TotalCp * d.TipoCambio END";
    private const string SumSoles = "CASE WHEN COUNT(*) = COUNT(" + SolesFila + ") THEN SUM(" + SolesFila + ") END";

    /// <summary>Empresa = RUC comprador del SIRE; nombre de Constante EMPRESA_cj (Adicional = RUC) o la razon social mas reciente.</summary>
    private const string EmpresaJoin = @"OUTER APPLY (
    SELECT COALESCE(
        (SELECT TOP (1) NULLIF(LTRIM(RTRIM(c.ValorIni)), '') FROM dbo.Constante c
          WHERE c.Campo = 'EMPRESA_cj' AND LTRIM(RTRIM(c.Adicional)) = LTRIM(RTRIM(d.RucComprador)) ORDER BY c.Correlativo),
        (SELECT TOP (1) NULLIF(LTRIM(RTRIM(x.RazonSocialComprador)), '') FROM dbo.CxpDocumentos x
          WHERE x.RucComprador = d.RucComprador AND NULLIF(LTRIM(RTRIM(x.RazonSocialComprador)), '') IS NOT NULL ORDER BY x.FechaCarga DESC, x.IdDocumento DESC),
        LTRIM(RTRIM(d.RucComprador))) AS Empresa) ce";

    private const string EmpresaExpr = "ISNULL(NULLIF(ce.Empresa, ''), 'SIN CLASIFICAR')";

    private static string? Advertencias(CxpCargaFilaDto fila, string lineaTexto, string vencimientoTxt, decimal sumaComponentes)
    {
        var lista = new List<string>();
        if (Math.Abs(fila.TotalCp - sumaComponentes) > ToleranciaDescuadre)
        {
            lista.Add($"Total {fila.TotalCp:0.00} no cuadra con la suma de sus componentes {sumaComponentes:0.00}.");
        }

        if (vencimientoTxt.StartsWith("01/01/0001", StringComparison.Ordinal))
        {
            lista.Add("Fecha de vencimiento 01/01/0001 (se guarda vacia).");
        }

        if (lineaTexto.Contains('&', StringComparison.Ordinal) && lineaTexto.Contains(';', StringComparison.Ordinal) && WebUtility.HtmlDecode(lineaTexto) != lineaTexto)
        {
            lista.Add("Texto con entidades HTML (se decodifica).");
        }

        if (lineaTexto.Contains('Ã', StringComparison.Ordinal))
        {
            lista.Add("Posible texto con caracteres mal codificados (Ã).");
        }

        if (!string.Equals(fila.Moneda, "PEN", StringComparison.OrdinalIgnoreCase) && (fila.TipoCambio is null || fila.TipoCambio <= 0))
        {
            lista.Add("Moneda extranjera sin tipo de cambio.");
        }

        if (fila.CarSunat.Length == 27 && !string.IsNullOrEmpty(fila.NroDocProveedor) && fila.NroDocProveedor.Length == 11
            && !fila.CarSunat.StartsWith(fila.NroDocProveedor, StringComparison.Ordinal))
        {
            lista.Add("El CAR SUNAT no empieza con el RUC del proveedor.");
        }

        return lista.Count == 0 ? null : string.Join(" ", lista);
    }

    /// <summary>Quita espacios y corrige entidades HTML (&amp;amp;) y la Ñ mal codificada que a veces trae SUNAT.</summary>
    private static string Limpiar(string valor)
    {
        var t = valor.Trim();
        if (t.Length == 0)
        {
            return t;
        }

        t = WebUtility.HtmlDecode(t).Replace("Ã\u0091", "Ñ", StringComparison.Ordinal);
        return t.Trim();
    }

    private static string NormalizarEncabezado(string value)
    {
        var sb = new StringBuilder();
        foreach (var ch in value.Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            if (char.IsLetterOrDigit(ch))
            {
                sb.Append(char.ToLowerInvariant(ch));
            }
        }

        return sb.ToString();
    }
}
