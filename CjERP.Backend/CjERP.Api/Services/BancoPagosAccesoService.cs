using System.Security.Cryptography;
using System.Text;
using CjERP.Application.Interfaces.Repositories;
using Microsoft.Extensions.Caching.Memory;

namespace CjERP.Api.Services;

public interface IBancoPagosAccesoService
{
    /// <summary>Compara la clave con la constante <c>clave_banco</c>. Si es correcta devuelve un token de acceso de vida corta.</summary>
    Task<BancoPagosAccesoResultado> ValidarClaveAsync(string usuario, string? clave, CancellationToken cancellationToken = default);

    /// <summary>True si el token lo emitió este servicio para ese mismo usuario y aún no venció.</summary>
    bool TokenValido(string usuario, string? token);
}

public sealed record BancoPagosAccesoResultado(bool Correcto, string? Token, string? Mensaje, int ExpiraMinutos);

/// <summary>
/// Puerta de acceso a la pantalla de pagos bancarios: la clave vive en <c>Constante</c> (Campo = clave_banco, ValorIni) y se
/// valida solo en el servidor. Tras acertarla se entrega un token aleatorio atado al usuario (30 min sin uso). Tras 5 fallos
/// seguidos el usuario queda bloqueado 5 minutos. El estado va en memoria: un reinicio del servidor vuelve a pedir la clave.
/// </summary>
public sealed class BancoPagosAccesoService : IBancoPagosAccesoService
{
    public const string ConstanteCampo = "clave_banco";
    private const int MaxIntentos = 5;
    private static readonly TimeSpan Bloqueo = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan VidaToken = TimeSpan.FromMinutes(30);

    private readonly IBancoCorreoPagosRepository _repository;
    private readonly IMemoryCache _cache;

    public BancoPagosAccesoService(IBancoCorreoPagosRepository repository, IMemoryCache cache)
    {
        _repository = repository;
        _cache = cache;
    }

    public async Task<BancoPagosAccesoResultado> ValidarClaveAsync(string usuario, string? clave, CancellationToken cancellationToken = default)
    {
        var minutos = (int)VidaToken.TotalMinutes;
        var claveFallos = $"bancopagos:fallos:{usuario}";

        var fallos = _cache.TryGetValue(claveFallos, out int f) ? f : 0;
        if (fallos >= MaxIntentos)
            return new BancoPagosAccesoResultado(false, null, "Demasiados intentos fallidos. Espere unos minutos e intente de nuevo.", minutos);

        var esperada = await _repository.ObtenerClaveAccesoAsync(cancellationToken);
        if (string.IsNullOrEmpty(esperada))
            return new BancoPagosAccesoResultado(false, null, $"No hay una clave configurada (Constante {ConstanteCampo}). Pida a Sistemas que la registre.", minutos);

        if (string.IsNullOrEmpty(clave) || !IgualesEnTiempoConstante(clave, esperada))
        {
            // El bloqueo se renueva con cada fallo y se libera a los 5 minutos sin intentos.
            _cache.Set(claveFallos, fallos + 1, Bloqueo);
            return new BancoPagosAccesoResultado(false, null, "Clave incorrecta.", minutos);
        }

        _cache.Remove(claveFallos);
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        _cache.Set($"bancopagos:token:{token}", usuario, new MemoryCacheEntryOptions { SlidingExpiration = VidaToken });
        return new BancoPagosAccesoResultado(true, token, null, minutos);
    }

    public bool TokenValido(string usuario, string? token)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length != 64) return false;
        // Consultar el token renueva su vida (expiración deslizante).
        return _cache.TryGetValue($"bancopagos:token:{token}", out string? propietario)
            && string.Equals(propietario, usuario, StringComparison.Ordinal);
    }

    private static bool IgualesEnTiempoConstante(string a, string b)
    {
        var x = Encoding.UTF8.GetBytes(a);
        var y = Encoding.UTF8.GetBytes(b);
        return x.Length == y.Length && CryptographicOperations.FixedTimeEquals(x, y);
    }
}
