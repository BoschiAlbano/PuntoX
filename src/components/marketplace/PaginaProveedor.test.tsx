/**
 * Página de un proveedor para la tienda (SPEC-PROV-004, §5.4, Q4, Q6).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import PaginaProveedor from "./PaginaProveedor";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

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

const ruta = (respuesta: () => Promise<unknown>) => (url: string) =>
  url.startsWith("/api/marketplace/proveedores/100") ? respuesta() : undefined;

describe("PaginaProveedor", () => {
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
