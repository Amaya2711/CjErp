using System.Text;
using System.Threading.RateLimiting;
using System.IO.Compression;
using CjERP.Api.Configuration;
using CjERP.Api.Health;
using CjERP.Api.Jobs;
using CjERP.Api.Middleware;
using CjERP.Api.Services;
using CjERP.Application.DTOs.ReportesWhatsapp;
using CjERP.Application.DTOs.WhatsappInbound;
using CjERP.Application.Interfaces;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using CjERP.Application.Interfaces.Services.Arrendamientos;
using CjERP.Infrastructure.DependencyInjection;
using CjERP.Infrastructure.Configuration;
using CjERP.Infrastructure.Repositories;
using CjERP.Infrastructure.Services;
using CjERP.Infrastructure.Services.Arrendamientos;
using CjERP.Shared.Configuration;
using Hangfire;
using Hangfire.SqlServer;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.IdentityModel.Tokens;
using QuestPDF.Infrastructure;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<JwtSettings>(
    builder.Configuration.GetSection("JwtSettings"));
builder.Services.Configure<SessionSettings>(
    builder.Configuration.GetSection("SessionSettings"));
builder.Services.Configure<SqlSettings>(
    builder.Configuration.GetSection("SqlSettings"));
builder.Services.Configure<SmtpSettings>(
    builder.Configuration.GetSection("SmtpSettings"));
builder.Services.Configure<SharePointOptions>(
    builder.Configuration.GetSection(SharePointOptions.SectionName));
// Casilla Gmail de pagos bancarios: usuario y contraseña de aplicación solo por variables de entorno (BancoCorreo__User / BancoCorreo__AppPassword).
builder.Services.Configure<BancoCorreoSettings>(
    builder.Configuration.GetSection("BancoCorreo"));
builder.Services.Configure<GraphMailSettings>(options =>
{
    builder.Configuration.GetSection(GraphMailSettings.SectionName).Bind(options);
    var sharePoint = builder.Configuration.GetSection(SharePointOptions.SectionName);
    if (string.IsNullOrWhiteSpace(options.TenantId)) options.TenantId = sharePoint["TenantId"] ?? string.Empty;
    if (string.IsNullOrWhiteSpace(options.ClientId)) options.ClientId = sharePoint["ClientId"] ?? string.Empty;
    if (string.IsNullOrWhiteSpace(options.ClientSecret)) options.ClientSecret = sharePoint["ClientSecret"] ?? string.Empty;
});
builder.Services.Configure<MobilePushOptions>(
    builder.Configuration.GetSection(MobilePushOptions.SectionName));
builder.Services.Configure<MobileAppVersionOptions>(
    builder.Configuration.GetSection(MobileAppVersionOptions.SectionName));
builder.Services.Configure<MobileMonitorOptions>(
    builder.Configuration.GetSection(MobileMonitorOptions.SectionName));
builder.Services.Configure<PlanillaXmlOptions>(
    builder.Configuration.GetSection(PlanillaXmlOptions.SectionName));
builder.Services.Configure<WupSettings>(
    builder.Configuration.GetSection("WupSettings"));
builder.Services.Configure<WhatsappInboundSettings>(
    builder.Configuration.GetSection("WhatsappInboundSettings"));
builder.Services.Configure<MetaWhatsAppSettings>(
    builder.Configuration.GetSection("MetaWhatsAppSettings"));
builder.Services.Configure<ReporteWhatsappJobDefaultsOptions>(
    builder.Configuration.GetSection("ReporteWhatsAppJobDefaults"));
builder.Services.Configure<OpenAiSettings>(
    builder.Configuration.GetSection("OpenAI"));
builder.Services.Configure<AnthropicSettings>(
    builder.Configuration.GetSection("Anthropic"));

var openAiSettings = builder.Configuration
    .GetSection("OpenAI")
    .Get<OpenAiSettings>() ?? new OpenAiSettings();
var openAiApiKey = Environment.GetEnvironmentVariable("OPENAI_API_KEY");
if (!string.IsNullOrWhiteSpace(openAiApiKey))
{
    openAiSettings.ApiKey = openAiApiKey;
}

var openAiModel = Environment.GetEnvironmentVariable("OPENAI_MODEL");
if (!string.IsNullOrWhiteSpace(openAiModel))
{
    openAiSettings.Model = openAiModel;
}

builder.Services.AddSingleton(Microsoft.Extensions.Options.Options.Create(openAiSettings));

