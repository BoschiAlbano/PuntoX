/**
 * Página de un proveedor para la tienda (SPEC-PROV-004, §5.4, Q4, Q6).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import PaginaProveedor from "./PaginaProveedor";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

const { nav, sesion } = vi.hoisted(() => ({
  nav: { query: "" },
  sesion: { roles: [], permissions: [] as string[] },
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));
vi.mock("./Catalogo", () => ({
  default: ({ proveedorFijo }: { proveedorFijo?: number }) => (
    <div>{`catalogo-del-proveedor-${proveedorFijo}`}</div>
  ),
}));

const proveedor = (extra: Record<string, unknown> = {}) => ({
  id: 100,
  nombre: "Distribuidora Norte",
  perfil: {
    logo: null,
    razonSocial: "Norte S.R.L.",
    nombreFantasia: "Distribuidora Norte",
    localidad: "Córdoba",
    descripcion: "Bebidas y almacén al por mayor",
  },
  estadoVinculo: "APROBADO",
  motivoEstado: null,
  disponible: true,
  ...extra,
});

const producto = (extra: Record<string, unknown> = {}) => ({
  relacion: "NO_CLIENTE",
  publicacionId: 9,
  proveedor: { id: 100, nombre: "Distribuidora Norte" },
  descripcion: "Yerba 1 kg",
  descripcionLarga: null,
  foto: null,
  marca: "Taragüí",
  rubro: "Almacén",
  categoria: null,
  unidadVenta: { nombre: "Caja", unidades: 10 },
  motivoSinReferencia: "OCULTOS",
  stock: { tipo: "DISPONIBLE", texto: "Disponible" },
  ...extra,
});

const catalogo = (data: unknown[] = []) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 24, totalPages: data.length ? 1 : 0 },
  filtros: { proveedores: [], categorias: [] },
  zonaDisponible: true,
});

const ruta =
  (respuesta: () => Promise<unknown>, productos: () => Promise<unknown> = () => respuestaJson(catalogo())) =>
  (url: string) => {
    if (url.startsWith("/api/marketplace/proveedores/100")) return respuesta();
    if (url.startsWith("/api/marketplace/productos")) return productos();
    return undefined;
  };

describe("PaginaProveedor", () => {
  beforeEach(() => {
    nav.query = "";
    sesion.permissions = ["marketplace:get"];
  });

  describe("seguir y link de la invitación (SPEC-PROV-012)", () => {
    const formulario = () => screen.queryByRole("button", { name: "Enviar solicitud" });
    const abrirInvitacion = async (datos: Record<string, unknown>, permisos = ["marketplace:set"]) => {
      nav.query = "solicitar=1";
      sesion.permissions = permisos;
      simularApi(ruta(() => respuestaJson(proveedor({ disponible: false, ...datos }))));
      renderConQuery(<PaginaProveedor id={100} />);
      await screen.findAllByText("Distribuidora Norte");
    };

    it("se sigue al proveedor desde su página", async () => {
      sesion.permissions = ["marketplace:set"];
      simularApi(
        (url, init) =>
          url.endsWith("/100/seguir") && init?.method === "POST"
            ? respuestaJson({ seguimiento: { silenciado: false, tiposSilenciados: [] } })
            : undefined,
        ruta(() => respuestaJson(proveedor({ seguimiento: null }))),
      );
      renderConQuery(<PaginaProveedor id={100} />);
      fireEvent.click(await screen.findByRole("button", { name: "Seguir a Distribuidora Norte" }));
      expect(await screen.findByRole("button", { name: /^siguiendo a distribuidora norte/i })).toBeInTheDocument();
    });

    it("?solicitar=1 abre la solicitud", async () => {
      await abrirInvitacion({ relacion: "NO_CLIENTE", estadoVinculo: null });
      expect(await screen.findByRole("button", { name: "Enviar solicitud" })).toBeInTheDocument();
    });

    it.each([
      ["ya es cliente", { relacion: "CLIENTE" }, ["marketplace:set"]],
      ["tiene una solicitud pendiente", { relacion: "NO_CLIENTE", estadoVinculo: "PENDIENTE" }, ["marketplace:set"]],
      ["no tiene marketplace:set", { relacion: "NO_CLIENTE", estadoVinculo: null }, ["marketplace:get"]],
    ])("no la abre si %s", async (_caso, datos, permisos) => {
      await abrirInvitacion(datos, permisos);
      expect(formulario()).toBeNull();
    });

    it("sin el parámetro no se abre sola", async () => {
      sesion.permissions = ["marketplace:set"];
      simularApi(ruta(() => respuestaJson(proveedor({ relacion: "NO_CLIENTE", estadoVinculo: null }))));
      renderConQuery(<PaginaProveedor id={100} />);
      await screen.findByText("Distribuidora Norte");
      expect(formulario()).toBeNull();
    });
  });

  it("muestra el perfil, el estado 'Vinculado' y el catálogo del proveedor", async () => {
    simularApi(ruta(() => respuestaJson(proveedor())));
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByText("Distribuidora Norte")).toBeInTheDocument();
    expect(screen.getByText("Vinculado")).toBeInTheDocument();
    expect(screen.getByText("Córdoba")).toBeInTheDocument();
    expect(screen.getByText("Bebidas y almacén al por mayor")).toBeInTheDocument();
    expect(screen.getByText("catalogo-del-proveedor-100")).toBeInTheDocument();
    expect(screen.queryByText(/van a revisión del proveedor/i)).toBeNull();
    expect(screen.getByRole("button", { name: /volver a mis proveedores/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores",
    );
  });

  it("muestra la insignia de verificado solo si el servidor lo marca (PROV-011 1.4.0)", async () => {
    simularApi(ruta(() => respuestaJson(proveedor({ verificado: true }))));
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByText("Proveedor verificado")).toBeInTheDocument();
  });

  it("sin verificación no muestra la insignia", async () => {
    simularApi(ruta(() => respuestaJson(proveedor({ verificado: false }))));
    renderConQuery(<PaginaProveedor id={100} />);
    await screen.findByText("Distribuidora Norte");
    expect(screen.queryByText("Proveedor verificado")).toBeNull();
  });

  it("muestra 'Reparte en tu zona' cuando el servidor lo manda (SPEC-PROV-007, D14)", async () => {
    simularApi(
      ruta(() =>
        respuestaJson(proveedor({ repartoEnTuZona: "Reparte en tu zona: martes y viernes · Corte 18 h" })),
      ),
    );
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByTestId("reparto-en-tu-zona")).toHaveTextContent(
      "Reparte en tu zona: martes y viernes · Corte 18 h",
    );
  });

  it("muestra el aviso de localidad fuera de las zonas de reparto", async () => {
    simularApi(
      ruta(() =>
        respuestaJson(proveedor({ repartoEnTuZona: "Tu localidad está fuera de sus zonas de reparto" })),
      ),
    );
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByTestId("reparto-en-tu-zona")).toHaveTextContent(
      "Tu localidad está fuera de sus zonas de reparto",
    );
  });

  it("sin zonas (null) o sin el campo no muestra la línea de reparto", async () => {
    simularApi(ruta(() => respuestaJson(proveedor({ repartoEnTuZona: null }))));
    const { unmount } = renderConQuery(<PaginaProveedor id={100} />);
    await screen.findByText("Distribuidora Norte");
    expect(screen.queryByTestId("reparto-en-tu-zona")).toBeNull();
    unmount();

    simularApi(ruta(() => respuestaJson(proveedor())));
    renderConQuery(<PaginaProveedor id={100} />);
    await screen.findByText("Distribuidora Norte");
    expect(screen.queryByTestId("reparto-en-tu-zona")).toBeNull();
  });

  it("suspendido: muestra el motivo y el aviso, y deja ver el catálogo", async () => {
    simularApi(
      ruta(() =>
        respuestaJson(proveedor({ estadoVinculo: "SUSPENDIDO", motivoEstado: "Deuda vencida" })),
      ),
    );
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByText("Suspendido: Deuda vencida")).toBeInTheDocument();
    expect(screen.getByText(/podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor/i)).toBeInTheDocument();
    expect(screen.getByText("catalogo-del-proveedor-100")).toBeInTheDocument();
  });

  it("no disponible: solo el mensaje, sin catálogo", async () => {
    simularApi(ruta(() => respuestaJson(proveedor({ disponible: false }))));
    renderConQuery(<PaginaProveedor id={100} />);
    expect(
      await screen.findByText("El proveedor no está disponible por ahora"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/catalogo-del-proveedor/)).toBeNull();
  });

  it("404: 'No encontramos a este proveedor' con el link a Mis proveedores", async () => {
    simularApi(ruta(() => respuestaError(404, "No encontrado", undefined, "NOT_FOUND")));
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByText(/no encontramos a este proveedor/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mis proveedores" })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores",
    );
    expect(screen.queryByText(/catalogo-del-proveedor/)).toBeNull();
  });

  describe("quien no es cliente (SPEC-PROV-011, D11)", () => {
    const noCliente = (extra: Record<string, unknown> = {}) =>
      proveedor({
        relacion: "NO_CLIENTE",
        estadoVinculo: null,
        disponible: false,
        repartoEnTuZona: "Reparte en tu zona: martes y viernes",
        condiciones: {
          montoMinimo: 50000,
          aceptaContraEntrega: true,
          aceptaAnticipado: false,
          diasEntregaFueraZona: 4,
          zonaDisponible: true,
          repartoEnTuZona: true,
          diasReparto: "martes y viernes",
          preciosPublicos: "OCULTOS",
        },
        ...extra,
      });

    it("muestra las condiciones y 'Solicitar ser cliente', sin catálogo ni estado de vínculo", async () => {
      simularApi(ruta(() => respuestaJson(noCliente())));
      renderConQuery(<PaginaProveedor id={100} />);
      const condiciones = await screen.findByTestId("condiciones-proveedor");
      expect(condiciones).toHaveTextContent(/\$\s?50\.000/);
      expect(screen.getByTestId("condicion-pagos")).toHaveTextContent(/^Contra entrega$/);
      expect(condiciones).toHaveTextContent(
        "La cuenta corriente la define el proveedor cuando te acepta como cliente.",
      );
      expect(condiciones).toHaveTextContent("4 días");
      expect(screen.getByTestId("condicion-zona")).toHaveTextContent(
        "Reparte en tu zona: martes y viernes",
      );
      expect(condiciones).toHaveTextContent("Los precios los ves cuando seas cliente.");
      expect(screen.getByRole("button", { name: "Solicitar ser cliente" })).toBeInTheDocument();
      expect(screen.queryByText(/catalogo-del-proveedor/)).toBeNull();
      expect(screen.queryByText("Vinculado")).toBeNull();
      expect(screen.queryByText(/no está disponible por ahora/i)).toBeNull();
      expect(screen.getByRole("button", { name: /volver a explorar proveedores/i })).toHaveAttribute(
        "href",
        "/compras/marketplace/proveedores?tab=explorar",
      );
    });

    it("con 0 días fuera de zona dice 'Entrega en el día'", async () => {
      simularApi(
        ruta(() =>
          respuestaJson(
            noCliente({
              condiciones: {
                montoMinimo: 0,
                aceptaContraEntrega: false,
                aceptaAnticipado: false,
                diasEntregaFueraZona: 0,
                zonaDisponible: true,
                repartoEnTuZona: false,
                diasReparto: null,
                preciosPublicos: "OCULTOS",
              },
            }),
          ),
        ),
      );
      renderConQuery(<PaginaProveedor id={100} />);
      const condiciones = await screen.findByTestId("condiciones-proveedor");
      expect(condiciones).toHaveTextContent("Entrega en el día");
      // Sin contra entrega ni anticipado: a convenir, y nunca "Cuenta corriente" como opción
      expect(screen.getByTestId("condicion-pagos")).toHaveTextContent(
        "Forma de pago a convenir con el proveedor",
      );
      expect(screen.getByTestId("condicion-pagos")).not.toHaveTextContent(/cuenta corriente/i);
      expect(condiciones).not.toHaveTextContent("0 días");
    });

    it("con precios de referencia lo aclara", async () => {
      simularApi(
        ruta(() =>
          respuestaJson(
            noCliente({
              condiciones: {
                montoMinimo: 0,
                aceptaContraEntrega: false,
                aceptaAnticipado: false,
                diasEntregaFueraZona: null,
                zonaDisponible: false,
                repartoEnTuZona: null,
                diasReparto: null,
                preciosPublicos: "LISTA_POR_DEFECTO",
              },
            }),
          ),
        ),
      );
      renderConQuery(<PaginaProveedor id={100} />);
      const condiciones = await screen.findByTestId("condiciones-proveedor");
      expect(condiciones).toHaveTextContent("Sin mínimo");
      expect(condiciones).toHaveTextContent(/precios de referencia/i);
      expect(screen.getByTestId("condicion-zona")).toHaveTextContent(/cargá la localidad/i);
    });

    it("con la solicitud pendiente no ofrece solicitar de nuevo", async () => {
      simularApi(ruta(() => respuestaJson(noCliente({ estadoVinculo: "PENDIENTE" }))));
      renderConQuery(<PaginaProveedor id={100} />);
      expect(await screen.findByText(/tu solicitud está pendiente/i)).toBeInTheDocument();
      expect(screen.getByText("Pendiente")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Solicitar ser cliente" })).toBeNull();
    });

    it("'Solicitar ser cliente' abre el formulario de solicitud existente", async () => {
      simularApi(ruta(() => respuestaJson(noCliente())));
      renderConQuery(<PaginaProveedor id={100} />);
      fireEvent.click(await screen.findByRole("button", { name: "Solicitar ser cliente" }));
      expect(await screen.findByText("Mensaje para el proveedor (opcional)")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Enviar solicitud" })).toBeInTheDocument();
    });
  });

  describe("productos públicos para quien no es cliente (D11)", () => {
    const explorado = (extra: Record<string, unknown> = {}) =>
      proveedor({ relacion: "NO_CLIENTE", estadoVinculo: null, disponible: false, ...extra });

    it("pide solo los de este proveedor y muestra cada forma de precio, sin carrito", async () => {
      const fetchMock = simularApi(
        ruta(
          () => respuestaJson(explorado()),
          () =>
            respuestaJson(
              catalogo([
                producto(),
                producto({ publicacionId: 10, motivoSinReferencia: undefined, precioReferencia: 9000 }),
                producto({ publicacionId: 11, motivoSinReferencia: "NO_CARGADO" }),
                // de otro proveedor o de un vínculo que cambió: no se muestran
                producto({ publicacionId: 12, proveedor: { id: 200, nombre: "Otro" } }),
                producto({ publicacionId: 13, relacion: "CLIENTE" }),
              ]),
            ),
        ),
      );
      renderConQuery(<PaginaProveedor id={100} />);
      expect(await screen.findAllByTestId("tarjeta-producto-publico")).toHaveLength(3);
      expect(screen.getByText("Pedí ser cliente para ver precios")).toBeInTheDocument();
      expect(screen.getByTestId("precio-referencia")).toHaveTextContent("9.000");
      expect(screen.getByText("Precio no disponible")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /agregar|carrito/i })).toBeNull();
      expect(
        fetchMock.mock.calls.some(([url]) => String(url).includes("/api/marketplace/productos?proveedorId=100&")),
      ).toBe(true);
    });

    it("desde la tarjeta se abre la solicitud", async () => {
      simularApi(ruta(() => respuestaJson(explorado()), () => respuestaJson(catalogo([producto()]))));
      renderConQuery(<PaginaProveedor id={100} />);
      fireEvent.click(await screen.findByRole("button", { name: "Solicitar ser cliente de Distribuidora Norte" }));
      expect(await screen.findByRole("button", { name: "Enviar solicitud" })).toBeInTheDocument();
    });

    it("con la solicitud pendiente se ven los productos sin volver a ofrecerla", async () => {
      simularApi(
        ruta(
          () => respuestaJson(explorado({ estadoVinculo: "PENDIENTE" })),
          () => respuestaJson(catalogo([producto()])),
        ),
      );
      renderConQuery(<PaginaProveedor id={100} />);
      expect(await screen.findByTestId("tarjeta-producto-publico")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /solicitar ser cliente/i })).toBeNull();
    });

    it("sin productos públicos lo dice", async () => {
      simularApi(ruta(() => respuestaJson(explorado())));
      renderConQuery(<PaginaProveedor id={100} />);
      expect(await screen.findByText("Este proveedor todavía no tiene productos públicos")).toBeInTheDocument();
    });

    it("si la lista falla, muestra el error y deja solicitar", async () => {
      simularApi(
        ruta(
          () => respuestaJson(explorado()),
          () => respuestaError(429, "Demasiadas búsquedas, esperá unos segundos", undefined, "RATE_LIMIT"),
        ),
      );
      renderConQuery(<PaginaProveedor id={100} />);
      expect(await screen.findByRole("alert")).toHaveTextContent("Demasiadas búsquedas");
      expect(screen.getByRole("button", { name: "Solicitar ser cliente" })).toBeInTheDocument();
    });

    it("llegando desde el catálogo, vuelve al catálogo", async () => {
      simularApi(ruta(() => respuestaJson(explorado())));
      renderConQuery(<PaginaProveedor id={100} desdeCatalogo />);
      expect(await screen.findByRole("button", { name: /volver a todos los productos/i })).toHaveAttribute(
        "href",
        "/compras/marketplace/productos",
      );
    });

    it("un cliente no pide la lista pública: sigue con su catálogo", async () => {
      const fetchMock = simularApi(ruta(() => respuestaJson(proveedor({ relacion: "CLIENTE" }))));
      renderConQuery(<PaginaProveedor id={100} />);
      expect(await screen.findByText("catalogo-del-proveedor-100")).toBeInTheDocument();
      expect(screen.queryByText("Productos públicos")).toBeNull();
      expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith("/api/marketplace/productos"))).toBe(false);
    });
  });

  it("un id inválido se trata como no encontrado, sin pedir nada", () => {
    const fetchMock = simularApi();
    renderConQuery(<PaginaProveedor id={Number.NaN} />);
    expect(screen.getByText(/no encontramos a este proveedor/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("otro error muestra el mensaje de la API", async () => {
    simularApi(ruta(() => respuestaError(500, "Falló el servidor", undefined, "INTERNAL")));
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Falló el servidor");
  });
});
