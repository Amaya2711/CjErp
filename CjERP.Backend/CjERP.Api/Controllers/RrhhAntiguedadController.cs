using System.Data;
using Dapper;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace CjERP.Api.Controllers;

/// <summary>
/// Reporte de antigüedad, hitos (variables) y saldo de vacaciones.
/// Toda la información sale de dbo.sp_RRHH_Antiguedad_Consultar / _Historial
/// (script Database/Recursoshumanos/12_Antiguedad_StoredProcedures.sql).
/// </summary>
[ApiController]
[Route("api/recursoshumanos/antiguedad")]
[Authorize]
public class RrhhAntiguedadController : ControllerBase
{
    private readonly IConfiguration _configuration;

    public RrhhAntiguedadController(IConfiguration configuration)
    {
        _configuration = configuration;
    }

    [HttpGet]
    public async Task<IActionResult> Listar(
        [FromQuery] string? hitos,
        [FromQuery] int? diasAnticipacion,
        CancellationToken cancellationToken = default)
    {
        var hitosNormalizados = NormalizarHitos(hitos);
        if (hitosNormalizados is null)
        {
            return BadRequest(new { success = false, message = "Hitos invalidos. Use años separados por coma, por ejemplo: 1,3,5." });
        }

        var dias = Math.Clamp(diasAnticipacion ?? 90, 0, 3650);

        var connectionString = _configuration.GetConnectionString("DefaultConnection");
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            return StatusCode(StatusCodes.Status500InternalServerError, new { success = false, message = "La cadena de conexion no esta configurada." });
        }

        try
        {
            await using var connection = new SqlConnection(connectionString);
            var rows = await connection.QueryAsync(
                new CommandDefinition(
                    "dbo.sp_RRHH_Antiguedad_Consultar",
                    new { Hitos = hitosNormalizados, DiasAnticipacion = dias, IdEmpleado = (int?)null },
                    commandType: CommandType.StoredProcedure,
                    commandTimeout: 60,
                    cancellationToken: cancellationToken));

            return Ok(new { success = true, message = "Antiguedad obtenida correctamente.", data = rows });
        }
        catch (SqlException ex)
        {
            return StatusCode(StatusCodes.Status500InternalServerError, new
            {
                success = false,
                message = "No se pudo consultar la antiguedad. Verifique que el script 12_Antiguedad_StoredProcedures.sql este ejecutado.",
                detail = ex.Message
            });
        }
    }

    [HttpGet("{idEmpleado:int}/historial")]
    public async Task<IActionResult> Historial(int idEmpleado, CancellationToken cancellationToken)
    {
        if (idEmpleado <= 0)
        {
            return BadRequest(new { success = false, message = "IdEmpleado es obligatorio." });
        }

        var connectionString = _configuration.GetConnectionString("DefaultConnection");
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            return StatusCode(StatusCodes.Status500InternalServerError, new { success = false, message = "La cadena de conexion no esta configurada." });
        }

        try
        {
            await using var connection = new SqlConnection(connectionString);
            using var multi = await connection.QueryMultipleAsync(
                new CommandDefinition(
                    "dbo.sp_RRHH_Antiguedad_Historial",
                    new { IdEmpleado = idEmpleado },
                    commandType: CommandType.StoredProcedure,
                    commandTimeout: 60,
                    cancellationToken: cancellationToken));

            var contratos = (await multi.ReadAsync()).ToList();
            var registros = (await multi.ReadAsync()).ToList();

            return Ok(new
            {
                success = true,
                message = "Historial obtenido correctamente.",
                data = new { contratos, registros }
            });
        }
        catch (SqlException ex)
        {
            return StatusCode(StatusCodes.Status500InternalServerError, new
            {
                success = false,
                message = "No se pudo consultar el historial.",
                detail = ex.Message
            });
        }
    }

    /// <summary>Devuelve "1,3,5" depurado (solo enteros 1..80, sin repetidos) o null si hay valores invalidos.</summary>
    private static string? NormalizarHitos(string? hitos)
    {
        if (string.IsNullOrWhiteSpace(hitos))
        {
            return "1,3,5";
        }

        var valores = new SortedSet<int>();
        foreach (var parte in hitos.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (!int.TryParse(parte, out var anios) || anios < 1 || anios > 80)
            {
                return null;
            }

            valores.Add(anios);
        }

        return valores.Count == 0 ? "1,3,5" : string.Join(',', valores);
    }
}