var anthropicSettings = builder.Configuration
    .GetSection("Anthropic")
    .Get<AnthropicSettings>() ?? new AnthropicSettings();
var anthropicApiKey = Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY");
if (!string.IsNullOrWhiteSpace(anthropicApiKey))
{
    anthropicSettings.ApiKey = anthropicApiKey;
}

var anthropicModel = Environment.GetEnvironmentVariable("ANTHROPIC_MODEL");
if (!string.IsNullOrWhiteSpace(anthropicModel))
{
    anthropicSettings.Model = anthropicModel;
}

var anthropicMaxTokens = Environment.GetEnvironmentVariable("ANTHROPIC_MAX_TOKENS");
if (int.TryParse(anthropicMaxTokens, out var parsedAnthropicMaxTokens) && parsedAnthropicMaxTokens > 0)
{
    anthropicSettings.MaxTokens = parsedAnthropicMaxTokens;
}

builder.Services.AddSingleton(Microsoft.Extensions.Options.Options.Create(anthropicSettings));

var jwtSettings = builder.Configuration
    .GetSection("JwtSettings")
    .Get<JwtSettings>()!;
var configuredOrigins = builder.Configuration
    .GetSection("Cors:AllowedOrigins")
    .Get<string[]>()?
    .Where(origin => !string.IsNullOrWhiteSpace(origin))
    .ToArray() ?? Array.Empty<string>();
var defaultCorsOrigins = new[]
{
    "https://cj-erp.vercel.app",
    "http://localhost:5173",
    "https://localhost:5173"
};
var allowedOrigins = configuredOrigins
    .Concat(defaultCorsOrigins)
    .Where(origin => !string.IsNullOrWhiteSpace(origin))
    .Distinct(StringComparer.OrdinalIgnoreCase)
    .ToArray();

QuestPDF.Settings.License = LicenseType.Community;
var defaultConnection = builder.Configuration.GetConnectionString("DefaultConnection");

if (string.IsNullOrWhiteSpace(defaultConnection) ||
    defaultConnection.Contains("SET_VIA_ENVIRONMENT_OR_LOCAL_SETTINGS", StringComparison.OrdinalIgnoreCase))
{
    throw new InvalidOperationException(
        "ConnectionStrings:DefaultConnection no esta configurada. Definela en appsettings.Development.json o mediante variable de entorno antes de iniciar la API.");
}

builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
        options.JsonSerializerOptions.DictionaryKeyPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
    });
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
});
builder.Services.AddResponseCaching();
builder.Services.AddMemoryCache();
builder.Services.Configure<BrotliCompressionProviderOptions>(options =>
{
    options.Level = CompressionLevel.Fastest;
});
builder.Services.Configure<GzipCompressionProviderOptions>(options =>
{
    options.Level = CompressionLevel.Fastest;
});
builder.Services.AddEndpointsApiExplorer();
var sqlSettings = builder.Configuration
    .GetSection("SqlSettings")
    .Get<SqlSettings>() ?? new SqlSettings();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddFixedWindowLimiter("api", limiterOptions =>
    {
        limiterOptions.PermitLimit = sqlSettings.RateLimitPermitLimit;
        limiterOptions.Window = TimeSpan.FromSeconds(sqlSettings.RateLimitWindowSeconds);
        limiterOptions.QueueLimit = 0;
    });
});
builder.Services.AddHealthChecks()
    .AddCheck<SqlServerHealthCheck>("sqlserver");
builder.Services.AddHangfire(configuration => configuration
    .SetDataCompatibilityLevel(CompatibilityLevel.Version_180)
    .UseSimpleAssemblyNameTypeSerializer()
    .UseRecommendedSerializerSettings()
    .UseSqlServerStorage(
        defaultConnection,
        new SqlServerStorageOptions
        {
            PrepareSchemaIfNecessary = true,
            QueuePollInterval = TimeSpan.FromSeconds(5),
            CommandBatchMaxTimeout = TimeSpan.FromMinutes(5),
            SlidingInvisibilityTimeout = TimeSpan.FromMinutes(5),
            UseRecommendedIsolationLevel = true
        }));
// Por defecto Hangfire abre hasta 20 workers (una conexion SQL cada uno); se limita para no presionar al servidor SQL.
builder.Services.AddHangfireServer(options => options.WorkerCount = 5);

builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new() { Title = "CjERP API", Version = "v1" });

    options.AddSecurityDefinition("Bearer", new Microsoft.OpenApi.Models.OpenApiSecurityScheme
    {
        Name = "Authorization",
        Type = Microsoft.OpenApi.Models.SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
        In = Microsoft.OpenApi.Models.ParameterLocation.Header,
        Description = "Ingrese el token JWT así: Bearer {token}"
    });

    options.AddSecurityRequirement(new Microsoft.OpenApi.Models.OpenApiSecurityRequirement
    {
        {
            new Microsoft.OpenApi.Models.OpenApiSecurityScheme
            {
                Reference = new Microsoft.OpenApi.Models.OpenApiReference
                {
                    Type = Microsoft.OpenApi.Models.ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            Array.Empty<string>()
        }
    });
});

builder.Services.AddInfrastructure(builder.Configuration);

builder.Services.AddScoped<IAuthService, AuthService>();
builder.Services.AddScoped<IMobileCommunicationService, MobileCommunicationService>();
builder.Services.AddScoped<IMobileCommunicationPublisher, MobileCommunicationPublisher>();
builder.Services.AddScoped<IMobileDeviceService, MobileDeviceService>();
builder.Services.AddHttpClient<IMobilePushDispatchService, MobilePushDispatchService>(client =>
{
    client.BaseAddress = new Uri("https://exp.host/--/api/v2/push/");
    client.Timeout = TimeSpan.FromSeconds(30);
});
builder.Services.AddSingleton<IActiveUserSessionService, ActiveUserSessionService>();
builder.Services.AddHostedService<ActiveUserSessionCleanupHostedService>();
builder.Services.AddScoped<IJwtService, JwtService>();
builder.Services.AddScoped<ISegPerfilService, SegPerfilService>();
builder.Services.AddScoped<ISegRolService, SegRolService>();
builder.Services.AddScoped<ISegMenuService, SegMenuService>();
builder.Services.AddScoped<ISegUsuarioService, SegUsuarioService>();
builder.Services.AddScoped<ISegRolMenuPermisoService, SegRolMenuPermisoService>();
builder.Services.AddScoped<ISegPermisoAccionService, SegPermisoAccionService>();
builder.Services.AddScoped<ILookupService, LookupService>();
builder.Services.AddScoped<IInicioIndicadoresService, InicioIndicadoresService>();
// El monitor SQL solo corre en productivo: un backend local (Development) contra la base de produccion duplicaba las capturas
// (Monitor_TopSql, WaitStats...) y su escritura al log. La pantalla del monitor sigue funcionando en cualquier entorno (solo lee).
if (!builder.Environment.IsDevelopment())
{
    builder.Services.AddHostedService<SqlMonitorWorker>();
}
builder.Services.AddScoped<IEmpleadoCtaService, EmpleadoCtaService>();
builder.Services.AddScoped<IEmpleadoResponsableService, EmpleadoResponsableService>();
builder.Services.AddScoped<IChequeEmpleadoService, ChequeEmpleadoService>();
builder.Services.AddScoped<IPlanillaService, PlanillaService>();
builder.Services.AddScoped<IPlanillaBoletaService, PlanillaBoletaService>();
builder.Services.AddScoped<PlanillaBoletaPdfGenerator>();
builder.Services.AddScoped<IPlanillaConsultaService, PlanillaConsultaService>();
builder.Services.AddSingleton<IPagosV3ConsultaCache, CjERP.Api.Services.PagosV3ConsultaCache>();
builder.Services.AddScoped<PagoTesoreriaService>();
builder.Services.AddScoped<IMigracionImportService, MigracionImportService>();
builder.Services.AddScoped<IMigracionImportProcesarNewService, MigracionImportProcesarNewService>();
builder.Services.AddScoped<IVentasSunatService, VentasSunatService>();
builder.Services.AddScoped<ICxcCargaService, CxcCargaService>();
builder.Services.AddScoped<ICxpComprasService, CxpComprasService>();
// API SIRE de SUNAT (ventas): credenciales solo por user-secrets / variables Sunat__* (nunca en appsettings).
builder.Services.Configure<SunatSireSettings>(builder.Configuration.GetSection("Sunat"));
builder.Services.AddHttpClient<ISunatSireClient, CjERP.Infrastructure.Services.Sunat.SunatSireClient>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(120);
});
// Guia de Remision Electronica (SUNAT): certificado y EnvioHabilitado solo por user-secrets / variables SunatGre__* (nunca en appsettings).
builder.Services.Configure<SunatGreSettings>(builder.Configuration.GetSection("SunatGre"));
builder.Services.AddHttpClient<CjERP.Infrastructure.Services.Sunat.Gre.SunatGreClient>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(120);
});
builder.Services.AddScoped<IGuiaRemisionService, GuiaRemisionService>();
builder.Services.AddScoped<ICxcDetraccionesService, CxcDetraccionesService>();
builder.Services.AddHttpClient<IConciliacionBcpService, ConciliacionBcpService>(client =>
{
    client.BaseAddress = new Uri("https://api.openai.com");
    client.Timeout = TimeSpan.FromSeconds(120);
});
builder.Services.AddScoped<IVacacionesService, VacacionesService>();
builder.Services.AddScoped<ISmtpMailSender, SmtpMailSender>();
builder.Services.AddHttpClient<IGraphMailSender, CjERP.Infrastructure.Services.Graph.GraphMailSender>();
builder.Services.AddScoped<IVacacionesCorreoService, VacacionesCorreoService>();
builder.Services.AddScoped<IBeneficioService, BeneficioService>();
builder.Services.AddScoped<ISctrPersonalService, SctrPersonalService>();
builder.Services.AddScoped<IContrataService, ContrataService>();
builder.Services.AddScoped<ITiScriptsService, TiScriptsService>();
builder.Services.AddScoped<ISctrPolizaService, SctrPolizaService>();
builder.Services.AddScoped<CjERP.Api.Services.IEmpleadoDniService, CjERP.Api.Services.EmpleadoDniService>();
builder.Services.AddScoped<IDescansoService, DescansoService>();
builder.Services.AddScoped<IOrdenCompraService, OrdenCompraService>();
builder.Services.AddScoped<IEmpleadoPendienteService, EmpleadoPendienteService>();
builder.Services.AddHttpClient<INoticiasGerencialesService, NoticiasGerencialesService>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(60);
});
builder.Services.AddScoped<ILogisticaRecojoService, LogisticaRecojoService>();
builder.Services.AddScoped<ILogisticaEquiposService, LogisticaEquiposService>();
builder.Services.AddScoped<IPlantaService, PlantaService>();
builder.Services.AddScoped<ILogisticaSolicitudCorreoService, LogisticaSolicitudCorreoService>();
builder.Services.AddScoped<ILogisticaReembolsoService, LogisticaReembolsoService>();
builder.Services.AddScoped<ILogisticaSuministroService, LogisticaSuministroService>();
builder.Services.AddScoped<ICompensacionService, CompensacionService>();
builder.Services.AddScoped<IAuditoriaCambiosService, AuditoriaCambiosService>();
builder.Services.AddScoped<IAsistenciaReporteService, AsistenciaReporteService>();
builder.Services.AddScoped<IAsistenciaValidarCampoService, AsistenciaValidarCampoService>();
builder.Services.AddScoped<IReporteRepository, ReporteRepository>();
builder.Services.AddScoped<IAsistenciaSharePointRepository, AsistenciaSharePointRepository>();
builder.Services.AddScoped<IMobileAsistenciaRepository, MobileAsistenciaRepository>();
builder.Services.AddScoped<IAsistenciaSharePointService, AsistenciaSharePointService>();
builder.Services.AddScoped<IPlanillaBoletaRepository, PlanillaBoletaRepository>();
builder.Services.AddScoped<IReportePdfService, ReportePdfService>();
builder.Services.AddScoped<IReporteAutomaticoService, ReporteAutomaticoService>();
builder.Services.AddScoped<IReporteWhatsappJobScheduler, ReporteWhatsappJobScheduler>();
builder.Services.AddScoped<IAsistenciaSharePointJobScheduler, AsistenciaSharePointJobScheduler>();
builder.Services.AddScoped<IGastosExcelSharePointRepository, GastosExcelSharePointRepository>();
builder.Services.AddScoped<IGastosExcelSharePointService, GastosExcelSharePointService>();
builder.Services.AddScoped<IGastosExcelSharePointJobScheduler, GastosExcelSharePointJobScheduler>();
builder.Services.AddScoped<IBancoCorreoPagosRepository, BancoCorreoPagosRepository>();
builder.Services.AddScoped<IBancoCorreoReader, CjERP.Infrastructure.Services.BancoCorreo.GmailImapReader>();
builder.Services.AddScoped<IBancoCorreoParser, CjERP.Infrastructure.Services.BancoCorreo.ScotiabankCorreoParser>();
builder.Services.AddScoped<IBancoCorreoParser, CjERP.Infrastructure.Services.BancoCorreo.BcpCorreoParser>();
builder.Services.AddScoped<IBancoCorreoParser, CjERP.Infrastructure.Services.BancoCorreo.BbvaCorreoParser>();
builder.Services.AddScoped<IBancoCorreoParser, CjERP.Infrastructure.Services.BancoCorreo.InterbankCorreoParser>();
builder.Services.AddScoped<IBancoCorreoPagosService, BancoCorreoPagosService>();
builder.Services.AddMemoryCache();
builder.Services.AddScoped<IBancoCorreoPagosJobScheduler, BancoCorreoPagosJobScheduler>();
builder.Services.AddScoped<IEmpleadosListaSharePointRepository, EmpleadosListaSharePointRepository>();
builder.Services.AddScoped<IEmpleadosListaSharePointService, EmpleadosListaSharePointService>();
builder.Services.AddScoped<IEmpleadosListaSharePointJobScheduler, EmpleadosListaSharePointJobScheduler>();
builder.Services.AddScoped<ISunatSireJobRepository, SunatSireJobRepository>();
builder.Services.AddScoped<ISunatSireJobService, SunatSireJobService>();
builder.Services.AddScoped<ISunatSireJobScheduler, SunatSireJobScheduler>();
// SIRE PT (T&S): empresas reservadas con Etiqueta=PT; usan SOLO tablas pt_* (nunca CxcDocumentos/CxpDocumentos de Cj).
builder.Services.AddScoped<IPtAuditoriaCambiosService, PtAuditoriaCambiosService>();
builder.Services.AddScoped<IPtCxcCargaService, PtCxcCargaService>();
builder.Services.AddScoped<IPtCxpComprasService, PtCxpComprasService>();
builder.Services.AddScoped<IPtSunatSireJobRepository, PtSunatSireJobRepository>();
builder.Services.AddScoped<IPtSunatSireJobService, PtSunatSireJobService>();
builder.Services.AddScoped<IPtSunatSireJobScheduler, PtSunatSireJobScheduler>();
builder.Services.AddScoped<IWhatsappInboundService, WhatsappInboundService>();
builder.Services.AddScoped<IArrendamientosService, ArrendamientosService>();
builder.Services.AddHttpClient<IMetaWhatsAppService, MetaWhatsAppService>(client =>
{
    client.BaseAddress = new Uri("https://graph.facebook.com/");
    client.Timeout = TimeSpan.FromSeconds(60);
});
builder.Services.AddScoped<IPagoWhatsappAvisoService, PagoWhatsappAvisoService>();
builder.Services.AddScoped<CjERP.Api.Jobs.PagoWhatsappAvisoJob>();
builder.Services.AddScoped<CjERP.Api.Jobs.PagoWhatsappResumenJob>();
builder.Services.AddSingleton<IReporteWhatsappRuntimeMonitor, ReporteWhatsappRuntimeMonitor>();
// Fase 1.2 (docs/AI_COPILOT_IMPLEMENTATION_PLAN.md): IaChatService ya no habla HTTP directamente
// con OpenAI/Anthropic; delega en estos dos providers y en el planner de GASTOS. Cada provider
// mantiene el mismo Timeout que tenia el HttpClient combinado original (90s). BaseAddress no se
// preserva porque ambos providers siempre usaron URLs absolutas (https://api.openai.com/... y
// https://api.anthropic.com/...) y nunca dependieron de HttpClient.BaseAddress.
builder.Services.AddHttpClient<IOpenAiChatProvider, OpenAiChatProvider>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(90);
});
builder.Services.AddHttpClient<IAnthropicMessagesProvider, AnthropicMessagesProvider>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(90);
});
builder.Services.AddScoped<IGastosQueryPlanner, GastosQueryPlanner>();
// Paso 1.12 original de la tabla de Fase 1: genera la respuesta final de GASTOS via OpenAI a
// partir del payload ya analizado; depende de IOpenAiChatProvider (ya registrado arriba).
builder.Services.AddScoped<IResponseGenerator, ResponseGenerator>();
// Paso 1.13 original de la tabla de Fase 1 (PV levantado tras lectura linea por linea): unico
// punto que llama a Anthropic para el dashboard HTML. Reutiliza IAnthropicMessagesProvider (ya
// registrado arriba).
builder.Services.AddScoped<IIaDashboardExportService, IaDashboardExportService>();
// Fase 1.3: unico punto que ejecuta dbo.sp_IA_Planilla_Buscar. No agrega HttpClient propio;
// reutiliza ISqlCommandFactory (ya registrado) y el ILogger generico.
builder.Services.AddScoped<IGastosQueryExecutor, GastosQueryExecutor>();
// Fase 1.4: reemplaza el ConcurrentDictionary estatico que antes vivia dentro de IaChatService.
// Debe ser Singleton: el estado conversacional tiene que sobrevivir entre requests HTTP durante
// toda la vida del proceso, igual que el campo estatico original. Si fuera Scoped/Transient, cada
// request crearia un diccionario vacio y la conversacion se perderia turno a turno.
builder.Services.AddSingleton<IIaConversationStore, InMemoryIaConversationStore>();
// Paso 1.9 original de la tabla de Fase 1: unico punto que ejecuta dbo.sp_IaChatAuditoria_Insertar.
// Reutiliza ISqlCommandFactory (ya registrado) y el ILogger generico, igual que GastosQueryExecutor.
builder.Services.AddScoped<IIaAuditService, IaAuditService>();
// Paso 1.14 original de la tabla de Fase 1: IaOrchestrator reemplaza a IaChatService como
// implementacion registrada de IIaChatService. IaChatService ya no implementa la interfaz (quedo
// reducido a una clase estatica de constantes compartidas, ver IaChatService.cs).
builder.Services.AddScoped<IIaChatService, IaOrchestrator>();
// CJ Intelligence (/api/ai/*): solo se registra si CjIntelligence:Enabled=true, existe ConnectionStrings:CjIntelligence (usuario cj_ia)
// y CjIntelligence:LoginReuseControlResolved=true. Sin esa configuracion no registra nada y el chat anterior no cambia.
builder.Services.AddCjIntelligence(builder.Configuration);
// Fase 2 (docs/AI_COPILOT_IMPLEMENTATION_PLAN.md): autorizacion real del IA Chat. REGISTRADA PERO INACTIVA:
// IaOrchestrator solo la usa si recibe IaScopeEnforcementOptions con Enabled = true, y esa opcion NO esta
// registrada ni enlazada a configuracion, asi que el flujo sigue por la ruta antigua sin alcance.
// Dependen de la tabla dbo.IaToolPermiso (script 08, PROPUESTA no ejecutada): sin ella la autorizacion
// deniega (fail-closed). No activar hasta cumplir el checklist del anexo del plan.
builder.Services.AddScoped<CjERP.Application.Interfaces.Services.AI.IIaPermissionStore, IaPermissionStore>();
builder.Services.AddScoped<CjERP.Application.Interfaces.Services.AI.IIaEmployeeDirectory, IaEmployeeDirectory>();
builder.Services.AddScoped<CjERP.Application.Interfaces.Services.AI.IIaAuthorizationService, IaAuthorizationService>();
// Interruptor de TRANSICION para integracion en DESARROLLO: IaChat:ScopeEnforcement:Enabled (por defecto false;
// sin la seccion = desactivado). Se activa solo por variable de entorno (IaChat__ScopeEnforcement__Enabled=true)
// en una base COPIA; NO se agrega a appsettings.json. Al cerrar la Fase 2 este interruptor y la ruta antigua se eliminan.
builder.Services.AddSingleton(builder.Configuration.GetSection("IaChat:ScopeEnforcement").Get<IaScopeEnforcementOptions>()
    ?? new IaScopeEnforcementOptions());
