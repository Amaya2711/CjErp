using System.Globalization;
using System.Xml.Linq;
using CjERP.Application.DTOs;

namespace CjERP.Infrastructure.Services.Sunat.Gre;

/// <summary>
/// Genera el XML UBL 2.1 <c>DespatchAdvice</c> de la GRE remitente (tipo 09), modalidad de traslado PUBLICO (01), segun la guia de
/// elaboracion de SUNAT. PV: validar contra el esquema/reglas de SUNAT con un envio real; la modalidad privada (vehiculo y conductor) no esta implementada.
/// </summary>
public static class GreXmlBuilder
{
    private static readonly XNamespace Ns = "urn:oasis:names:specification:ubl:schema:xsd:DespatchAdvice-2";
    private static readonly XNamespace Cac = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
    private static readonly XNamespace Cbc = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
    private static readonly XNamespace Ext = "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2";
    private static readonly XNamespace Ds = "http://www.w3.org/2000/09/xmldsig#";
    private const string CatUri = "urn:pe:gob:sunat:cpe:see:gem:catalogos:";

    /// <summary>Nombre base del comprobante: RUC-09-SERIE-NUMERO.</summary>
    public static string NombreBase(string ruc, string serie, int numero) => $"{ruc}-09-{serie}-{numero}";

    public static XDocument Construir(GreGuiaDto g)
    {
        if (g.Numero is null) throw new InvalidOperationException("La guia no tiene numero asignado.");
        if (g.ModalidadCodigo != "01")
            throw new InvalidOperationException("Por ahora solo esta implementada la modalidad de traslado PUBLICO (01). La modalidad privada (vehiculo y conductor) esta pendiente.");
        if (string.IsNullOrWhiteSpace(g.TransportistaRuc) || string.IsNullOrWhiteSpace(g.TransportistaNombre))
            throw new InvalidOperationException("En modalidad publica se requiere RUC y razon social del transportista.");

        var emision = g.FechaEmision ?? DateTime.Now;
        var id = $"{g.Serie}-{g.Numero}";

        var raiz = new XElement(Ns + "DespatchAdvice",
            new XAttribute(XNamespace.Xmlns + "cac", Cac),
            new XAttribute(XNamespace.Xmlns + "cbc", Cbc),
            new XAttribute(XNamespace.Xmlns + "ext", Ext),
            new XAttribute(XNamespace.Xmlns + "ds", Ds),
            new XElement(Ext + "UBLExtensions", new XElement(Ext + "UBLExtension", new XElement(Ext + "ExtensionContent"))),
            new XElement(Cbc + "UBLVersionID", "2.1"),
            new XElement(Cbc + "CustomizationID", "2.0"),
            new XElement(Cbc + "ID", id),
            new XElement(Cbc + "IssueDate", emision.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)),
            new XElement(Cbc + "IssueTime", emision.ToString("HH:mm:ss", CultureInfo.InvariantCulture)),
            new XElement(Cbc + "DespatchAdviceTypeCode", "09"));

        if (!string.IsNullOrWhiteSpace(g.Observaciones))
            raiz.Add(new XElement(Cbc + "Note", new XCData(g.Observaciones.Trim())));

        raiz.Add(
            new XElement(Cac + "Signature",
                new XElement(Cbc + "ID", id),
                new XElement(Cac + "SignatoryParty",
                    new XElement(Cac + "PartyIdentification", new XElement(Cbc + "ID", g.RucEmisor)),
                    new XElement(Cac + "PartyName", new XElement(Cbc + "Name", new XCData(g.RazonSocialEmisor)))),
                new XElement(Cac + "DigitalSignatureAttachment",
                    new XElement(Cac + "ExternalReference", new XElement(Cbc + "URI", "#SignatureSP")))),
            new XElement(Cac + "DespatchSupplierParty",
                new XElement(Cbc + "CustomerAssignedAccountID", new XAttribute("schemeID", "6"), g.RucEmisor),
                new XElement(Cac + "Party",
                    new XElement(Cac + "PartyLegalEntity", new XElement(Cbc + "RegistrationName", new XCData(g.RazonSocialEmisor))))),
            new XElement(Cac + "DeliveryCustomerParty",
                new XElement(Cbc + "CustomerAssignedAccountID", new XAttribute("schemeID", g.DestinatarioTipoDoc), g.DestinatarioNroDoc),
                new XElement(Cac + "Party",
                    new XElement(Cac + "PartyLegalEntity", new XElement(Cbc + "RegistrationName", new XCData(g.DestinatarioNombre))))));

