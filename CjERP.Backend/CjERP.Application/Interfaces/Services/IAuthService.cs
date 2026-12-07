using CjERP.Application.DTOs.Auth;

namespace CjERP.Application.Interfaces.Services
{
    public interface IAuthService
    {
        Task<LoginResponseDto?> LoginAsync(LoginRequestDto request, CancellationToken cancellationToken = default);

        /// <summary>Cambia la clave del usuario indicado (el del token). Devuelve false si la clave actual no coincide.</summary>
        Task<bool> CambiarClaveAsync(string idUsuario, string claveActual, string claveNueva, CancellationToken cancellationToken = default);
    }
}