builder.Services.AddHttpClient<ISharePointCommercialUploadService, SharePointCommercialUploadService>();
builder.Services.AddHttpClient<ISharePointExcelTableService, SharePointCommercialUploadService>();
builder.Services.AddHttpClient<ISharePointListSyncService, SharePointListSyncService>();
builder.Services.AddHttpClient<IGestorArchivoLegacyService, GestorArchivoLegacyService>();
builder.Services.AddHttpClient<IWupAuthService, WupAuthService>((serviceProvider, client) =>
{
    var settings = serviceProvider.GetRequiredService<Microsoft.Extensions.Options.IOptions<WupSettings>>().Value;
    var baseUri = settings.TryBuildBaseUri();
    if (baseUri is not null)
    {
        client.BaseAddress = baseUri;
    }

    client.Timeout = TimeSpan.FromSeconds(Math.Max(30, settings.TimeoutSeconds));
});
builder.Services.AddHttpClient<IWupService, WupService>((serviceProvider, client) =>
{
    var settings = serviceProvider.GetRequiredService<Microsoft.Extensions.Options.IOptions<WupSettings>>().Value;
    var baseUri = settings.TryBuildBaseUri();
    if (baseUri is not null)
    {
        client.BaseAddress = baseUri;
    }

    client.Timeout = TimeSpan.FromSeconds(Math.Max(30, settings.TimeoutSeconds));
});

