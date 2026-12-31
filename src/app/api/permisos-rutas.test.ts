/**
 * Revisión de permisos (27/11/2026): rutas que solo pedían sesión y ahora
 * exigen un permiso. Este test fija el permiso de cada una para que no se
 * pierda en un refactor.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import {
  ALL_PERMISSIONS,
  GET_PERMISSIONS,
  PAGE_PERMISSIONS,
  SET_PERMISSIONS,
} from "@/lib/constants/comprobantes";
import * as certificados from "./configuracion/fiscal/certificados/route";
import * as puntosVenta from "./configuracion/fiscal/puntos-venta/route";
import * as politicaFiscal from "./configuracion/fiscal/politica/route";
import * as oportunidadFiscal from "./facturacion/politica-autorizacion/route";
import * as arcaVerificar from "./configuracion/fiscal/arca/verificar/route";
import * as comprobantes from "./comprobantes/route";
import * as resumenComprobantes from "./comprobantes/resumen/route";
import * as actividadFiscal from "./facturacion/actividad/route";
import * as dashboardArca from "./dashboard/arca/route";
import * as enlaceComprobante from "./comprobantes/enlace/route";
import * as devolucion from "./comprobantes/devolucion/route";
import * as notaCredito from "./comprobantes/nota-credito/route";
import * as reprocesar from "./facturacion/electronica/[id]/reprocesar/route";
import * as verificarFiscal from "./facturacion/electronica/[id]/verificar/route";
import * as recuperarFiscal from "./facturacion/electronica/[id]/recuperar/route";
import * as resolverFiscal from "./facturacion/electronica/[id]/resolver/route";
import * as intentosFiscal from "./facturacion/electronica/[id]/intentos/route";
import * as bulkReprocesar from "./facturacion/electronica/bulk-reprocesar/route";
import * as lotesFiscales from "./facturacion/lotes/[id]/route";
import * as listaLotes from "./facturacion/lotes/route";
import * as previaLote from "./facturacion/lotes/previa/route";
import * as verificarLote from "./facturacion/lotes/verificar/route";
import * as onboarding from "./onboarding/complete/route";
import * as plataformasPago from "./plataformas-pago/route";
import * as tarjetas from "./tarjetas/route";
import * as articulosBase from "./articulos-base/route";
import * as tenant from "./tenant/route";
import * as roles from "./roles/route";
import * as empleados from "./empleados/route";
import * as cajasAbiertas from "./cajas/abiertas/route";
import * as cajasConsolidado from "./cajas/consolidado/route";
import * as perfilProveedor from "./portal-proveedor/perfil/route";
import * as vinculosProveedor from "./portal-proveedor/vinculos/route";
import * as seguidoresProveedor from "./portal-proveedor/seguidores/route";
import * as invitacionesProveedor from "./portal-proveedor/invitaciones/route";
import * as publicacionesProveedor from "./portal-proveedor/publicaciones/route";
import * as preventistasPreventa from "./portal-proveedor/preventa/preventistas/route";
import * as zonasVenta from "./portal-proveedor/preventa/zonas/route";
import * as carteraPreventa from "./portal-proveedor/preventa/cartera/route";
import * as rutaPreventa from "./portal-proveedor/preventa/ruta/route";
import * as ubicacionPreventa from "./portal-proveedor/preventa/ubicacion/route";
import * as panelPreventa from "./portal-proveedor/preventa/panel/route";
import * as visitasPreventa from "./portal-proveedor/preventa/visitas/route";
import * as cargasPreventa from "./portal-proveedor/preventa/cargas/route";
import * as rutaCalle from "./calle/ruta/route";
import * as miCargaCalle from "./calle/carga/route";
import * as clientesCalle from "./calle/clientes/route";
import * as fichaCalle from "./calle/clientes/[id]/route";
import * as ubicacionCalle from "./calle/clientes/[id]/ubicacion/route";
import * as visitasCalle from "./calle/visitas/route";
import * as articulosCalle from "./calle/articulos/route";
import * as pedidosCalle from "./calle/pedidos/route";
import * as pedidoCalle from "./calle/pedidos/[id]/route";
import * as enlacePedidoCalle from "./calle/pedidos/[id]/enlace/route";
import * as cargasCalle from "./calle/cargas/route";
import * as cargaCalle from "./calle/cargas/[id]/route";
import * as paradaCalle from "./calle/paradas/[id]/route";
import * as cobrosCalle from "./calle/cobros/route";
import * as enlaceCobroCalle from "./calle/cobros/[id]/enlace/route";
import * as autoventaCalle from "./calle/autoventa/route";
import * as clientesAutoventaCalle from "./calle/autoventa/clientes/route";
import * as altasCalle from "./portal-proveedor/preventa/altas/route";
import * as gastosCalle from "./calle/gastos/route";
import * as rendicionCalle from "./calle/rendicion/route";
import * as rendiciones from "./rendiciones/route";
import * as cambioCalle from "./rendiciones/cambio/route";
import * as anularCobroCalle from "./rendiciones/cobros/[id]/route";
import * as repartidores from "./portal-proveedor/entregas/repartidores/route";
import * as zonasReparto from "./portal-proveedor/reparto/zonas/route";
import * as configuracionReparto from "./portal-proveedor/reparto/configuracion/route";
import * as vistaPreviaReparto from "./portal-proveedor/reparto/vista-previa/route";
import * as imprimirCarga from "./portal-proveedor/entregas/cargas/[id]/imprimir/route";
import * as entregasLista from "./portal-proveedor/entregas/route";
import * as entregasCargas from "./portal-proveedor/entregas/cargas/route";
import * as entregasParadas from "./portal-proveedor/entregas/paradas/route";
import * as entregasLocal from "./portal-proveedor/entregas/local/route";
import * as buscarProveedor from "./marketplace/proveedores/buscar/route";
import * as vinculosTienda from "./marketplace/vinculos/route";
import * as invitacionTienda from "./marketplace/invitaciones/[token]/route";
import * as sucursalesTienda from "./marketplace/sucursales/route";
import * as catalogoTienda from "./marketplace/catalogo/route";
import * as proveedorTienda from "./marketplace/proveedores/[id]/route";
import * as seguirProveedor from "./marketplace/proveedores/[id]/seguir/route";
import * as preferenciasProveedor from "./marketplace/proveedores/[id]/preferencias/route";
import * as avisosReposicion from "./marketplace/avisos-reposicion/route";
import * as novedadesTienda from "./marketplace/novedades/route";
import * as comunicadosProveedor from "./portal-proveedor/comunicados/route";
import * as audienciaComunicado from "./portal-proveedor/comunicados/audiencia/route";
import * as imagenComunicado from "./portal-proveedor/comunicados/imagen/route";
import * as promocionesProveedor from "./portal-proveedor/promociones/route";
import * as superposicionesPromocion from "./portal-proveedor/promociones/superposiciones/route";
import * as proveedoresSeguidos from "./marketplace/seguidos/route";
import * as categoriasMarketplace from "./marketplace/categorias/route";
import * as categoriasProveedor from "./portal-proveedor/categorias/route";
import * as bajaRubro from "./portal-proveedor/rubros/baja/route";
import * as explorarProductos from "./marketplace/productos/route";
import * as promocionesTienda from "./marketplace/promociones/route";
import * as explorarProveedores from "./marketplace/proveedores/route";
import * as verificacionPerfil from "./portal-proveedor/perfil/verificacion/route";
import * as carritoTienda from "./marketplace/carrito/validar/route";
import * as pedidosTienda from "./marketplace/pedidos/route";
import * as pedidosProveedor from "./portal-proveedor/pedidos/route";
import * as resumenPedidosProveedor from "./portal-proveedor/pedidos/resumen/route";
import * as pedidosParaFacturar from "./caja/pedidos-para-facturar/route";
import * as pendientesEntregas from "./caja/pendientes-entregas/route";
import * as pedidoDesdeFactura from "./portal-proveedor/pedidos/desde-factura/route";
import * as recepcionTienda from "./marketplace/pedidos/[id]/recepcion/route";
import * as pagoTienda from "./marketplace/pedidos/[id]/pago/route";
import * as notaCreditoTienda from "./marketplace/pedidos/[id]/nota-credito/route";
import * as asociacionesTienda from "./marketplace/asociaciones/route";
import * as actualizarPrecios from "./precios/actualizar-masivo/route";
import * as vistaPreviaPrecios from "./precios/actualizar-masivo/vista-previa/route";
import * as cambiosPrecio from "./precios/cambios/route";
import * as transferencias from "./sucursales/transferencias/route";
import * as transferencia from "./sucursales/transferencias/[id]/route";
import * as imprimirTransferencia from "./sucursales/transferencias/[id]/imprimir/route";
import * as destinosTransferencia from "./sucursales/transferencias/destinos/route";
import * as articulosTransferencia from "./sucursales/transferencias/articulos/route";
import * as sugerenciaTransferencia from "./sucursales/transferencias/sugerencia/route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: {} }));
// FISC-003 T10: el tablero ARCA releería permisos y sucursal de la base; acá se mockea el resolver
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));

const req = (method: string) =>
  new NextRequest("http://localhost/api/x", { method, body: method === "GET" || method === "DELETE" ? undefined : "{}" });

type Handler = (req: NextRequest, ctx?: unknown) => Promise<Response>;

/** Rutas con `[token]`: se les pasan los params como en Next. */
const conToken =
  (handler: (req: NextRequest, ctx: { params: Promise<{ token: string }> }) => Promise<Response>): Handler =>
  (r) => handler(r, { params: Promise.resolve({ token: "tokenDePrueba" }) });