        var envio = new XElement(Cac + "Shipment",
            new XElement(Cbc + "ID", "SUNAT_Envio"),
            new XElement(Cbc + "HandlingCode",
                new XAttribute("listAgencyName", "PE:SUNAT"), new XAttribute("listName", "Motivo de traslado"), new XAttribute("listURI", CatUri + "catalogo20"),
                g.MotivoCodigo));
        if (!string.IsNullOrWhiteSpace(g.MotivoDescripcion))
            envio.Add(new XElement(Cbc + "HandlingInstructions", new XCData(g.MotivoDescripcion.Trim())));
        envio.Add(
            new XElement(Cbc + "GrossWeightMeasure", new XAttribute("unitCode", g.UnidadPeso), g.PesoBrutoTotal.ToString("0.###", CultureInfo.InvariantCulture)),
            new XElement(Cbc + "SplitConsignmentIndicator", "false"),
            new XElement(Cac + "ShipmentStage",
                new XElement(Cbc + "TransportModeCode",
                    new XAttribute("listName", "Modalidad de traslado"), new XAttribute("listAgencyName", "PE:SUNAT"), new XAttribute("listURI", CatUri + "catalogo18"),
                    g.ModalidadCodigo),
                new XElement(Cac + "TransitPeriod", new XElement(Cbc + "StartDate", g.FechaTraslado)),
                new XElement(Cac + "CarrierParty",
                    new XElement(Cac + "PartyIdentification", new XElement(Cbc + "ID", new XAttribute("schemeID", "6"), g.TransportistaRuc)),
                    new XElement(Cac + "PartyLegalEntity",
                        new XElement(Cbc + "RegistrationName", new XCData(g.TransportistaNombre!)),
                        string.IsNullOrWhiteSpace(g.TransportistaMtc) ? null : new XElement(Cbc + "CompanyID", g.TransportistaMtc)))),
            new XElement(Cac + "Delivery",
                Direccion(Cac + "DeliveryAddress", g.LlegadaUbigeo, g.LlegadaDireccion),
                new XElement(Cac + "Despatch", Direccion(Cac + "DespatchAddress", g.PartidaUbigeo, g.PartidaDireccion))));
        raiz.Add(envio);

        foreach (var d in g.Detalle.OrderBy(x => x.Item))
        {
            var item = new XElement(Cac + "Item", new XElement(Cbc + "Description", new XCData(d.Descripcion)));
            if (!string.IsNullOrWhiteSpace(d.CodigoBien))
                item.Add(new XElement(Cac + "SellersItemIdentification", new XElement(Cbc + "ID", d.CodigoBien)));
            raiz.Add(new XElement(Cac + "DespatchLine",
                new XElement(Cbc + "ID", d.Item.ToString(CultureInfo.InvariantCulture)),
                new XElement(Cbc + "DeliveredQuantity", new XAttribute("unitCode", d.UnidadCodigo), d.Cantidad.ToString("0.###", CultureInfo.InvariantCulture)),
                new XElement(Cac + "OrderLineReference", new XElement(Cbc + "LineID", d.Item.ToString(CultureInfo.InvariantCulture))),
                item));
        }

        return new XDocument(new XDeclaration("1.0", "UTF-8", null), raiz);
    }

    private static XElement Direccion(XName nombre, string ubigeo, string direccion) =>
        new(nombre,
            new XElement(Cbc + "ID", new XAttribute("schemeAgencyName", "PE:INEI"), new XAttribute("schemeName", "Ubigeos"), ubigeo),
            new XElement(Cac + "AddressLine", new XElement(Cbc + "Line", new XCData(direccion))));
}