builder.Services.AddCors(options =>
{
    options.AddPolicy("ReactPolicy", policy =>
    {
        policy
            .WithOrigins(allowedOrigins)
            .AllowAnyHeader()
            .AllowAnyMethod();
    });
});

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.RequireHttpsMetadata = !builder.Environment.IsDevelopment();
    options.SaveToken = true;
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = jwtSettings.Issuer,
        ValidAudience = jwtSettings.Audience,
        IssuerSigningKey = new SymmetricSecurityKey(
            Encoding.UTF8.GetBytes(jwtSettings.Key)),
        ClockSkew = TimeSpan.Zero
    };
    options.Events = new JwtBearerEvents
    {
        OnTokenValidated = context =>
        {
            var userId = context.Principal?.FindFirst("IdUsuario")?.Value
                         ?? context.Principal?.Identity?.Name;
            var sessionId = context.Principal?.FindFirst("SessionId")?.Value;

            if (string.IsNullOrWhiteSpace(userId) || string.IsNullOrWhiteSpace(sessionId))
            {
                context.Fail("Sesion invalida.");
                return Task.CompletedTask;
            }

            var activeSessionService = context.HttpContext.RequestServices.GetRequiredService<IActiveUserSessionService>();
            if (!activeSessionService.ValidateAndRefreshSession(userId, sessionId))
            {
                context.Fail("La sesion expiro o ya no esta activa.");
            }

            return Task.CompletedTask;
        }
    };
});