/** Rutas con `[id]`: se les pasan los params como en Next. */
const conId =
  (handler: (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>): Handler =>
  (r) => handler(r, { params: Promise.resolve({ id: "1" }) });

const casos: [string, Handler, string, string][] = [
  ["POST certificados ARCA", certificados.POST, "POST", SET_PERMISSIONS.CONFIGURACION],
  ["DELETE certificados ARCA", certificados.DELETE, "DELETE", SET_PERMISSIONS.CONFIGURACION],
  ["GET puntos de venta", puntosVenta.GET, "GET", GET_PERMISSIONS.CONFIGURACION],
  ["PUT puntos de venta", puntosVenta.PUT, "PUT", SET_PERMISSIONS.CONFIGURACION],
  // SPEC-FISC-005: política de autorización en ARCA y control de las notas
  ["GET política de autorización", politicaFiscal.GET, "GET", GET_PERMISSIONS.CONFIGURACION],
  ["PUT política de autorización", politicaFiscal.PUT, "PUT", SET_PERMISSIONS.CONFIGURACION],
  ["GET oportunidad de autorización", oportunidadFiscal.GET, "GET", SET_PERMISSIONS.VENTAS],
  ["GET plataformas de pago", plataformasPago.GET, "GET", GET_PERMISSIONS.CONFIGURACION],
  ["POST plataformas de pago", plataformasPago.POST, "POST", SET_PERMISSIONS.CONFIGURACION],
  ["PATCH plataformas de pago", plataformasPago.PATCH, "PATCH", SET_PERMISSIONS.CONFIGURACION],
  ["DELETE plataformas de pago", plataformasPago.DELETE, "DELETE", SET_PERMISSIONS.CONFIGURACION],
  ["GET tarjetas", tarjetas.GET, "GET", GET_PERMISSIONS.CONFIGURACION],
  ["POST tarjetas", tarjetas.POST, "POST", SET_PERMISSIONS.CONFIGURACION],
  ["PATCH tarjetas", tarjetas.PATCH, "PATCH", SET_PERMISSIONS.CONFIGURACION],
  ["DELETE tarjetas", tarjetas.DELETE, "DELETE", SET_PERMISSIONS.CONFIGURACION],
  ["GET verificar ARCA", arcaVerificar.GET, "GET", GET_PERMISSIONS.CONFIGURACION],
  // FISC-003 T10: corregir fecha/tipo pasa de ventas:set a comprobantes:set (además se valida la sucursal del comprobante)
  ["PATCH comprobante rechazado", comprobantes.PATCH, "PATCH", SET_PERMISSIONS.COMPROBANTES],
  // SPEC-FISC-004: sin id es el listado. El detalle acepta ventas:get O comprobantes:get (route.listado.test.ts)
  ["GET listado de comprobantes", comprobantes.GET, "GET", GET_PERMISSIONS.COMPROBANTES],
  ["GET contadores de comprobantes", resumenComprobantes.GET, "GET", GET_PERMISSIONS.COMPROBANTES],
  ["GET lotes fiscales", listaLotes.GET, "GET", GET_PERMISSIONS.COMPROBANTES],
  // Con accion "autorizar" pide además comprobantes:set (previa/route.test.ts)
  ["POST pre-resumen de un lote", previaLote.POST, "POST", GET_PERMISSIONS.COMPROBANTES],
  ["POST verificación masiva", verificarLote.POST, "POST", GET_PERMISSIONS.COMPROBANTES],
  ["GET actividad fiscal individual", actividadFiscal.GET, "GET", GET_PERMISSIONS.COMPROBANTES],
  ["GET link del comprobante", enlaceComprobante.GET, "GET", GET_PERMISSIONS.VENTAS],
  ["POST link del comprobante", enlaceComprobante.POST, "POST", SET_PERMISSIONS.VENTAS],
  ["DELETE link del comprobante", enlaceComprobante.DELETE, "DELETE", SET_PERMISSIONS.VENTAS],
  ["POST devolución", devolucion.POST, "POST", SET_PERMISSIONS.VENTAS],
  ["GET lo devuelto por renglón", devolucion.GET, "GET", GET_PERMISSIONS.VENTAS],
  ["POST nota de crédito", notaCredito.POST, "POST", SET_PERMISSIONS.VENTAS],
  // FISC-003 T08: las rutas individuales de facturación electrónica; además del permiso de sesión,
  // cada una relee capacidades y acceso a la sucursal DEL comprobante (ver sus tests)
  [
    "POST reprocesar factura",
    (r) => (reprocesar.POST as Handler)(r, { params: Promise.resolve({ id: "1" }) }),
    "POST",
    SET_PERMISSIONS.COMPROBANTES,
  ],
  [
    "POST verificar en ARCA",
    (r) => (verificarFiscal.POST as Handler)(r, { params: Promise.resolve({ id: "1" }) }),
    "POST",
    GET_PERMISSIONS.COMPROBANTES,
  ],
  [
    "POST recuperar autorización",
    (r) => (recuperarFiscal.POST as Handler)(r, { params: Promise.resolve({ id: "1" }) }),
    "POST",
    SET_PERMISSIONS.COMPROBANTES,
  ],
  [
    "POST resolver inconsistencia",
    (r) => (resolverFiscal.POST as Handler)(r, { params: Promise.resolve({ id: "1" }) }),
    "POST",
    SET_PERMISSIONS.FACTURACION_SUPERVISION,
  ],
  [
    "GET historial fiscal (intentos)",
    (r) => (intentosFiscal.GET as Handler)(r, { params: Promise.resolve({ id: "1" }) }),
    "GET",
    GET_PERMISSIONS.COMPROBANTES,
  ],
  // FISC-003 T09: el masivo crea un lote (comprobantes:set, ya no ventas:set); su progreso y su
  // cancelación tienen permiso propio. `POST /api/facturacion/lotes/[id]/continuar` y
  // `GET /api/cron/lotes-fiscales` NO están acá a propósito: no usan sesión, se firman con
  // CRON_SECRET (ver sus tests: 401 sin firma).
  ["POST reprocesar en lote (crea un lote)", bulkReprocesar.POST, "POST", SET_PERMISSIONS.COMPROBANTES],
  [
    "GET progreso del lote",
    (r) => (lotesFiscales.GET as Handler)(r, { params: Promise.resolve({ id: "1" }) }),
    "GET",
    GET_PERMISSIONS.COMPROBANTES,
  ],
  [
    "PATCH cancelar lote",
    (r) => (lotesFiscales.PATCH as Handler)(r, { params: Promise.resolve({ id: "1" }) }),
    "PATCH",
    SET_PERMISSIONS.COMPROBANTES,
  ],
  ["POST completar onboarding", onboarding.POST, "POST", SET_PERMISSIONS.CONFIGURACION],
  // PREC-001 T04: del núcleo, sin filtro por tipo de comercio
  ["PATCH actualizar precios", actualizarPrecios.PATCH, "PATCH", SET_PERMISSIONS.PRODUCTOS],
  ["POST vista previa de precios", vistaPreviaPrecios.POST, "POST", GET_PERMISSIONS.PRODUCTOS],
  ["GET cambios de precio", cambiosPrecio.GET, "GET", GET_PERMISSIONS.PRODUCTOS],
  ["PATCH cambio de precio", cambiosPrecio.PATCH, "PATCH", SET_PERMISSIONS.PRODUCTOS],
  ["GET base común de artículos", articulosBase.GET, "GET", SET_PERMISSIONS.PRODUCTOS],
  ["PUT nombre del comercio", tenant.PUT, "PUT", SET_PERMISSIONS.CONFIGURACION],
  // CAJA-001 T04: el cambio de permisos y la baja de un rol toman el lock auth-rol
  ["PATCH rol (cambio de permisos)", roles.PATCH, "PATCH", SET_PERMISSIONS.EMPLEADOS],
  ["DELETE rol", roles.DELETE, "DELETE", SET_PERMISSIONS.EMPLEADOS],
  // CAJA-001 T14: alta, cambio de rol/sucursales, bloqueo y baja de usuario toman auth-usuario
  ["POST empleado (alta con rol/sucursales)", empleados.POST, "POST", SET_PERMISSIONS.EMPLEADOS],
  ["PUT empleado (cambio de rol/sucursales)", empleados.PUT, "PUT", SET_PERMISSIONS.EMPLEADOS],
  ["PATCH empleado (bloqueo/desbloqueo)", empleados.PATCH, "PATCH", SET_PERMISSIONS.EMPLEADOS],
  ["DELETE empleado (baja)", empleados.DELETE, "DELETE", SET_PERMISSIONS.EMPLEADOS],
  // CAJA-002 T08: monitor y consolidados de supervisión (sólo lectura). Además del
  // permiso de sesión, el alcance se relee de la base (page+get, ADMIN/SUPERADMIN).
  ["GET monitor de cajas abiertas", cajasAbiertas.GET, "GET", GET_PERMISSIONS.CAJA_SUPERVISION],
  ["GET consolidado de cajas", cajasConsolidado.GET, "GET", GET_PERMISSIONS.CAJA_SUPERVISION],
  // PROV-003 T05: vínculos e invitaciones del proveedor (además piden tipoComercio PROVEEDOR)
  ["GET vínculos del proveedor", vinculosProveedor.GET, "GET", GET_PERMISSIONS.VINCULOS],
  ["PATCH vínculo del proveedor", vinculosProveedor.PATCH, "PATCH", SET_PERMISSIONS.VINCULOS],
  ["GET invitaciones del proveedor", invitacionesProveedor.GET, "GET", GET_PERMISSIONS.VINCULOS],
  ["POST invitación del proveedor", invitacionesProveedor.POST, "POST", SET_PERMISSIONS.VINCULOS],
  ["DELETE invitación del proveedor", invitacionesProveedor.DELETE, "DELETE", SET_PERMISSIONS.VINCULOS],
  // PROV-004 T04: publicaciones del proveedor (además piden tipoComercio PROVEEDOR)
  ["GET publicaciones del proveedor", publicacionesProveedor.GET, "GET", GET_PERMISSIONS.PUBLICACIONES],
  ["POST publicar artículos", publicacionesProveedor.POST, "POST", SET_PERMISSIONS.PUBLICACIONES],
  ["PATCH publicación (edición y masivo)", publicacionesProveedor.PATCH, "PATCH", SET_PERMISSIONS.PUBLICACIONES],
  ["DELETE publicación (quitar/volver a publicar)", publicacionesProveedor.DELETE, "DELETE", SET_PERMISSIONS.PUBLICACIONES],
  // PROV-007 T05: reparto del proveedor (además piden tipoComercio PROVEEDOR)
  ["GET zonas de reparto", zonasReparto.GET, "GET", GET_PERMISSIONS.REPARTO],
  ["POST zona de reparto", zonasReparto.POST, "POST", SET_PERMISSIONS.REPARTO],
  ["PATCH zona de reparto", zonasReparto.PATCH, "PATCH", SET_PERMISSIONS.REPARTO],
  ["DELETE zona de reparto", zonasReparto.DELETE, "DELETE", SET_PERMISSIONS.REPARTO],
  ["GET configuración de reparto", configuracionReparto.GET, "GET", GET_PERMISSIONS.REPARTO],
  ["PUT configuración de reparto", configuracionReparto.PUT, "PUT", SET_PERMISSIONS.REPARTO],
  ["GET vista previa de reparto", vistaPreviaReparto.GET, "GET", GET_PERMISSIONS.REPARTO],
  ["GET imprimir hoja de carga", conId(imprimirCarga.GET), "GET", GET_PERMISSIONS.ENTREGAS],
  ["GET pedidos para entregar", entregasLista.GET, "GET", GET_PERMISSIONS.ENTREGAS],
  ["GET cargas", entregasCargas.GET, "GET", GET_PERMISSIONS.ENTREGAS],
  ["POST armar carga", entregasCargas.POST, "POST", SET_PERMISSIONS.ENTREGAS],
  ["PATCH carga", entregasCargas.PATCH, "PATCH", SET_PERMISSIONS.ENTREGAS],
  ["PATCH parada", entregasParadas.PATCH, "PATCH", SET_PERMISSIONS.ENTREGAS],
  ["POST entregar en el local", entregasLocal.POST, "POST", SET_PERMISSIONS.ENTREGAS],
  // PROV-003 T06: marketplace de la tienda (además piden tipoComercio TIENDA)
  ["GET buscar proveedor por CUIT", buscarProveedor.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  ["GET vínculos de la tienda", vinculosTienda.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  ["POST solicitud de la tienda", vinculosTienda.POST, "POST", SET_PERMISSIONS.MARKETPLACE],
  ["PATCH vínculo de la tienda", vinculosTienda.PATCH, "PATCH", SET_PERMISSIONS.MARKETPLACE],
  ["GET invitación (tienda)", conToken(invitacionTienda.GET), "GET", GET_PERMISSIONS.MARKETPLACE],
  ["POST aceptar invitación", conToken(invitacionTienda.POST), "POST", SET_PERMISSIONS.MARKETPLACE],
  ["GET sucursales de entrega", sucursalesTienda.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  // Transferencias de stock (SPEC-STOCK-001 D11): permiso propio, no `sucursales:*`
  ["GET transferencias", transferencias.GET, "GET", GET_PERMISSIONS.TRANSFERENCIAS],
  ["POST transferencia", transferencias.POST, "POST", SET_PERMISSIONS.TRANSFERENCIAS],
  ["PATCH transferencia", conId(transferencia.PATCH), "PATCH", SET_PERMISSIONS.TRANSFERENCIAS],
  ["GET hoja de transferencia", conId(imprimirTransferencia.GET), "GET", GET_PERMISSIONS.TRANSFERENCIAS],
  ["GET destinos de transferencia", destinosTransferencia.GET, "GET", GET_PERMISSIONS.TRANSFERENCIAS],
  ["GET artículos para transferir", articulosTransferencia.GET, "GET", GET_PERMISSIONS.TRANSFERENCIAS],
  ["GET sugerencia de transferencia", sugerenciaTransferencia.GET, "GET", GET_PERMISSIONS.TRANSFERENCIAS],
  // PROV-004 T06: catálogo de la tienda y página del proveedor
  ["GET catálogo de la tienda", catalogoTienda.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  ["GET página del proveedor", conId(proveedorTienda.GET), "GET", GET_PERMISSIONS.MARKETPLACE],
  ["GET explorar proveedores", explorarProveedores.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  // PROV-012 T04: seguir proveedores (tipoComercio TIENDA)
  ["POST seguir proveedor", conId(seguirProveedor.POST), "POST", SET_PERMISSIONS.MARKETPLACE],
  ["DELETE dejar de seguir proveedor", conId(seguirProveedor.DELETE), "DELETE", SET_PERMISSIONS.MARKETPLACE],
  ["PATCH preferencias de seguimiento", conId(preferenciasProveedor.PATCH), "PATCH", SET_PERMISSIONS.MARKETPLACE],
  ["GET proveedores que sigo", proveedoresSeguidos.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  // PROV-012 T07: seguidores del proveedor (tipoComercio PROVEEDOR)
  ["GET seguidores del proveedor", seguidoresProveedor.GET, "GET", GET_PERMISSIONS.COMUNICADOS],
  ["POST invitar a ser cliente", seguidoresProveedor.POST, "POST", SET_PERMISSIONS.COMUNICADOS],
  // PROV-012 T06 y T08: comunicados del proveedor y novedades de la tienda
  ["GET comunicados", comunicadosProveedor.GET, "GET", GET_PERMISSIONS.COMUNICADOS],
  ["POST comunicado", comunicadosProveedor.POST, "POST", SET_PERMISSIONS.COMUNICADOS],
  ["PATCH comunicado", comunicadosProveedor.PATCH, "PATCH", SET_PERMISSIONS.COMUNICADOS],
  ["DELETE comunicado", comunicadosProveedor.DELETE, "DELETE", SET_PERMISSIONS.COMUNICADOS],
  ["POST audiencia del comunicado", audienciaComunicado.POST, "POST", GET_PERMISSIONS.COMUNICADOS],
  ["POST imagen del comunicado", imagenComunicado.POST, "POST", SET_PERMISSIONS.COMUNICADOS],
  // CALLE-001: preventa (tipoComercio PROVEEDOR)
  ["GET preventistas", preventistasPreventa.GET, "GET", GET_PERMISSIONS.PREVENTA],
  ["PATCH acceso al depósito", preventistasPreventa.PATCH, "PATCH", SET_PERMISSIONS.PREVENTA],
  ["GET zonas de venta", zonasVenta.GET, "GET", GET_PERMISSIONS.PREVENTA],
  ["POST zona de venta", zonasVenta.POST, "POST", SET_PERMISSIONS.PREVENTA],
  ["PATCH zona de venta", zonasVenta.PATCH, "PATCH", SET_PERMISSIONS.PREVENTA],
  ["DELETE zona de venta", zonasVenta.DELETE, "DELETE", SET_PERMISSIONS.PREVENTA],
  ["GET cartera", carteraPreventa.GET, "GET", GET_PERMISSIONS.PREVENTA],
  ["PATCH cartera", carteraPreventa.PATCH, "PATCH", SET_PERMISSIONS.PREVENTA],
  ["GET ruta del día", rutaPreventa.GET, "GET", GET_PERMISSIONS.PREVENTA],
  ["PATCH orden de la ruta", rutaPreventa.PATCH, "PATCH", SET_PERMISSIONS.PREVENTA],
  ["GET centro del mapa", ubicacionPreventa.GET, "GET", GET_PERMISSIONS.PREVENTA],
  ["POST ubicación de un cliente", ubicacionPreventa.POST, "POST", SET_PERMISSIONS.PREVENTA],
  ["GET panel de preventa", panelPreventa.GET, "GET", GET_PERMISSIONS.PREVENTA],
  ["GET visitas del día", visitasPreventa.GET, "GET", GET_PERMISSIONS.PREVENTA],
  ["GET cargas de los preventistas", cargasPreventa.GET, "GET", GET_PERMISSIONS.PREVENTA],
  ["POST salida de una carga", cargasPreventa.POST, "POST", SET_PERMISSIONS.PREVENTA],
  ["PATCH vuelta de una carga", cargasPreventa.PATCH, "PATCH", SET_PERMISSIONS.PREVENTA],
  // CALLE-002: el preventista en la calle (tipoComercio PROVEEDOR)
  ["GET mi carga", miCargaCalle.GET, "GET", GET_PERMISSIONS.CALLE_PREVENTA],
  ["GET ruta de hoy", rutaCalle.GET, "GET", GET_PERMISSIONS.CALLE_PREVENTA],
  ["GET clientes de mi cartera", clientesCalle.GET, "GET", GET_PERMISSIONS.CALLE_PREVENTA],
  ["GET ficha del cliente", conId(fichaCalle.GET), "GET", GET_PERMISSIONS.CALLE_PREVENTA],
  ["PUT ubicación del cliente", conId(ubicacionCalle.PUT), "PUT", SET_PERMISSIONS.CALLE_PREVENTA],
  ["POST visita", visitasCalle.POST, "POST", SET_PERMISSIONS.CALLE_PREVENTA],
  ["GET artículos para un cliente", articulosCalle.GET, "GET", GET_PERMISSIONS.CALLE_PREVENTA],
  ["GET mis pedidos", pedidosCalle.GET, "GET", GET_PERMISSIONS.CALLE_PREVENTA],
  ["POST pedido del preventista", pedidosCalle.POST, "POST", SET_PERMISSIONS.CALLE_PREVENTA],
  ["GET pedido", conId(pedidoCalle.GET), "GET", GET_PERMISSIONS.CALLE_PREVENTA],
  ["PATCH agregar a un pedido", conId(pedidoCalle.PATCH), "PATCH", SET_PERMISSIONS.CALLE_PREVENTA],
  ["POST link del remito o la factura", conId(enlacePedidoCalle.POST), "POST", SET_PERMISSIONS.CALLE_PREVENTA],
  // CALLE-004: autoventa
  ["GET artículos de la carga", autoventaCalle.GET, "GET", GET_PERMISSIONS.CALLE_AUTOVENTA],
  ["POST autoventa", autoventaCalle.POST, "POST", SET_PERMISSIONS.CALLE_AUTOVENTA],
  ["GET clientes para vender", clientesAutoventaCalle.GET, "GET", GET_PERMISSIONS.CALLE_AUTOVENTA],
  ["POST alta rápida", clientesAutoventaCalle.POST, "POST", SET_PERMISSIONS.CALLE_AUTOVENTA],
  ["GET clientes nuevos de la calle", altasCalle.GET, "GET", GET_PERMISSIONS.PREVENTA],
  ["PATCH cliente nuevo revisado", altasCalle.PATCH, "PATCH", SET_PERMISSIONS.PREVENTA],
  // CALLE-003: el repartidor y los cobros a rendir. Cobrar, gastar y rendir aceptan los dos roles
  ["GET mis cargas", cargasCalle.GET, "GET", GET_PERMISSIONS.CALLE_REPARTO],
  ["GET una carga mía", conId(cargaCalle.GET), "GET", GET_PERMISSIONS.CALLE_REPARTO],
  ["PATCH salir con la carga", conId(cargaCalle.PATCH), "PATCH", SET_PERMISSIONS.CALLE_REPARTO],
  ["GET una parada mía", conId(paradaCalle.GET), "GET", GET_PERMISSIONS.CALLE_REPARTO],
  ["PATCH marcar mi parada", conId(paradaCalle.PATCH), "PATCH", SET_PERMISSIONS.CALLE_REPARTO],
  ["GET lo que debe un cliente", cobrosCalle.GET, "GET", SET_PERMISSIONS.CALLE_PREVENTA],
  ["POST cobro a rendir", cobrosCalle.POST, "POST", SET_PERMISSIONS.CALLE_PREVENTA],
  ["POST link de mi recibo", conId(enlaceCobroCalle.POST), "POST", SET_PERMISSIONS.CALLE_PREVENTA],
  ["GET conceptos de gasto", gastosCalle.GET, "GET", SET_PERMISSIONS.CALLE_PREVENTA],
  ["POST gasto a rendir", gastosCalle.POST, "POST", SET_PERMISSIONS.CALLE_PREVENTA],
  ["GET mi rendición", rendicionCalle.GET, "GET", SET_PERMISSIONS.CALLE_PREVENTA],
  ["PATCH rendir", rendicionCalle.PATCH, "PATCH", SET_PERMISSIONS.CALLE_PREVENTA],
  ["GET rendiciones", rendiciones.GET, "GET", GET_PERMISSIONS.CAJA],
  ["PATCH recibir una rendición", rendiciones.PATCH, "PATCH", SET_PERMISSIONS.CAJA],
  ["GET a quién dar cambio", cambioCalle.GET, "GET", SET_PERMISSIONS.CAJA],
  ["POST cambio", cambioCalle.POST, "POST", SET_PERMISSIONS.CAJA],
  ["PATCH anular un cobro a rendir", conId(anularCobroCalle.PATCH), "PATCH", SET_PERMISSIONS.CAJA],
  ["GET repartidores", repartidores.GET, "GET", GET_PERMISSIONS.ENTREGAS],
  // PROV-013 T07: promociones del proveedor (tipoComercio PROVEEDOR)
  ["GET promociones", promocionesProveedor.GET, "GET", GET_PERMISSIONS.COMUNICADOS],
  ["POST promoción", promocionesProveedor.POST, "POST", SET_PERMISSIONS.COMUNICADOS],
  ["PATCH promoción", promocionesProveedor.PATCH, "PATCH", SET_PERMISSIONS.COMUNICADOS],
  ["DELETE promoción", promocionesProveedor.DELETE, "DELETE", SET_PERMISSIONS.COMUNICADOS],
  ["POST superposiciones de promociones", superposicionesPromocion.POST, "POST", GET_PERMISSIONS.COMUNICADOS],
  ["GET novedades de la tienda", novedadesTienda.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  ["PATCH novedad leída o clic", novedadesTienda.PATCH, "PATCH", GET_PERMISSIONS.MARKETPLACE],
  // PROV-012 T09: "Avisame cuando haya" (tipoComercio TIENDA)
  ["GET avisos de reposición", avisosReposicion.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  ["POST aviso de reposición", avisosReposicion.POST, "POST", SET_PERMISSIONS.MARKETPLACE],
  ["DELETE aviso de reposición", avisosReposicion.DELETE, "DELETE", SET_PERMISSIONS.MARKETPLACE],
  ["GET categorías del marketplace", categoriasMarketplace.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  ["GET categorías del proveedor", categoriasProveedor.GET, "GET", GET_PERMISSIONS.PUBLICACIONES],
  ["PUT categorías del proveedor", categoriasProveedor.PUT, "PUT", SET_PERMISSIONS.PUBLICACIONES],
  ["GET impacto de baja de rubro", bajaRubro.GET, "GET", GET_PERMISSIONS.PRODUCTOS],
  ["POST baja de rubro", bajaRubro.POST, "POST", SET_PERMISSIONS.PRODUCTOS],
  ["GET catálogo general", explorarProductos.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  // PROV-013 T09: promociones de los proveedores de la tienda (tipoComercio TIENDA)
  ["GET promociones de la tienda", promocionesTienda.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  // PROV-005 T07: carrito y pedidos de la tienda (tipoComercio TIENDA)
  ["POST validar carrito", carritoTienda.POST, "POST", GET_PERMISSIONS.MARKETPLACE],
  ["GET pedidos de la tienda", pedidosTienda.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  ["POST enviar pedido", pedidosTienda.POST, "POST", SET_PERMISSIONS.MARKETPLACE],
  ["PATCH cancelar pedido", pedidosTienda.PATCH, "PATCH", SET_PERMISSIONS.MARKETPLACE],
  // PROV-009 T08: recepción en la tienda (tipoComercio TIENDA). Las escrituras piden además
  // compras:set (ver "recepción: segundo permiso" más abajo)
  ["GET pantalla de recepción", conId(recepcionTienda.GET), "GET", GET_PERMISSIONS.MARKETPLACE],
  ["POST contar/confirmar recepción", conId(recepcionTienda.POST), "POST", SET_PERMISSIONS.MARKETPLACE],
  ["POST registrar pago al proveedor", conId(pagoTienda.POST), "POST", SET_PERMISSIONS.MARKETPLACE],
  ["POST registrar nota de crédito de proveedor", conId(notaCreditoTienda.POST), "POST", SET_PERMISSIONS.MARKETPLACE],
  ["GET artículos asociados", asociacionesTienda.GET, "GET", GET_PERMISSIONS.MARKETPLACE],
  ["PATCH artículo asociado", asociacionesTienda.PATCH, "PATCH", SET_PERMISSIONS.MARKETPLACE],
  ["DELETE artículo asociado", asociacionesTienda.DELETE, "DELETE", SET_PERMISSIONS.MARKETPLACE],
  // PROV-005 T08: pedidos del proveedor (tipoComercio PROVEEDOR)
  ["GET bandeja de pedidos", pedidosProveedor.GET, "GET", GET_PERMISSIONS.PEDIDOS_B2B],
  ["POST pedido interno", pedidosProveedor.POST, "POST", SET_PERMISSIONS.PEDIDOS_B2B],
  ["PATCH aceptar/rechazar pedido", pedidosProveedor.PATCH, "PATCH", SET_PERMISSIONS.PEDIDOS_B2B],
  ["POST pedido desde una factura", pedidoDesdeFactura.POST, "POST", SET_PERMISSIONS.ENTREGAS],
  ["GET pendientes de entregas", pendientesEntregas.GET, "GET", GET_PERMISSIONS.CAJA],
  ["PATCH resolver pendiente de entregas", pendientesEntregas.PATCH, "PATCH", SET_PERMISSIONS.VENTAS],
  ["GET pedidos en revisión", resumenPedidosProveedor.GET, "GET", GET_PERMISSIONS.PEDIDOS_B2B],
  // PROV-006 T05: pedidos para facturar desde la caja (D14)
  ["GET pedidos para facturar (caja)", pedidosParaFacturar.GET, "GET", GET_PERMISSIONS.CAJA],
  // CAJA-001 T14: `GET /api/caja` y `GET /api/cajas` NO están en esta tabla a propósito:
  // llaman a `getAuthContext` sin `permission` y autorizan en la ruta con capacidades
  // releídas de la base (`caja:get` o supervisión page+get, ADMIN/SUPERADMIN). Se
  // prueban en `caja/route.test.ts` y `cajas/route.test.ts`. `POST /api/caja` sí
  // exige `caja:set` en `getAuthContext` (también cubierto ahí).
];

describe("permisos de rutas corregidas en la revisión", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
  });

  it.each(casos)("%s exige %s", async (_nombre, handler, method, permiso) => {
    const res = await handler(req(method));
    expect(res.status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: permiso });
  });
});

// PROV-009 (D14): contar, confirmar, registrar pago y registrar NC piden marketplace:set Y compras:set.
// Con el primero concedido, la segunda llamada a getAuthContext pide compras:set y el 403 corta ahí.
describe("recepción en la tienda: segundo permiso compras:set (PROV-009 T08)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext)
      .mockResolvedValueOnce({ tenantId: 1, sucursalId: 4, usuarioId: 8, tipoComercio: "TIENDA" } as any)
      .mockRejectedValueOnce(new PermisoError("Permiso denegado", 403));
  });

  it.each([
    ["POST recepción", conId(recepcionTienda.POST)],
    ["POST pago", conId(pagoTienda.POST)],
    ["POST nota de crédito", conId(notaCreditoTienda.POST)],
  ] as [string, Handler][])("%s exige compras:set además de marketplace:set", async (_nombre, handler) => {
    const res = await handler(req("POST"));

    expect(res.status).toBe(403);
    const llamadas = vi.mocked(getAuthContext).mock.calls.map((c) => c[0]);
    expect(llamadas[0]).toMatchObject({ permission: SET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" });
    expect(llamadas[1]).toMatchObject({ permission: SET_PERMISSIONS.COMPRAS, tipoComercio: "TIENDA" });
  });
});

// El tablero ARCA no fija un permiso en getAuthContext (es "facturacion:get" O "comprobantes:get"):
// lo decide la ruta con los permisos releídos de la base. Por eso no entra en `casos`.
describe("GET tablero ARCA (FISC-003 T10)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, sucursalId: 4, usuarioId: 8 } as any);
  });

  it.each([
    ["sin facturacion:get ni comprobantes:get", { permisos: ["ventas:get", "comprobantes:set"], accesoSucursal: true }],
    ["con el permiso pero sin acceso a la sucursal activa", { permisos: ["facturacion:get"], accesoSucursal: false }],
  ])("%s responde 403", async (_nombre, autorizacion) => {
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({
      esAdministrador: false,
      esSuperAdmin: false,
      ...autorizacion,
    } as any);

    const res = await dashboardArca.GET(req("GET"));

    expect(res.status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).not.toHaveProperty("permission");
    expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(expect.anything(), {
      tenantId: 1,
      usuarioId: 8,
      sucursalId: 4,
    });
  });
});

// El perfil del proveedor es "solo administrador" (SPEC-PROV-002 PD2): no usa un permiso
// de módulo, así que no entra en `casos`. Pide el tipo PROVEEDOR a getAuthContext y la
// ruta rechaza a quien no es administrador ni superadmin.
describe("perfil del proveedor (PROV-002 T05): solo administrador de un proveedor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 8,
      sucursalId: 0,
      isAdministrador: false,
      isSuperAdmin: false,
      tipoComercio: "PROVEEDOR",
    } as any);
  });

  it.each([
    ["GET", perfilProveedor.GET],
    ["PATCH", perfilProveedor.PATCH],
  ] as [string, Handler][])("%s: un empleado recibe 403 y se pide el tipo PROVEEDOR sin permiso de módulo", async (method, handler) => {
    const res = await handler(req(method));

    expect(res.status).toBe(403);
    const opciones = vi.mocked(getAuthContext).mock.calls[0][0];
    expect(opciones).toMatchObject({ tipoComercio: "PROVEEDOR" });
    expect(opciones).not.toHaveProperty("permission");
  });
});

