using System.Data;
using System.Text.Json;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;

namespace CjERP.Infrastructure.Services;

/// <summary>
/// Ventas SUNAT: carga del Registro de Ventas (Excel) y validación de IdCliente (dbo.Cliente por nombre). IdEmpresa queda pendiente de regla.
/// </summary>
public sealed class VentasSunatService : IVentasSunatService
{
    private readonly ISqlCommandFactory _sql;

    public VentasSunatService(ISqlCommandFactory sql)
    {
        _sql = sql;
    }

    public async Task<VentasSunatCargaResultDto> CargarAsync(
        IReadOnlyCollection<VentasSunatFilaDto> datos,
        string? usuario,
        CancellationToken cancellationToken = default)
    {
        if (datos is null || datos.Count == 0)
        {
            throw new InvalidOperationException("Debe enviar al menos un registro para cargar.");
        }

        if (datos.Any(d => string.IsNullOrWhiteSpace(d.RucEmisor) || string.IsNullOrWhiteSpace(d.TipoCp)
                           || string.IsNullOrWhiteSpace(d.Serie) || string.IsNullOrWhiteSpace(d.NroCp) || d.FechaEmision is null))
        {
            throw new InvalidOperationException("Todas las filas deben tener RUC, tipo de comprobante, serie, número y fecha de emisión.");
        }

        // La carga es por periodo (año-mes) y por RUC emisor: el SP reemplaza todo lo cargado antes de ese periodo.
        var periodos = datos.Select(d => (d.Periodo ?? string.Empty).Trim()).Distinct().ToList();
        if (periodos.Count != 1 || !System.Text.RegularExpressions.Regex.IsMatch(periodos[0], @"^\d{4}(0[1-9]|1[0-2])$"))
        {
            throw new InvalidOperationException("El archivo debe contener un único periodo (AAAAMM) válido.");
        }

        if (datos.Select(d => d.RucEmisor!.Trim()).Distinct().Count() != 1)
        {
            throw new InvalidOperationException("El archivo debe contener un único RUC emisor.");
        }

        var json = JsonSerializer.Serialize(datos, new JsonSerializerOptions(JsonSerializerDefaults.Web));

        await using var connection = _sql.CreateConnection();
        var result = await connection.QuerySingleAsync<VentasSunatCargaResultDto>(
            _sql.Create(
                "dbo.sp_VentasSunat_Cargar",
                new { Datos = json, Lote = Guid.NewGuid(), Usuario = usuario },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
        return result;
    }

    public async Task<IReadOnlyList<VentasSunatPeriodoDto>> ListarPeriodosAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        var periodos = await connection.QueryAsync<VentasSunatPeriodoDto>(
            _sql.Create("dbo.sp_VentasSunat_ListarPeriodos", null, CommandType.StoredProcedure, cancellationToken, commandTimeout: 60));
        return periodos.ToList();
    }

    public async Task<VentasSunatHistorialDto> ConsultarPeriodoAsync(string periodo, string rucEmisor, CancellationToken cancellationToken = default)
    {
        periodo = (periodo ?? string.Empty).Trim();
        rucEmisor = (rucEmisor ?? string.Empty).Trim();
        if (!System.Text.RegularExpressions.Regex.IsMatch(periodo, @"^\d{4}(0[1-9]|1[0-2])$"))
        {
            throw new InvalidOperationException("El periodo debe tener formato AAAAMM.");
        }

        if (rucEmisor.Length == 0)
        {
            throw new InvalidOperationException("Debe indicar el RUC emisor.");
        }

        await using var connection = _sql.CreateConnection();
        var resumen = await connection.QuerySingleAsync<VentasSunatHistorialDto>(
            _sql.Create(
                "dbo.sp_VentasSunat_ConsultarPeriodo",
                new { Periodo = periodo, RucEmisor = rucEmisor },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 60));

        resumen.Existe = resumen.Cantidad > 0 && resumen.Lote.HasValue;
        if (!resumen.Existe)
        {
            return resumen;
        }

        var registros = await connection.QueryAsync<VentasSunatRegistroDto>(
            _sql.Create("dbo.sp_VentasSunat_Listar", new { Lote = resumen.Lote }, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120));
        resumen.Registros = registros.ToList();
        return resumen;
    }

    public async Task<IReadOnlyList<VentasSunatRegistroDto>> ConsultarAnioAsync(string anio, CancellationToken cancellationToken = default)
    {
        anio = (anio ?? string.Empty).Trim();
        if (!System.Text.RegularExpressions.Regex.IsMatch(anio, @"^\d{4}$"))
        {
            throw new InvalidOperationException("El anio debe tener formato AAAA.");
        }

        // Notas de crédito (TipoCp 07) siempre restan: se fuerzan a negativo aunque el SIRE las entregue en positivo (las notas de débito 08 suman).
        // Importes TAL COMO vienen del SIRE: la propuesta RVIE ya los trae en soles aunque Moneda sea USD (p. ej. 3,358.00 con TC 3.358 = US$ 1,000). NO se multiplican otra vez por TipoCambio.
        // Ventas del reporte Ventas vs Gastos: salen de dbo.CxcDocumentos (propuesta RVIE que descarga el job SIRE diario),
        // ya no de dbo.VentasSunat (carga manual de Excel). Se devuelven con las mismas columnas que sp_VentasSunat_ListarAnio.
        // Empresa = Constante EMPRESA_cj por RUC emisor (misma regla del resumen de ventas de rptsunat); IdCliente/NombreCliente = dbo.Cliente por NroDocumento.
        const string sql = @"
SELECT d.IdDocumento AS IdVentaSunat,
       d.RucEmisor, d.RazonSocialEmisor, d.Periodo, d.CarSunat, d.FechaEmision, d.FechaVencimiento AS FechaVcto,
       d.TipoCp, d.SerieCp AS Serie, d.NroCp, d.NroFinalRango AS NroFinal, d.TipoDocIdentidad, d.NroDocIdentidad,
       d.RazonSocialCliente AS RazonSocial, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.ValorFacturadoExportacion) ELSE d.ValorFacturadoExportacion END, 2) AS ValorFacturadoExportacion, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.BiGravada) ELSE d.BiGravada END, 2) AS BiGravada, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.DsctoBi) ELSE d.DsctoBi END, 2) AS DsctoBi, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.Igv) ELSE d.Igv END, 2) AS Igv, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.DsctoIgv) ELSE d.DsctoIgv END, 2) AS DsctoIgv,
       ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.MtoExonerado) ELSE d.MtoExonerado END, 2) AS MtoExonerado, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.MtoInafecto) ELSE d.MtoInafecto END, 2) AS MtoInafecto, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.Isc) ELSE d.Isc END, 2) AS Isc, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.BiGravIvap) ELSE d.BiGravIvap END, 2) AS BiGravIvap, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.Ivap) ELSE d.Ivap END, 2) AS Ivap, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.Icbper) ELSE d.Icbper END, 2) AS Icbper, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.OtrosTributos) ELSE d.OtrosTributos END, 2) AS OtrosTributos, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.TotalCp) ELSE d.TotalCp END, 2) AS TotalCp,
       d.Moneda, d.TipoCambio, d.FechaEmisionDocModificado AS FecEmisionDocMod, d.TipoCpModificado AS TipoCpMod,
       d.SerieCpModificado AS SerieCpMod, d.NroCpModificado AS NroCpMod, d.IdProyectoOperadores, d.TipoNota,
       d.EstadoComprobante AS EstComp, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.ValorFobEmbarcado) ELSE d.ValorFobEmbarcado END, 2) AS ValorFobEmbarcado, ROUND(CASE WHEN d.TipoCp = '07' THEN -ABS(d.ValorOpGratuitas) ELSE d.ValorOpGratuitas END, 2) AS ValorOpGratuitas, d.TipoOperacion, d.DamCp, d.Clu,
       CAST(NULL AS INT) AS IdEmpresa, cli.IdCliente, emp.Empresa, cli.NombreCliente