builder.Services.AddAuthorization();

var app = builder.Build();

app.Logger.LogInformation(
    "OpenAI config loaded. ApiKeyFromEnv={ApiKeyFromEnv} ApiKeyConfigured={ApiKeyConfigured} ModelFromEnv={ModelFromEnv} Model={Model} MaxTokens={MaxTokens}",
    !string.IsNullOrWhiteSpace(openAiApiKey),
    !string.IsNullOrWhiteSpace(openAiSettings.ApiKey),
    !string.IsNullOrWhiteSpace(openAiModel),
    string.IsNullOrWhiteSpace(openAiSettings.Model) ? "(vacío)" : openAiSettings.Model,
    openAiSettings.MaxTokens);

app.Logger.LogInformation(
    "Anthropic config loaded. ApiKeyFromEnv={ApiKeyFromEnv} ApiKeyConfigured={ApiKeyConfigured} ModelFromEnv={ModelFromEnv} Model={Model} MaxTokens={MaxTokens}",
    !string.IsNullOrWhiteSpace(anthropicApiKey),
    !string.IsNullOrWhiteSpace(anthropicSettings.ApiKey),
    !string.IsNullOrWhiteSpace(anthropicModel),
    string.IsNullOrWhiteSpace(anthropicSettings.Model) ? "(vacio)" : anthropicSettings.Model,
    anthropicSettings.MaxTokens);

