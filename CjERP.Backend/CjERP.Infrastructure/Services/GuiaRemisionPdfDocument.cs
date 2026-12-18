using System.Globalization;
using CjERP.Application.DTOs;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace CjERP.Infrastructure.Services;

/// <summary>
/// Representacion impresa de la GRE remitente, con la distribucion de la que SUNAT genera en SOL (documento de referencia 20505958111-09-EG07-9362).
/// PV: aun sin codigo QR ni hash de firma; sin CDR aceptado lleva marca de agua (no es valida ante SUNAT).
/// </summary>
internal sealed class GuiaRemisionPdfDocument : IDocument
{
    private readonly GreGuiaDto _g;

    public GuiaRemisionPdfDocument(GreGuiaDto guia) => _g = guia;

    public DocumentMetadata GetMetadata() => new() { Title = $"GRE {_g.NumeroCompleto}" };

    public void Compose(IDocumentContainer container)
    {
        container.Page(page =>
        {
            page.Size(PageSizes.A4);
            page.Margin(15, Unit.Millimetre);
            page.DefaultTextStyle(t => t.FontFamily("Arial").FontSize(8.5f));

            if (!string.Equals(_g.Estado, "ACEPTADA", StringComparison.OrdinalIgnoreCase))
                page.Foreground().AlignCenter().AlignMiddle().Rotate(-40)
                    .Text("SIN VALIDEZ").FontSize(80).Bold().FontColor(Color.FromARGB(60, 220, 38, 38));

            page.Content().Column(col =>
            {
                col.Spacing(8);
                col.Item().Row(row =>
                {
                    row.RelativeItem().Column(c =>
                    {
                        c.Item().Text(_g.RazonSocialEmisor).FontSize(12);
                        c.Item().PaddingTop(10).Text(t =>
                        {
                            t.Span("Fecha y hora de emisión : ").Bold();
                            t.Span(_g.FechaEmision?.ToString("dd/MM/yyyy hh:mm tt", CultureInfo.InvariantCulture) ?? "(borrador)");
                        });
                    });
                    row.ConstantItem(210).Border(1).Padding(6).AlignCenter().Column(c =>
                    {
                        c.Item().AlignCenter().Text($"RUC N°{_g.RucEmisor}").Bold().FontSize(10);
                        c.Item().AlignCenter().Text("GUÍA DE REMISIÓN ELECTRÓNICA").Bold().FontSize(10);
                        c.Item().AlignCenter().Text("REMITENTE").Bold().FontSize(10);
                        c.Item().AlignCenter().Text($"N° {_g.NumeroCompleto}").Bold().FontSize(10);
                    });
                });

                col.Item().Row(row =>
                {
                    row.RelativeItem().Column(c =>
                    {
                        Campo(c, "Fecha de entrega de Bienes al transportista:", _g.FechaTraslado);
                        Campo(c, "Motivo de Traslado :", MotivoTexto(_g.MotivoCodigo));
                        Campo(c, "Descripción de Motivo :", _g.MotivoDescripcion ?? "");
                    });
                    row.RelativeItem().Column(c =>
                    {
                        Campo(c, "Punto de Partida", _g.PartidaDireccion);
                        Campo(c, "Punto de llegada", _g.LlegadaDireccion);
                    });
                });

                Campo(col, "Datos del Destinatario :", $"{_g.DestinatarioNombre} - {TipoDocTexto(_g.DestinatarioTipoDoc)} N° {_g.DestinatarioNroDoc}");

                col.Item().Text("Bienes por transportar:").Bold();
                col.Item().Table(t =>
                {
                    t.ColumnsDefinition(c => { c.ConstantColumn(25); c.ConstantColumn(60); c.RelativeColumn(); c.ConstantColumn(70); c.ConstantColumn(50); });
                    t.Header(h =>
                    {
                        foreach (var x in new[] { "N°", "Código", "Descripción Detallada", "Unidad de medida", "Cantidad" })
                            h.Cell().Border(0.5f).Padding(3).AlignCenter().Text(x).FontSize(7.5f);
                    });
                    foreach (var d in _g.Detalle.OrderBy(x => x.Item))
                    {
                        t.Cell().Border(0.5f).Padding(3).AlignCenter().Text(d.Item.ToString(CultureInfo.InvariantCulture)).FontSize(7);
                        t.Cell().Border(0.5f).Padding(3).Text(d.CodigoBien ?? "").FontSize(7);
                        t.Cell().Border(0.5f).Padding(3).Text(d.Descripcion).FontSize(7);
                        t.Cell().Border(0.5f).Padding(3).Text(UnidadTexto(d.UnidadCodigo)).FontSize(7);
                        t.Cell().Border(0.5f).Padding(3).AlignRight().Text(d.Cantidad.ToString("0.00", CultureInfo.InvariantCulture)).FontSize(7);
                    }
                });

                Campo(col, "Unidad de Medida del Peso Bruto:", _g.UnidadPeso);
                Campo(col, "Peso Bruto total de la carga:", _g.PesoBrutoTotal.ToString("0.###", CultureInfo.InvariantCulture));

                col.Item().Text("Datos del traslado:").Bold();
                Campo(col, "Modalidad de Traslado:", _g.ModalidadCodigo == "01" ? "Público" : "Privado");

                if (!string.IsNullOrWhiteSpace(_g.TransportistaNombre))
                {
                    col.Item().Text("Datos del transportista:").Bold();
                    col.Item().Text($"{_g.TransportistaNombre} - REGISTRO ÚNICO DE CONTRIBUYENTES N° {_g.TransportistaRuc}");
                    if (!string.IsNullOrWhiteSpace(_g.TransportistaMtc)) Campo(col, "Número de registro del MTC:", _g.TransportistaMtc!);
                }

                if (!string.IsNullOrWhiteSpace(_g.Observaciones)) Campo(col, "Observaciones :", _g.Observaciones!);
            });

            page.Footer().AlignCenter().Text("Representación impresa de la Guía de Remisión Electrónica. Puede verificarla utilizando su clave SOL.").FontSize(7).Bold();
        });
    }

    private static void Campo(ColumnDescriptor col, string etiqueta, string valor) => Campo(col.Item(), etiqueta, valor);

    private static void Campo(IContainer item, string etiqueta, string valor) =>
        item.Text(t => { t.Span(etiqueta + " ").Bold(); t.Span(valor); });

    private static string MotivoTexto(string c) => c switch
    {
        "01" => "VENTA", "02" => "COMPRA", "04" => "TRASLADO ENTRE ESTABLECIMIENTOS DE LA MISMA EMPRESA", "08" => "IMPORTACION",
        "09" => "EXPORTACION", "13" => "OTROS", "14" => "VENTA SUJETA A CONFIRMACION DEL COMPRADOR", "18" => "TRASLADO EMISOR ITINERANTE CP",
        "19" => "TRASLADO A ZONA PRIMARIA", _ => c
    };

    private static string TipoDocTexto(string c) => c switch
    {
        "1" => "DOCUMENTO NACIONAL DE IDENTIDAD", "6" => "REGISTRO ÚNICO DE CONTRIBUYENTES", "4" => "CARNET DE EXTRANJERÍA", "7" => "PASAPORTE", _ => "DOCUMENTO"
    };

    private static string UnidadTexto(string c) => c switch { "NIU" => "UNIDAD (NIU)", "KGM" => "KILOGRAMO (KGM)", "ZZ" => "SERVICIO (ZZ)", _ => c };
}
