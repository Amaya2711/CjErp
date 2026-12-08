-- Clave de acceso a la pantalla "Pagos bancarios (correo)": Constante Campo = 'clave_banco', la clave va en ValorIni.
-- PV: NO ejecutado en la BD real. Idempotente: si la constante ya existe NO la pisa (para cambiarla use el UPDATE del final).
--
-- ANTES DE EJECUTAR: escriba la clave elegida en @Clave. Este script no trae ninguna por defecto a proposito.
-- La clave se valida solo en el servidor; el endpoint generico de catalogos (/api/lookup/constantes) ya no devuelve este campo.
SET XACT_ABORT ON;

DECLARE @Clave NVARCHAR(100) = N'PAOLO';   -- <<< escriba aqui la clave

IF LEN(LTRIM(RTRIM(@Clave))) = 0
    THROW 51470, 'Escriba la clave en @Clave antes de ejecutar el script.', 1;

BEGIN TRANSACTION;

IF NOT EXISTS (SELECT 1 FROM dbo.Constante WITH (UPDLOCK, HOLDLOCK) WHERE Campo = 'clave_banco')
    INSERT dbo.Constante (Sociedad, Programa, Campo, Correlativo, ValorIni, ValorFin, Detalle, Adicional)
    VALUES ('PE01', 'MAESTRO', 'clave_banco', 1, LTRIM(RTRIM(@Clave)), N'', N'Clave de acceso a Pagos bancarios (correo)', N'');
ELSE
    PRINT 'La constante clave_banco ya existe: no se modifico. Para cambiar la clave use el UPDATE comentado al final.';

COMMIT;

-- Cambiar la clave mas adelante:
-- UPDATE dbo.Constante SET ValorIni = N'nueva_clave' WHERE Campo = 'clave_banco';
-- (las sesiones ya abiertas conservan el acceso hasta 30 minutos sin uso)