app.UseExceptionHandler(exceptionApp =>
{
    exceptionApp.Run(async context =>
    {
        var exceptionFeature = context.Features.Get<IExceptionHandlerFeature>();
        var exception = exceptionFeature?.Error;

        context.Response.StatusCode = StatusCodes.Status500InternalServerError;
        context.Response.ContentType = "application/json";
        await context.Response.WriteAsJsonAsync(new
        {
            success = false,
            message = "Ocurrio un error interno al procesar la solicitud.",
            detail = app.Environment.IsDevelopment() ? exception?.Message : null,
            exceptionType = app.Environment.IsDevelopment() ? exception?.GetType().FullName : null
        });
    });
});

app.UseForwardedHeaders(new ForwardedHeadersOptions
{
    ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto
});

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

if (!app.Environment.IsDevelopment())
{
    app.UseHttpsRedirection();
}

app.UseResponseCompression();
app.UseMiddleware<SlowRequestLoggingMiddleware>();
app.UseCors("ReactPolicy");
app.UseRateLimiter();
app.UseResponseCaching();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers().RequireRateLimiting("api");
app.MapHealthChecks("/health").RequireRateLimiting("api");

// La programacion de jobs consulta la BD y cada intento puede tardar hasta el timeout de conexion: se hace en segundo plano
// para que la API empiece a escuchar de inmediato (si no, Railway responde 502 durante todo el arranque).
app.Lifetime.ApplicationStarted.Register(() => _ = Task.Run(async () =>
{
    using var scope = app.Services.CreateScope();
    // Un problema con la BD (p. ej. tiempo de espera) al programar los jobs no debe impedir que la API arranque.
    try
    {
        var scheduler = scope.ServiceProvider.GetRequiredService<IReporteWhatsappJobScheduler>();
        await scheduler.ReprogramarAsync(ReporteWhatsappTipos.Operativo);
        await scheduler.ReprogramarAsync(ReporteWhatsappTipos.Gerencial);
        await scheduler.ReprogramarAsync(ReporteWhatsappTipos.Meta);
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudieron programar los jobs de reportes WhatsApp.");
    }
    try
    {
        var asistenciaSharePointScheduler = scope.ServiceProvider.GetRequiredService<IAsistenciaSharePointJobScheduler>();
        await asistenciaSharePointScheduler.ReprogramarAsync();
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo programar el job de asistencia a SharePoint.");
    }
    try
    {
        // El job de gastos nace activo (respeta la hora registrada y su desactivacion); un problema con su configuracion no debe impedir que la API arranque.
        await scope.ServiceProvider.GetRequiredService<IGastosExcelSharePointJobScheduler>().ReprogramarAsync();
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo programar el job de gastos Excel (GASTOS_EXCEL_SHAREPOINT).");
    }
    try
    {
        // Nace inactivo (hasta cargar las credenciales de Gmail); si las tablas aun no existen (script Finanzas/20) solo se avisa.
        await scope.ServiceProvider.GetRequiredService<IBancoCorreoPagosJobScheduler>().ReprogramarAsync();
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo programar el job de pagos bancarios por correo (BANCO_CORREO_PAGOS).");
    }
    try
    {
        // Nace inactivo: solo se programa si un administrador lo activo desde la pestaña "Empleado Excel sharepoint".
        await scope.ServiceProvider.GetRequiredService<IEmpleadosListaSharePointJobScheduler>().ReprogramarAsync();
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo programar el job de empleados (EMPLEADOS_LISTA_SHAREPOINT).");
    }
    try
    {
        // Nace inactivo: solo se programa si un administrador lo activo desde /mantenimiento/sistemas/rptsunat.
        await scope.ServiceProvider.GetRequiredService<ISunatSireJobScheduler>().ReprogramarAsync();
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo programar el job SIRE de SUNAT (SUNAT_SIRE_VENTAS).");
    }
    try
    {
        // SIRE PT (T&S): nace inactivo; usa pt_SunatSireJobConfig (si la tabla no existe solo avisa).
        await scope.ServiceProvider.GetRequiredService<IPtSunatSireJobScheduler>().ReprogramarAsync();
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo programar el job SIRE PT de SUNAT (pt_SunatSireJobConfig).");
    }
    try
    {
        // Resumen diario de pagos por WhatsApp: solo se programa con MetaWhatsAppSettings:PagoResumenActivo = true (hora de Lima).
        var metaWsp = scope.ServiceProvider.GetRequiredService<Microsoft.Extensions.Options.IOptions<MetaWhatsAppSettings>>().Value;
        if (metaWsp.PagoResumenActivo)
        {
            if (!TimeSpan.TryParse(metaWsp.PagoResumenHora, System.Globalization.CultureInfo.InvariantCulture, out var horaResumen))
                horaResumen = new TimeSpan(8, 0, 0);
            RecurringJob.AddOrUpdate<PagoWhatsappResumenJob>(
                PagoWhatsappResumenJob.JobId,
                job => job.EjecutarAsync(),
                Cron.Daily(horaResumen.Hours, horaResumen.Minutes),
                new RecurringJobOptions { TimeZone = AsistenciaSharePointTimeZone.Resolve() });
        }
        else if (!app.Environment.IsDevelopment())
        {
            // Solo el despliegue (no un backend local sin la variable) puede retirar el job recurrente compartido en la BD.
            RecurringJob.RemoveIfExists(PagoWhatsappResumenJob.JobId);
        }
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo programar el resumen diario de pagos por WhatsApp ({JobId}).", PagoWhatsappResumenJob.JobId);
    }
    try
    {
        RecurringJob.AddOrUpdate<MobilePushDispatchJob>(
            "mobile-push-dispatch",
            job => job.EjecutarAsync(),
            "*/5 * * * *",
            new RecurringJobOptions { TimeZone = TimeZoneInfo.Utc });
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "No se pudo programar el job de push móvil (mobile-push-dispatch).");
    }
}));

app.Run();
