using CjERP.Api.Configuration;
using CjERP.Infrastructure.Services.Graph;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace CjERP.Api.Services;

public interface ISharePointCommercialUploadService
{
    Task<SharePointCommercialUploadResult> UploadBytesAsync(
        byte[] content,
        string fileName,
        string folderPath,
        string contentType,
        string? documentLibraryName = null,
        CancellationToken cancellationToken = default);

    Task<SharePointCommercialUploadResult> UploadExpenseInvoiceAsync(
        IFormFile file,
        ExpenseInvoiceUploadContext context,
        CancellationToken cancellationToken = default);

    Task<byte[]> DownloadFileAsync(string filePath, CancellationToken cancellationToken = default);
}

/// <summary>
/// Actualización de tablas de Excel alojadas en SharePoint (API de libros de Microsoft Graph).
/// Interfaz aparte de <see cref="ISharePointCommercialUploadService"/> para no alterar a sus consumidores.
/// </summary>
public interface ISharePointExcelTableService
{
    /// <summary>Reemplaza todo el cuerpo de la tabla por las filas indicadas.</summary>
    Task<SharePointExcelTableResult> ReplaceTableBodyAsync(
        string documentLibraryName,
        string? folderPath,
        string fileName,
        string tableName,
        IReadOnlyList<object?[]> rows,
        CancellationToken cancellationToken = default);
}

public sealed record SharePointExcelTableResult(string FileName, string FileUrl, string StoragePath, int RowsWritten);

public sealed record ExpenseInvoiceUploadContext(
    int? GastoId,
    string? FiltroOperativoKey,
    string? Serie,
    string? Responsable,
    string? FolderPath = null,
    string? FolderKey = null,
    string? FilePrefix = null,
    // Si viene, es el nombre completo (sin extension) y reemplaza al armado por defecto (prefijo_id_filtro_serie_responsable_fecha).
    string? FileNameBase = null);

public sealed record SharePointCommercialUploadResult(
    string FileName,
    string FileUrl,
    string StoragePath);

