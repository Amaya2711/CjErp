using System.Data;
using CjERP.Application.DTOs.Seguridad;
using CjERP.Application.Interfaces.Services;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;

namespace CjERP.Infrastructure.Services;

public class SegRolMenuPermisoService : ISegRolMenuPermisoService
{
    private readonly string _connectionString;

    public SegRolMenuPermisoService(IConfiguration configuration)
    {
        _connectionString = configuration.GetConnectionString("DefaultConnection")
            ?? throw new InvalidOperationException("No se encontró la cadena de conexión DefaultConnection.");
    }

    private IDbConnection CreateConnection()
    {
        return new SqlConnection(_connectionString);
    }

    public async Task<IEnumerable<SegRolMenuPermisoDto>> ListarPorRolAsync(int idRol)
    {
        using var connection = CreateConnection();

        // Consulta directa: sp_SegRolMenuPermiso_ListarPorRol está roto en la BD (usa SegMenu.Orden/Estado, que no existen;
        // las columnas reales son OrdenMenu/EsActivo). Mismo criterio: menús asignados al rol (SegRolMenu) + sus acciones.
        const string sql = @"
            SELECT rm.IdRol, m.IdMenu, m.NombreMenu, m.CodigoMenu, m.Ruta, m.IdMenuPadre, m.OrdenMenu AS Orden,
                   ISNULL(p.PuedeVer, 0)      AS PuedeVer,
                   ISNULL(p.PuedeCrear, 0)    AS PuedeCrear,
                   ISNULL(p.PuedeEditar, 0)   AS PuedeEditar,
                   ISNULL(p.PuedeEliminar, 0) AS PuedeEliminar,
                   ISNULL(p.PuedeAprobar, 0)  AS PuedeAprobar,
                   ISNULL(p.PuedeExportar, 0) AS PuedeExportar,
                   p.IdRolMenuPermiso,
                   CAST(CASE WHEN rm.Estado = 1 AND ISNULL(p.Estado, 1) = 1 THEN 1 ELSE 0 END AS bit) AS Estado
            FROM dbo.SegRolMenu rm
            INNER JOIN dbo.SegMenu m ON m.IdMenu = rm.IdMenu AND m.EsActivo = 1
            LEFT JOIN dbo.SegRolMenuPermiso p ON p.IdRol = rm.IdRol AND p.IdMenu = rm.IdMenu
            WHERE rm.IdRol = @IdRol
            ORDER BY m.OrdenMenu, m.IdMenu;";

        return await connection.QueryAsync<SegRolMenuPermisoDto>(sql, new { IdRol = idRol });
    }

    public async Task<SegRolMenuPermisoDto?> ObtenerAsync(int idRol, int idMenu)
    {
        using var connection = CreateConnection();

        var result = await connection.QueryFirstOrDefaultAsync<SegRolMenuPermisoDto>(
            "dbo.sp_SegRolMenuPermiso_Obtener",
            new
            {
                IdRol = idRol,
                IdMenu = idMenu
            },
            commandType: CommandType.StoredProcedure
        );

        return result;
    }

    public async Task GuardarAsync(GuardarSegRolMenuPermisoDto dto)
    {
        using var connection = CreateConnection();

        await connection.ExecuteAsync(
            "dbo.sp_SegRolMenuPermiso_Guardar",
            new
            {
                dto.IdRol,
                dto.IdMenu,
                dto.PuedeVer,
                dto.PuedeCrear,
                dto.PuedeEditar,
                dto.PuedeEliminar,
                dto.PuedeAprobar,
                dto.PuedeExportar,
                Usuario = dto.Usuario
            },
            commandType: CommandType.StoredProcedure
        );
    }

    public async Task<(bool PuedeVer, bool PuedeEjecutar)?> ObtenerPermisoIndividualMenuAsync(string idUsuario, string codigoMenu)
    {
        using var connection = CreateConnection();

        // Usuario -> Empleado -> EmpleadoCj: SegPermisoAccion.IdEmpleado es el id de EmpleadoCj (igual que en SegMenuService).
        var fila = await connection.QueryFirstOrDefaultAsync<PermisoIndividualFila>(
            """
            SELECT TOP (1) CAST(MAX(CAST(p.PuedeVer AS int)) AS bit) AS Ver, CAST(MAX(CAST(p.PuedeEjecutar AS int)) AS bit) AS Ejecutar
            FROM dbo.SegPermisoAccion p
            INNER JOIN dbo.Usuario u ON u.IdUsuario = @IdUsuario
            INNER JOIN dbo.Empleado e ON e.IdEmpleado = u.IdEmpleado
            INNER JOIN dbo.EmpleadoCj ec ON ec.IdEmpleado = e.IdEmpleadoCj
            WHERE p.IdEmpleado = ec.IdEmpleado
              AND p.TipoElemento = 'menu'
              AND p.ClaveAccion = @CodigoMenu
              AND p.EsActivo = 1
            HAVING COUNT(*) > 0
            """,
            new { IdUsuario = idUsuario?.Trim(), CodigoMenu = codigoMenu });

        return fila is null ? null : (fila.Ver, fila.Ejecutar);
    }

    private sealed class PermisoIndividualFila
    {
        public bool Ver { get; set; }
        public bool Ejecutar { get; set; }
    }

    public async Task<AccesoUsuarioDto> ObtenerAccesoUsuarioAsync(string idUsuario, string app)
    {
        using var connection = CreateConnection();

        var activo = await connection.ExecuteScalarAsync<int?>(
            "SELECT TOP (1) IdEstado FROM dbo.Usuario WHERE IdUsuario = @IdUsuario",
            new { IdUsuario = idUsuario?.Trim() });

        var roles = await connection.QueryAsync<int>(
            """
            SELECT DISTINCT f.IdRol
            FROM dbo.SegUsuarioPerfilRol e
            INNER JOIN dbo.SegPerfilRol f ON f.IdPerfilRol = e.IdPerfilRol
            WHERE e.IdUsuario = @IdUsuario
              AND ISNULL(e.EsActivo, 1) = 1
              AND ISNULL(f.EsActivo, 1) = 1
              AND EXISTS (SELECT 1 FROM dbo.SegRolApp ra
                          WHERE ra.IdRol = f.IdRol AND ra.CodigoApp = @App AND ISNULL(ra.EsActivo, 1) = 1)
            """,
            new { IdUsuario = idUsuario?.Trim(), App = app?.Trim().ToUpperInvariant() });

        return new AccesoUsuarioDto { Activo = activo == 1, Roles = roles.ToList() };
    }
}