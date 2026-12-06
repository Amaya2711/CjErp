import { httpClient } from "@cjerp/shared";

/** Endpoint real: CjERP.Api/Controllers/Mobile/MobileLogisticaAccesoController.cs (GET menus). */
export type MenusPermitidos = { despachos: boolean; envios: boolean; excedentes: boolean; recojer: boolean };

export const consultarMenusPermitidos = () => httpClient.get<MenusPermitidos>("/mobile/logistica/menus");