public sealed class SharePointCommercialUploadService : ISharePointCommercialUploadService, ISharePointExcelTableService
{
    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg",
        ".jpeg",
        ".png",
        ".webp",
        ".bmp",
        ".pdf",
        ".doc",
        ".docx",
        ".xls",
        ".xlsx",
        ".csv",
        ".txt"
    };

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly HttpClient _httpClient;
    private readonly SharePointOptions _options;

    public SharePointCommercialUploadService(
        HttpClient httpClient,
        IOptions<SharePointOptions> options)
    {
        _httpClient = httpClient;
        _options = options.Value;
    }

    public async Task<SharePointCommercialUploadResult> UploadExpenseInvoiceAsync(
        IFormFile file,
        ExpenseInvoiceUploadContext context,
        CancellationToken cancellationToken = default)
    {
        ValidateConfiguration();
        ValidateFile(file);

        var accessToken = await GetAccessTokenAsync(cancellationToken);
        var siteId = await GetSiteIdAsync(accessToken, cancellationToken);
        var driveId = await GetDriveIdAsync(siteId, accessToken, cancellationToken);
        var fileName = BuildFileName(file.FileName, context);
        var normalizedFolderPath = ResolveFolderPath(context);
        var uploadPath = string.IsNullOrWhiteSpace(normalizedFolderPath)
            ? EncodePathSegment(fileName)
            : $"{EncodePath(normalizedFolderPath)}/{EncodePathSegment(fileName)}";
        var requestUrl = $"https://graph.microsoft.com/v1.0/drives/{driveId}/root:/{uploadPath}:/content";

        await using var stream = file.OpenReadStream();
        using var request = new HttpRequestMessage(HttpMethod.Put, requestUrl)
        {
            Content = new StreamContent(stream)
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(file.ContentType ?? "application/octet-stream");

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        var responseContent = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"No se pudo cargar la factura a SharePoint. Detalle: {response.StatusCode} {responseContent}");
        }

        using var document = JsonDocument.Parse(responseContent);
        var webUrl = document.RootElement.TryGetProperty("webUrl", out var webUrlProperty)
            ? webUrlProperty.GetString() ?? string.Empty
            : string.Empty;
        var storagePath = BuildStoragePath(fileName, normalizedFolderPath);

        return new SharePointCommercialUploadResult(fileName, webUrl, storagePath);
    }

    public async Task<SharePointCommercialUploadResult> UploadBytesAsync(
        byte[] content,
        string fileName,
        string folderPath,
        string contentType,
        string? documentLibraryName = null,
        CancellationToken cancellationToken = default)
    {
        if (content is null || content.Length == 0)
        {
            throw new InvalidOperationException("El contenido a cargar en SharePoint esta vacio.");
        }

        if (string.IsNullOrWhiteSpace(fileName) || Path.GetFileName(fileName) != fileName)
        {
            throw new InvalidOperationException("El nombre del archivo de SharePoint no es valido.");
        }

        var resolvedLibraryName = string.IsNullOrWhiteSpace(documentLibraryName)
            ? _options.DocumentLibraryName
            : documentLibraryName.Trim();

        ValidateConfiguration(resolvedLibraryName);
        var accessToken = await GetAccessTokenAsync(cancellationToken);
        var siteId = await GetSiteIdAsync(accessToken, cancellationToken);
        var driveId = await GetDriveIdAsync(siteId, accessToken, cancellationToken, resolvedLibraryName);
        var normalizedFolderPath = NormalizeFolderPath(folderPath);
        var uploadPath = string.IsNullOrWhiteSpace(normalizedFolderPath)
            ? EncodePathSegment(fileName)
            : $"{EncodePath(normalizedFolderPath)}/{EncodePathSegment(fileName)}";
        var requestUrl = $"https://graph.microsoft.com/v1.0/drives/{driveId}/root:/{uploadPath}:/content";

        using var request = new HttpRequestMessage(HttpMethod.Put, requestUrl)
        {
            Content = new ByteArrayContent(content)
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(
            string.IsNullOrWhiteSpace(contentType) ? "application/octet-stream" : contentType);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        var responseContent = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"No se pudo cargar el archivo a SharePoint. Detalle: {response.StatusCode} {responseContent}");
        }

        using var document = JsonDocument.Parse(responseContent);
        var webUrl = document.RootElement.TryGetProperty("webUrl", out var webUrlProperty)
            ? webUrlProperty.GetString() ?? string.Empty
            : string.Empty;

        return new SharePointCommercialUploadResult(
            fileName,
            webUrl,
            BuildStoragePath(fileName, normalizedFolderPath, resolvedLibraryName));
    }

    public async Task<SharePointExcelTableResult> ReplaceTableBodyAsync(
        string documentLibraryName,
        string? folderPath,
        string fileName,
        string tableName,
        IReadOnlyList<object?[]> rows,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(fileName) || Path.GetFileName(fileName) != fileName)
        {
            throw new InvalidOperationException("El nombre del archivo de Excel no es valido.");
        }

        if (string.IsNullOrWhiteSpace(tableName))
        {
            throw new InvalidOperationException("Debe indicar el nombre de la tabla de Excel.");
        }

        var resolvedLibraryName = string.IsNullOrWhiteSpace(documentLibraryName)
            ? _options.DocumentLibraryName
            : documentLibraryName.Trim();

        ValidateConfiguration(resolvedLibraryName);
        var accessToken = await GetAccessTokenAsync(cancellationToken);
        var siteId = await GetSiteIdAsync(accessToken, cancellationToken);
        var driveId = await GetDriveIdAsync(siteId, accessToken, cancellationToken, resolvedLibraryName);
        var normalizedFolderPath = NormalizeFolderPath(folderPath);
        var item = await ResolveDriveItemAsync(driveId, accessToken, normalizedFolderPath, fileName, cancellationToken);

        var written = await GraphExcelTableWriter.ReplaceTableBodyAsync(
            _httpClient, accessToken, driveId, item.Id, tableName, rows,
            GraphExcelTableWriter.DefaultBatchSize, cancellationToken);

        return new SharePointExcelTableResult(
            fileName,
            item.WebUrl,
            BuildStoragePath(fileName, normalizedFolderPath, resolvedLibraryName),
            written);
    }

    private async Task<(string Id, string WebUrl)> ResolveDriveItemAsync(
        string driveId,
        string accessToken,
        string normalizedFolderPath,
        string fileName,
        CancellationToken cancellationToken)
    {
        var encodedDrive = Uri.EscapeDataString(driveId);
        // Con carpeta configurada se consulta la ruta exacta; sin carpeta se busca por nombre (como la rutina manual).
        var requestUrl = string.IsNullOrWhiteSpace(normalizedFolderPath)
            ? $"https://graph.microsoft.com/v1.0/drives/{encodedDrive}/root/search(q='{Uri.EscapeDataString(fileName.Replace("'", "''"))}')"
            : $"https://graph.microsoft.com/v1.0/drives/{encodedDrive}/root:/{EncodePath(normalizedFolderPath)}/{EncodePathSegment(fileName)}";

        using var request = new HttpRequestMessage(HttpMethod.Get, requestUrl);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        using var response = await _httpClient.SendAsync(request, cancellationToken);
        var responseContent = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"No se pudo ubicar '{fileName}' en SharePoint. Detalle: {response.StatusCode} {responseContent}");
        }

        using var document = JsonDocument.Parse(responseContent);
        var root = document.RootElement;
        if (root.TryGetProperty("value", out var values))
        {
            foreach (var candidate in values.EnumerateArray())
            {
                var name = candidate.TryGetProperty("name", out var nameProperty) ? nameProperty.GetString() : null;
                if (string.Equals(name, fileName, StringComparison.OrdinalIgnoreCase) && candidate.TryGetProperty("id", out _))
                {
                    return ReadItem(candidate);
                }
            }

            throw new InvalidOperationException($"No se encontro el archivo '{fileName}' en SharePoint.");
        }

        return ReadItem(root);

        static (string Id, string WebUrl) ReadItem(JsonElement element) => (
            element.GetProperty("id").GetString()
                ?? throw new InvalidOperationException("SharePoint no devolvio el id del archivo."),
            element.TryGetProperty("webUrl", out var webUrl) ? webUrl.GetString() ?? string.Empty : string.Empty);
    }

    public async Task<byte[]> DownloadFileAsync(string filePath, CancellationToken cancellationToken = default)
    {
        ValidateConfiguration();

        var originalFilePath = (filePath ?? string.Empty).Trim();
        var normalizedFilePath = NormalizeDriveRelativePath(filePath);
        if (string.IsNullOrWhiteSpace(normalizedFilePath))
        {
            throw new InvalidOperationException("La ruta de SharePoint es obligatoria.");
        }

        var accessToken = await GetAccessTokenAsync(cancellationToken);
        var siteId = await GetSiteIdAsync(accessToken, cancellationToken);
        var driveId = await GetDriveIdAsync(siteId, accessToken, cancellationToken);
        var requestUrl = $"https://graph.microsoft.com/v1.0/drives/{driveId}/root:/{EncodePath(normalizedFilePath)}:/content";

        using var request = new HttpRequestMessage(HttpMethod.Get, requestUrl);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        var responseContent = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode && Uri.TryCreate(originalFilePath, UriKind.Absolute, out var absoluteUri))
        {
            var sharedFileBytes = await TryDownloadByShareUrlAsync(absoluteUri, accessToken, cancellationToken);
            if (sharedFileBytes is not null)
            {
                return sharedFileBytes;
            }
        }

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"No se pudo descargar la plantilla desde SharePoint. Detalle: {response.StatusCode} {responseContent}");
        }

        return await response.Content.ReadAsByteArrayAsync(cancellationToken);
    }

    private async Task<byte[]?> TryDownloadByShareUrlAsync(
        Uri absoluteUri,
        string accessToken,
        CancellationToken cancellationToken)
    {
        var shareId = BuildShareId(absoluteUri);
        if (string.IsNullOrWhiteSpace(shareId))
        {
            return null;
        }

        var requestUrl = $"https://graph.microsoft.com/v1.0/shares/{shareId}/driveItem/content";
        using var request = new HttpRequestMessage(HttpMethod.Get, requestUrl);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            return null;
        }

        return await response.Content.ReadAsByteArrayAsync(cancellationToken);
    }

    private void ValidateConfiguration(string? documentLibraryName = null)
    {
        if (string.IsNullOrWhiteSpace(_options.TenantId) ||
            string.IsNullOrWhiteSpace(_options.ClientId) ||
            string.IsNullOrWhiteSpace(_options.ClientSecret) ||
            string.IsNullOrWhiteSpace(_options.HostName) ||
            string.IsNullOrWhiteSpace(_options.SitePath) ||
            string.IsNullOrWhiteSpace(documentLibraryName ?? _options.DocumentLibraryName))
        {
            throw new InvalidOperationException(
                "La integracion con SharePoint no esta configurada. Revise la seccion SharePoint en appsettings.");
        }

        if (_options.ClientSecret.StartsWith("REPLACE_WITH_", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException(
                "La integracion con SharePoint no esta configurada. Reemplace SharePoint:ClientSecret con el client secret VALUE real en appsettings o variables de entorno.");
        }

        if (Guid.TryParse(_options.ClientSecret, out _))
        {
            throw new InvalidOperationException(
                "SharePoint:ClientSecret parece ser el secret ID y no el secret VALUE. En Azure debe usar el valor del secreto, no el identificador.");
        }
    }

    private static void ValidateFile(IFormFile file)
    {
        if (file.Length <= 0)
        {
            throw new InvalidOperationException("La imagen seleccionada esta vacia.");
        }

        var extension = Path.GetExtension(file.FileName);
        if (string.IsNullOrWhiteSpace(extension) || !AllowedExtensions.Contains(extension))
        {
            throw new InvalidOperationException(
                "Solo se permiten archivos JPG, JPEG, PNG, WEBP, BMP, PDF, DOC, DOCX, XLS, XLSX, CSV o TXT.");
        }
    }

    private async Task<string> GetAccessTokenAsync(CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            $"https://login.microsoftonline.com/{_options.TenantId}/oauth2/v2.0/token")
        {
            Content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["client_id"] = _options.ClientId,
                ["client_secret"] = _options.ClientSecret,
                ["grant_type"] = "client_credentials",
                ["scope"] = "https://graph.microsoft.com/.default"
            })
        };

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        var responseContent = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"No se pudo obtener el token de Microsoft Graph. Detalle: {response.StatusCode} {responseContent}");
        }

        using var document = JsonDocument.Parse(responseContent);
        return document.RootElement.GetProperty("access_token").GetString()
            ?? throw new InvalidOperationException("Microsoft Graph no devolvio un access_token valido.");
    }

    private async Task<string> GetSiteIdAsync(string accessToken, CancellationToken cancellationToken)
    {
        var sitePath = _options.SitePath.StartsWith('/') ? _options.SitePath : $"/{_options.SitePath}";
        var requestUrl = $"https://graph.microsoft.com/v1.0/sites/{_options.HostName}:{sitePath}";
        using var request = new HttpRequestMessage(HttpMethod.Get, requestUrl);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        var responseContent = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"No se pudo resolver el sitio de SharePoint. Detalle: {response.StatusCode} {responseContent}");
        }

        using var document = JsonDocument.Parse(responseContent);
        return document.RootElement.GetProperty("id").GetString()
            ?? throw new InvalidOperationException("No se obtuvo el identificador del sitio de SharePoint.");
    }

    private async Task<string> GetDriveIdAsync(
        string siteId,
        string accessToken,
        CancellationToken cancellationToken,
        string? documentLibraryName = null)
    {
        var resolvedLibraryName = documentLibraryName ?? _options.DocumentLibraryName;
        var requestUrl = $"https://graph.microsoft.com/v1.0/sites/{siteId}/drives";
        using var request = new HttpRequestMessage(HttpMethod.Get, requestUrl);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        var responseContent = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"No se pudo consultar la biblioteca de SharePoint. Detalle: {response.StatusCode} {responseContent}");
        }

        using var document = JsonDocument.Parse(responseContent);
        var drives = document.RootElement.GetProperty("value").EnumerateArray().ToList();

        foreach (var drive in drives)
        {
            var name = drive.TryGetProperty("name", out var nameProperty)
                ? nameProperty.GetString()
                : null;

            if (!IsMatchingLibraryName(name, resolvedLibraryName))
            {
                continue;
            }

            return drive.GetProperty("id").GetString()
                ?? throw new InvalidOperationException("La biblioteca de SharePoint no devolvio un id valido.");
        }

        // SharePoint puede mostrar "Documentos compartidos" en la interfaz,
        // pero Graph puede devolver "Documents" o "Shared Documents".
        if (string.Equals(resolvedLibraryName, "Documentos compartidos", StringComparison.OrdinalIgnoreCase))
        {
            var defaultDriveId = await GetDefaultDriveIdAsync(siteId, accessToken, cancellationToken);
            if (!string.IsNullOrWhiteSpace(defaultDriveId))
            {
                return defaultDriveId;
            }
        }

        var availableLibraries = string.Join(", ", drives
            .Select(drive => drive.TryGetProperty("name", out var property) ? property.GetString() : null)
            .Where(name => !string.IsNullOrWhiteSpace(name)));

        throw new InvalidOperationException(
            $"No se encontro la biblioteca '{resolvedLibraryName}' en SharePoint. Bibliotecas devueltas por Graph: {availableLibraries}");
    }

    private async Task<string?> GetDefaultDriveIdAsync(
        string siteId,
        string accessToken,
        CancellationToken cancellationToken)
    {
        var requestUrl = $"https://graph.microsoft.com/v1.0/sites/{siteId}/drive";
        using var request = new HttpRequestMessage(HttpMethod.Get, requestUrl);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        using var response = await _httpClient.SendAsync(request, cancellationToken);
        var responseContent = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            return null;
        }

        using var document = JsonDocument.Parse(responseContent);
        return document.RootElement.TryGetProperty("id", out var idProperty)
            ? idProperty.GetString()
            : null;
    }

    private static bool IsMatchingLibraryName(string? name, string requestedName)
    {
        if (string.Equals(name, requestedName, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return string.Equals(requestedName, "Documentos compartidos", StringComparison.OrdinalIgnoreCase)
            && (string.Equals(name, "Documents", StringComparison.OrdinalIgnoreCase)
                || string.Equals(name, "Shared Documents", StringComparison.OrdinalIgnoreCase));
    }

    private string BuildStoragePath(string fileName, string folderPath, string? documentLibraryName = null)
    {
        var segments = new List<string>
        {
            (documentLibraryName ?? _options.DocumentLibraryName).Trim('/')
        };

        if (!string.IsNullOrWhiteSpace(folderPath))
        {
            segments.Add(folderPath);
        }

        segments.Add(fileName);
        return string.Join("/", segments.Where(segment => !string.IsNullOrWhiteSpace(segment)));
    }

    private static string BuildFileName(string originalFileName, ExpenseInvoiceUploadContext context)
    {
        var extension = Path.GetExtension(originalFileName).ToLowerInvariant();

        var explicitBaseName = NormalizeToken(context.FileNameBase);
        if (!string.IsNullOrWhiteSpace(explicitBaseName))
        {
            return $"{explicitBaseName}{extension}";
        }

        var filePrefix = NormalizeToken(context.FilePrefix);
        var baseNameParts = new[]
        {
            string.IsNullOrWhiteSpace(filePrefix) ? "gasto" : filePrefix,
            context.GastoId?.ToString(),
            NormalizeToken(context.FiltroOperativoKey),
            NormalizeToken(context.Serie),
            NormalizeToken(context.Responsable),
            DateTime.UtcNow.ToString("yyyyMMddHHmmss")
        };

        var baseName = string.Join("_", baseNameParts.Where(part => !string.IsNullOrWhiteSpace(part)));
        return $"{baseName}{extension}";
    }

    private static string NormalizeToken(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }

        var builder = new StringBuilder();

        foreach (var character in value.Trim())
        {
            builder.Append(char.IsLetterOrDigit(character) ? character : '_');
        }

        return builder.ToString().Trim('_');
    }

    private static string NormalizeFolderPath(string? folderPath)
    {
        return (folderPath ?? string.Empty).Trim().Trim('/');
    }

    private string NormalizeDriveRelativePath(string? filePath)
    {
        var normalizedPath = NormalizeFolderPath(ExtractPathFromUrlIfNeeded(filePath));
        if (string.IsNullOrWhiteSpace(normalizedPath))
        {
            return string.Empty;
        }

        var libraryPath = NormalizeFolderPath(_options.DocumentLibraryName);
        if (string.IsNullOrWhiteSpace(libraryPath))
        {
            return normalizedPath;
        }

        if (normalizedPath.Equals(libraryPath, StringComparison.OrdinalIgnoreCase))
        {
            return string.Empty;
        }

        var librarySegment = $"{libraryPath}/";
        var libraryIndex = normalizedPath.IndexOf(librarySegment, StringComparison.OrdinalIgnoreCase);
        if (libraryIndex >= 0)
        {
            return normalizedPath[(libraryIndex + librarySegment.Length)..];
        }

        if (normalizedPath.StartsWith($"{libraryPath}/", StringComparison.OrdinalIgnoreCase))
        {
            return normalizedPath[(libraryPath.Length + 1)..];
        }

        return normalizedPath;
    }

    private static string? ExtractPathFromUrlIfNeeded(string? filePath)
    {
        var trimmed = (filePath ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(trimmed))
        {
            return string.Empty;
        }

        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var uri))
        {
            return trimmed;
        }

        return Uri.UnescapeDataString(uri.AbsolutePath);
    }

    private static string BuildShareId(Uri absoluteUri)
    {
        var url = absoluteUri.ToString();
        var bytes = Encoding.UTF8.GetBytes(url);
        var base64 = Convert.ToBase64String(bytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');

        return $"u!{base64}";
    }

    private string ResolveFolderPath(ExpenseInvoiceUploadContext context)
    {
        var requestedFolderPath = NormalizeFolderPath(context.FolderPath);
        if (!string.IsNullOrWhiteSpace(requestedFolderPath))
        {
            return requestedFolderPath;
        }

        var folderKey = context.FolderKey?.Trim();
        if (!string.IsNullOrWhiteSpace(folderKey) &&
            _options.FolderPaths.TryGetValue(folderKey, out var configuredFolderPath))
        {
            var normalizedConfiguredPath = NormalizeFolderPath(configuredFolderPath);
            if (!string.IsNullOrWhiteSpace(normalizedConfiguredPath))
            {
                return normalizedConfiguredPath;
            }
        }

        return NormalizeFolderPath(_options.ExpensesFolderPath);
    }

    private static string EncodePath(string path)
    {
        return string.Join("/", path.Split('/', StringSplitOptions.RemoveEmptyEntries).Select(EncodePathSegment));
    }

    private static string EncodePathSegment(string segment)
    {
        return Uri.EscapeDataString(segment);
    }
}
