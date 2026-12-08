using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>Interpreta el correo de un banco. Una implementación por banco (BBVA se agrega en la fase 2).</summary>
public interface IBancoCorreoParser
{
    string Banco { get; }

    /// <summary>Extrae el pago del correo; null si no se puede interpretar (faltan el monto u otros campos esenciales).</summary>
    BancoPagoParseadoDto? Parsear(BancoCorreoMensaje mensaje);
}

/// <summary>Lee correos de la casilla de pagos bancarios (hoy Gmail por IMAP).</summary>
public interface IBancoCorreoReader
{
    /// <summary>True si el servidor tiene usuario y contraseña de aplicación configurados.</summary>
    bool EstaConfigurado { get; }

    /// <summary>
    /// Recorre los correos entregados desde <paramref name="desde"/> (hasta <paramref name="hasta"/> inclusive, si se indica)
    /// y devuelve solo los que <paramref name="interesa"/> acepta. Los MessageId de <paramref name="yaLeidos"/> no se descargan. Devuelve también cuántos correos revisó.
    /// </summary>
    Task<BancoCorreoLecturaResultado> LeerAsync(
        DateTime desde,
        DateTime? hasta,
        ISet<string> yaLeidos,
        Func<BancoCorreoMensaje, bool> interesa,
        CancellationToken cancellationToken = default);
}

public sealed record BancoCorreoLecturaResultado(int CorreosRevisados, IReadOnlyList<BancoCorreoMensaje> Mensajes);