FROM dbo.CxcDocumentos d
OUTER APPLY (SELECT TOP (1) c.IdCliente, c.NombreCliente FROM dbo.Cliente c
              WHERE LTRIM(RTRIM(c.NroDocumento)) = LTRIM(RTRIM(d.NroDocIdentidad)) ORDER BY c.IdCliente) cli
OUTER APPLY (SELECT COALESCE(
        (SELECT TOP (1) NULLIF(LTRIM(RTRIM(k.ValorIni)), '') FROM dbo.Constante k
          WHERE k.Campo = 'EMPRESA_cj' AND LTRIM(RTRIM(k.Adicional)) = LTRIM(RTRIM(d.RucEmisor)) ORDER BY k.Correlativo),
        (SELECT TOP (1) NULLIF(LTRIM(RTRIM(x.RazonSocialEmisor)), '') FROM dbo.CxcDocumentos x
          WHERE x.RucEmisor = d.RucEmisor AND NULLIF(LTRIM(RTRIM(x.RazonSocialEmisor)), '') IS NOT NULL ORDER BY x.FechaCarga DESC, x.IdDocumento DESC),
        LTRIM(RTRIM(d.RucEmisor))) AS Empresa) emp
WHERE d.IdActivo = 1 AND d.Periodo LIKE @Prefijo
ORDER BY d.Periodo, d.IdDocumento;";

        await using var connection = _sql.CreateConnection();
        var registros = await connection.QueryAsync<VentasSunatRegistroDto>(
            _sql.Create(sql, new { Prefijo = anio + "%" }, CommandType.Text, cancellationToken, commandTimeout: 120));
        return registros.ToList();
    }

    // PV: dbo.Cliente.NroDocumento (ya lo usa la validacion de ventas para asignar IdCliente).
    public async Task<IReadOnlyList<VentasSunatClienteDto>> ListarClientesAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        var clientes = await connection.QueryAsync<VentasSunatClienteDto>(
            _sql.Create("SELECT IdCliente, NroDocumento, NombreCliente FROM dbo.Cliente", null, CommandType.Text, cancellationToken, commandTimeout: 60));
        return clientes.ToList();
    }

    public async Task<VentasSunatValidacionResultDto> ValidarAsync(Guid lote, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();

        var resumen = await connection.QuerySingleAsync<VentasSunatValidacionResumenDto>(
            _sql.Create(
                "dbo.sp_VentasSunat_Validar",
                new { Lote = lote },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));

        var registros = await connection.QueryAsync<VentasSunatRegistroDto>(
            _sql.Create("dbo.sp_VentasSunat_Listar", new { Lote = lote }, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120));

        var lista = registros.ToList();
        await AsignarEmpresaAsync(connection, lote, lista, cancellationToken);

        return new VentasSunatValidacionResultDto { Resumen = resumen, Registros = lista };
    }

    /// <summary>
    /// Empresa del lote por RUC emisor: VentasSunat.RucEmisor se compara con Constante.Adicional del campo EMPRESA_cj;
    /// su Correlativo es el IdEmpresa y su ValorIni el nombre de la Empresa. Ambos se graban en dbo.VentasSunat (IdEmpresa, Empresa).
    /// Un RUC emisor que no esté en EMPRESA_cj deja IdEmpresa y Empresa en NULL.
    /// </summary>
    private async Task AsignarEmpresaAsync(System.Data.IDbConnection connection, Guid lote, List<VentasSunatRegistroDto> registros, CancellationToken cancellationToken)
    {
        if (registros.Count == 0)
        {
            return;
        }

        var rucEmisor = registros.Select(x => (x.RucEmisor ?? string.Empty).Trim()).FirstOrDefault(x => x.Length > 0) ?? string.Empty;
        var (idEmpresa, empresa) = await ResolverEmpresaPorEmisorAsync(connection, rucEmisor, cancellationToken);

        foreach (var registro in registros)
        {
            registro.IdEmpresa = idEmpresa;
            registro.Empresa = empresa;
        }

        await connection.ExecuteAsync(
            _sql.Create(
                "dbo.sp_VentasSunat_AsignarEmpresa",
                new { Lote = lote, IdEmpresa = idEmpresa, Empresa = empresa },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
    }

    private async Task<(int? IdEmpresa, string? Empresa)> ResolverEmpresaPorEmisorAsync(System.Data.IDbConnection connection, string rucEmisor, CancellationToken cancellationToken)
    {
        if (rucEmisor.Length == 0)
        {
            return (null, null);
        }

        var filas = await connection.QueryAsync(
            _sql.Create("dbo.sp_Constante_ListarPorCampo", new { Campo = "EMPRESA_cj" }, CommandType.StoredProcedure, cancellationToken, commandTimeout: 30));

        foreach (var fila in filas)
        {
            var datos = (IDictionary<string, object?>)fila;
            if (!string.Equals(Texto(datos, "Adicional"), rucEmisor, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var id = int.TryParse(Texto(datos, "Correlativo"), System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out var n) ? n : (int?)null;
            var nombre = Texto(datos, "ValorIni");
            return (id, nombre.Length > 0 ? nombre : null);
        }

        return (null, null);
    }

    private static string Texto(IDictionary<string, object?> datos, string columna)
    {
        foreach (var par in datos)
        {
            if (string.Equals(par.Key, columna, StringComparison.OrdinalIgnoreCase))
            {
                return Convert.ToString(par.Value, System.Globalization.CultureInfo.InvariantCulture)?.Trim() ?? string.Empty;
            }
        }

        return string.Empty;
    }
}
