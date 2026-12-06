using System.Security.Claims;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Caching.Memory;

namespace CjERP.Api.Authorization;

/// <summary>
/// Para apps móviles abiertas a TODO usuario activo (p. ej. MOB_ASISTENCIA): exige que la sesión haya sido iniciada para esa app (claim App)
/// y que el usuario (Usuario.IdEstado = 1) y su empleado (EmpleadoCj.IdActivo, NULL = activo) sigan activos. NO exige rol ni permiso de menú. Un usuario dado de baja pierde el acceso en menos de 60 s.
/// Sin permiso: 403. Sin token válido: 401 (lo resuelve [Authorize]). Complementa a <see cref="RequiereMenuAttribute"/>, que sí exige rol.
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class RequiereAppActivaAttribute : TypeFilterAttribute
{
    public RequiereAppActivaAttribute(string app) : base(typeof(RequiereAppActivaFilter))
    {
        Arguments = new object[] { app };
    }
}

internal sealed class RequiereAppActivaFilter : IAsyncActionFilter
{
    private static readonly TimeSpan CacheDuration = TimeSpan.FromSeconds(60);

    private readonly string _app;
    private readonly ISegRolMenuPermisoService _permisos;
    private readonly IMemoryCache _cache;

    public RequiereAppActivaFilter(string app, ISegRolMenuPermisoService permisos, IMemoryCache cache)
    {
        _app = app.Trim().ToUpperInvariant();
        _permisos = permisos;
        _cache = cache;
    }

    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var user = context.HttpContext.User;
        if (user.Identity?.IsAuthenticated != true)
        {
            context.Result = new UnauthorizedResult();
            return;
        }

        if (!string.Equals(user.FindFirstValue("App"), _app, StringComparison.OrdinalIgnoreCase))
        {
            context.Result = Denegado("Esta sesión no pertenece a esta aplicación.");
            return;
        }

        var idUsuario = user.FindFirstValue("IdUsuario");
        if (string.IsNullOrWhiteSpace(idUsuario))
        {
            context.Result = Denegado("No se pudo identificar al usuario.");
            return;
        }

        var key = $"RequiereAppActiva:{_app}:{idUsuario.Trim().ToUpperInvariant()}";
        if (!_cache.TryGetValue(key, out bool activo))
        {
            activo = (await _permisos.ObtenerAccesoUsuarioAsync(idUsuario, _app)).Activo;
            _cache.Set(key, activo, CacheDuration);
        }

        if (!activo)
        {
            context.Result = Denegado("El usuario esta inactivo.");
            return;
        }

        if (int.TryParse(user.FindFirstValue("CodEmp"), out var idEmpleado) && idEmpleado > 0)
        {
            var keyEmp = $"RequiereAppActiva:emp:{idEmpleado}";
            if (!_cache.TryGetValue(keyEmp, out bool empleadoActivo))
            {
                var repo = context.HttpContext.RequestServices.GetRequiredService<IMobileAsistenciaRepository>();
                empleadoActivo = await repo.EmpleadoActivoAsync(idEmpleado, context.HttpContext.RequestAborted) != false; // sin fila = no se bloquea
                _cache.Set(keyEmp, empleadoActivo, CacheDuration);
            }
            if (!empleadoActivo)
            {
                context.Result = Denegado("El empleado esta inactivo.");
                return;
            }
        }

        await next();
    }

    private static ObjectResult Denegado(string mensaje) =>
        new(new { success = false, message = mensaje }) { StatusCode = StatusCodes.Status403Forbidden };
}