describe("módulo caja_supervision (CAJA-001 T04)", () => {
  it("está en el catálogo con sus tres niveles", () => {
    expect(PAGE_PERMISSIONS.CAJA_SUPERVISION).toBe("caja_supervision:page");
    expect(GET_PERMISSIONS.CAJA_SUPERVISION).toBe("caja_supervision:get");
    expect(SET_PERMISSIONS.CAJA_SUPERVISION).toBe("caja_supervision:set");
    expect(ALL_PERMISSIONS).toEqual(
      expect.arrayContaining([
        "caja_supervision:page",
        "caja_supervision:get",
        "caja_supervision:set",
      ]),
    );
  });

  it("es independiente de caja: no comparte claves con el módulo Caja", () => {
    expect(GET_PERMISSIONS.CAJA_SUPERVISION).not.toBe(GET_PERMISSIONS.CAJA);
    expect(SET_PERMISSIONS.CAJA_SUPERVISION).not.toBe(SET_PERMISSIONS.CAJA);
  });
});

describe("módulos fiscales (FISC-003 T02)", () => {
  const modulos = ["comprobantes", "facturacion", "facturacion_supervision"] as const;

  it("están en el catálogo con page, get y set", () => {
    expect(PAGE_PERMISSIONS.COMPROBANTES).toBe("comprobantes:page");
    expect(GET_PERMISSIONS.FACTURACION).toBe("facturacion:get");
    expect(SET_PERMISSIONS.FACTURACION_SUPERVISION).toBe("facturacion_supervision:set");
    for (const modulo of modulos) {
      expect(ALL_PERMISSIONS).toEqual(
        expect.arrayContaining([`${modulo}:page`, `${modulo}:get`, `${modulo}:set`]),
      );
    }
  });

  it("son independientes entre sí y de ventas/caja/configuración", () => {
    const sets = [
      SET_PERMISSIONS.COMPROBANTES,
      SET_PERMISSIONS.FACTURACION,
      SET_PERMISSIONS.FACTURACION_SUPERVISION,
      SET_PERMISSIONS.VENTAS,
      SET_PERMISSIONS.CAJA,
      SET_PERMISSIONS.CONFIGURACION,
    ];
    expect(new Set(sets).size).toBe(sets.length);
  });
});
