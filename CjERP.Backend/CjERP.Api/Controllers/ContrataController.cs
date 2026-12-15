using System.Security.Claims;
using CjERP.Api.Services;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers;

/// <summary>
/// Contratas (personas, contratistas y registro mensual). Tablas propias (Database/Mantenimiento/12):
/// no usa Constante ni EmpleadoCj. Catálogos TIPO_DOC y CLIENTE_CJ: GET /api/lookup/constantes?campo=.
/// </summary>
[ApiController]
[Route("api/mantenimiento/contratas")]
[Authorize]
public class ContrataController : ControllerBase
{
    private readonly IContrataService _service;
    private readonly IEmpleadoDniService _dni;

    public ContrataController(IContrataService service, IEmpleadoDniService dni)
    {
        _service = service;
        _dni = dni;
    }

    // ---- DNI de la contrata (SharePoint APLICATIVOS EXTERNOS/DNI; ContrataPersona.DniImg) ----

    [HttpGet("personas/{id:int}/dni")]
    public Task<IActionResult> ObtenerDni(int id, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var e = await _dni.ObtenerAsync(id, ct, esContrata: true);
            return e is null
                ? NoEncontrado("la contrata")
                : Ok(new { success = true, data = new { e.IdEmpleado, e.TieneFrente, e.TieneReverso } });
        });

    public sealed class SubirDniRequest
    {
        public string Lado { get; set; } = string.Empty;
        public IFormFile? Archivo { get; set; }
    }

    [HttpPost("personas/{id:int}/dni")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(10_000_000)]
    public Task<IActionResult> SubirDni(int id, [FromForm] SubirDniRequest request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            if (request.Archivo is null) return BadRequest(new { success = false, message = "Debe adjuntar el archivo del DNI." });
            var e = await _dni.SubirAsync(id, request.Lado, request.Archivo, Usuario(), ct, esContrata: true);
            return Ok(new { success = true, message = "DNI cargado correctamente.", data = new { e.IdEmpleado, e.TieneFrente, e.TieneReverso } });
        });

    [HttpGet("personas/{id:int}/dni/archivo")]
    public Task<IActionResult> ArchivoDni(int id, [FromQuery] string lado, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var r = await _dni.DescargarAsync(id, lado, ct, esContrata: true);
            return r is null
                ? NotFound(new { success = false, message = "No hay imagen de DNI cargada para ese lado." })
                : File(r.Value.Contenido, r.Value.ContentType);
        });

    // ---- personas ----

    [HttpGet("personas")]
    public Task<IActionResult> ListarPersonas([FromQuery] bool soloActivas, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, message = "Contratas obtenidas correctamente.", data = await _service.ListarPersonasAsync(soloActivas, ct) }));

    [HttpGet("personas/{id:int}")]
    public Task<IActionResult> ObtenerPersona(int id, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var item = await _service.ObtenerPersonaAsync(id, ct);
            return item is null ? NoEncontrado("la contrata") : Ok(new { success = true, message = "Contrata obtenida correctamente.", data = item });
        });

    [HttpPost("personas")]
    public Task<IActionResult> CrearPersona([FromBody] ContrataPersonaGuardarDto request, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, message = "Contrata creada correctamente.", data = await _service.CrearPersonaAsync(request, Usuario(), ct) }));

    [HttpPut("personas/{id:int}")]
    public Task<IActionResult> ActualizarPersona(int id, [FromBody] ContrataPersonaGuardarDto request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var item = await _service.ActualizarPersonaAsync(id, request, Usuario(), ct);
            return item is null ? NoEncontrado("la contrata") : Ok(new { success = true, message = "Contrata actualizada correctamente.", data = item });
        });

    [HttpPost("personas/{id:int}/reactivar")]
    public Task<IActionResult> ReactivarPersona(int id, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var item = await _service.ReactivarPersonaAsync(id, Usuario(), ct);
            return item is null ? NoEncontrado("la contrata") : Ok(new { success = true, message = "Contrata reactivada correctamente.", data = item });
        });

    public sealed class AmpliarVigenciaRequest
    {
        public int Hasta { get; set; }
    }

    [HttpPost("personas/{id:int}/ampliar-vigencia")]
    public Task<IActionResult> AmpliarVigencia(int id, [FromBody] AmpliarVigenciaRequest request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var agregados = await _service.AmpliarVigenciaAsync(id, request.Hasta, Usuario(), ct);
            return Ok(new { success = true, message = $"Vigencia ampliada: se agregaron {agregados} mes(es).", data = new { agregados } });
        });

    [HttpDelete("personas/{id:int}")]
    public Task<IActionResult> DarBajaPersona(int id, CancellationToken ct) =>
        Ejecutar(async () => await _service.DarBajaPersonaAsync(id, Usuario(), ct)
            ? Ok(new { success = true, message = "Contrata dada de baja correctamente." })
            : NoEncontrado("la contrata"));

    // ---- contratistas ----

    [HttpGet("contratistas")]
    public Task<IActionResult> ListarContratistas([FromQuery] bool soloActivos, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, message = "Contratistas obtenidas correctamente.", data = await _service.ListarContratistasAsync(soloActivos, ct) }));

    [HttpPost("contratistas")]
    public Task<IActionResult> CrearContratista([FromBody] ContrataContratistaGuardarDto request, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, message = "Contratista creada correctamente.", data = await _service.CrearContratistaAsync(request, Usuario(), ct) }));

    [HttpPut("contratistas/{id:int}")]
    public Task<IActionResult> ActualizarContratista(int id, [FromBody] ContrataContratistaGuardarDto request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var item = await _service.ActualizarContratistaAsync(id, request, Usuario(), ct);
            return item is null ? NoEncontrado("la contratista") : Ok(new { success = true, message = "Contratista actualizada correctamente.", data = item });
        });

    [HttpDelete("contratistas/{id:int}")]
    public Task<IActionResult> DarBajaContratista(int id, CancellationToken ct) =>
        Ejecutar(async () => await _service.DarBajaContratistaAsync(id, Usuario(), ct)
            ? Ok(new { success = true, message = "Contratista dada de baja correctamente." })
            : NoEncontrado("la contratista"));

    // ---- registro mensual ----

    [HttpGet("periodos/{periodo:int}")]
    public Task<IActionResult> ListarPeriodo(int periodo, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, message = "Registro mensual obtenido correctamente.", data = await _service.ListarPeriodoAsync(periodo, ct) }));

    [HttpPut("periodos")]
    public Task<IActionResult> GuardarPeriodo([FromBody] ContrataPeriodoGuardarDto request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            await _service.GuardarPeriodoAsync(request, Usuario(), ct);
            return Ok(new { success = true, message = "Registro mensual guardado correctamente." });
        });

    [HttpDelete("periodos/{periodo:int}/{idContrata:int}")]
    public Task<IActionResult> QuitarDelPeriodo(int periodo, int idContrata, CancellationToken ct) =>
        Ejecutar(async () => await _service.QuitarDelPeriodoAsync(periodo, idContrata, Usuario(), ct)
            ? Ok(new { success = true, message = "Contrata quitada del periodo." })
            : NoEncontrado("el registro del periodo"));

    [HttpPost("periodos/{destino:int}/copiar-desde/{origen:int}")]
    public Task<IActionResult> CopiarPeriodo(int destino, int origen, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var copiados = await _service.CopiarPeriodoAsync(origen, destino, Usuario(), ct);
            return Ok(new { success = true, message = $"Se copiaron {copiados} contrata(s).", data = new { copiados } });
        });

    // ---- utilidades ----

    private async Task<IActionResult> Ejecutar(Func<Task<IActionResult>> accion)
    {
        try
        {
            return await accion();
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
    }

    private IActionResult NoEncontrado(string que) => NotFound(new { success = false, message = $"No se encontró {que} solicitada." });

    private string Usuario() =>
        User?.Identity?.Name ?? User?.FindFirstValue(ClaimTypes.Email) ?? User?.FindFirstValue(ClaimTypes.Name) ?? "SISTEMA";
}
