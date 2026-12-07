using System.Security.Claims;
using CjERP.Application.DTOs.Auth;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers
{
    [ApiController]
    [Route("api/auth")]
    [Authorize]
    public class AuthMeController : ControllerBase
    {
        private readonly CjERP.Application.Interfaces.Services.IAuthService _authService;

        public AuthMeController(CjERP.Application.Interfaces.Services.IAuthService authService)
        {
            _authService = authService;
        }

        [HttpGet("me")]
        public IActionResult Me()
        {
            var dto = new CurrentUserDto
            {
                IdUsuario = User.FindFirstValue("IdUsuario") ?? string.Empty,
                NombreEmpleado = User.FindFirstValue("NombreEmpleado"),
                Correo = User.FindFirstValue("Correo"),
                CodEmp = ParseNullableInt(User.FindFirstValue("CodEmp")),
                IdEmpleado = ParseNullableInt(User.FindFirstValue("IdEmpleado")),
                CodVal = ParseNullableInt(User.FindFirstValue("CodVal")),
                Cuadrilla = ParseNullableInt(User.FindFirstValue("Cuadrilla")),
                IdPerfil = ParseNullableInt(User.FindFirstValue("IdPerfil")),
                IdRol = ParseNullableInt(User.FindFirstValue("IdRol"))
            };

            return Ok(new
            {
                success = true,
                message = "Usuario autenticado.",
                data = dto
            });
        }

        /// <summary>Cambia la clave del usuario autenticado (el IdUsuario sale del token, nunca del cuerpo).</summary>
        [HttpPost("cambiar-clave")]
        public async Task<IActionResult> CambiarClave([FromBody] CambiarClaveRequest request, CancellationToken cancellationToken)
        {
            var idUsuario = User.FindFirstValue("IdUsuario");
            if (string.IsNullOrWhiteSpace(idUsuario))
                return Unauthorized();

            if (request == null || string.IsNullOrEmpty(request.ClaveActual))
                return BadRequest(new { success = false, message = "Ingrese la clave anterior." });
            if (string.IsNullOrWhiteSpace(request.ClaveNueva))
                return BadRequest(new { success = false, message = "Ingrese la nueva clave." });
            if (request.ClaveNueva.Length > 10)
                return BadRequest(new { success = false, message = "La nueva clave admite como máximo 10 caracteres." });
            if (request.ClaveNueva != request.ConfirmarClave)
                return BadRequest(new { success = false, message = "La confirmación no coincide con la nueva clave." });
            if (request.ClaveNueva == request.ClaveActual)
                return BadRequest(new { success = false, message = "La nueva clave debe ser distinta a la anterior." });

            var ok = await _authService.CambiarClaveAsync(idUsuario, request.ClaveActual, request.ClaveNueva, cancellationToken);
            if (!ok)
                return BadRequest(new { success = false, message = "La clave anterior es incorrecta." });

            return Ok(new { success = true, message = "Clave actualizada correctamente." });
        }

        public sealed class CambiarClaveRequest
        {
            public string ClaveActual { get; set; } = string.Empty;
            public string ClaveNueva { get; set; } = string.Empty;
            public string ConfirmarClave { get; set; } = string.Empty;
        }

        private static int? ParseNullableInt(string? value)
        {
            if (int.TryParse(value, out var result))
                return result;

            return null;
        }
    }
}
