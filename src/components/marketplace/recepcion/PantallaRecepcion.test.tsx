/**
 * Pantalla de recepción de la tienda (SPEC-PROV-009, T11): renglones sin asociar, motivo si llega menos,
 * factor y unidades, avisos de costo con su filtro, el motivo cuando no puede confirmar, y las acciones
 * "Guardar conteo", "Confirmar recepción" y "Marcar como recibido".
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import PantallaRecepcion from "./PantallaRecepcion";
import { renderConQuery, respuestaError, respuestaJson, simularApi, llamadas } from "../test-utils";
import { pantallaRecepcion, renglonRecepcion, renglonSinAsociar } from "./fixtures-recepcion";
import type { PantallaRecepcionDto, RenglonRecepcionDto } from "./tipos";

const { addToast, push, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  push: vi.fn(),
  sesion: {
    user: { Id: 7 },
    tenant: { Id: 1 },
    roles: [] as { Tipo: string }[],
    permissions: ["marketplace:set", "compras:set"] as string[],
  },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const ID = 5;

const rutaRecepcion =
  (extra: Partial<PantallaRecepcionDto> = {}, renglones?: RenglonRecepcionDto[]) =>
  (url: string, init?: RequestInit) =>
    url === `/api/marketplace/pedidos/${ID}/recepcion` && !init?.method
      ? respuestaJson({ pantalla: pantallaRecepcion(extra, renglones), pendientes: null })
      : undefined;

const rutaAccion = (respuesta: () => Promise<unknown> = () => respuestaJson({ accion: "CONTAR" })) =>
  (url: string, init?: RequestInit) =>
    url === `/api/marketplace/pedidos/${ID}/recepcion` && init?.method === "POST" ? respuesta() : undefined;

const cuerpoPost = (fetchMock: ReturnType<typeof vi.fn>) => {
  const posts = llamadas(fetchMock, "POST").filter(([u]) => String(u).endsWith("/recepcion"));
  return posts.length ? JSON.parse(String(posts[posts.length - 1][1]?.body)) : null;
};

const dibujar = async () => {
  renderConQuery(<PantallaRecepcion id={ID} />);
  await screen.findByTestId("tabla-recepcion");
};

const confirmar = () => screen.getByRole("button", { name: "Confirmar recepción" });
const guardar = () => screen.getByRole("button", { name: "Guardar conteo" });
const escribir = (etiqueta: string, valor: string) =>
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });

describe("PantallaRecepcion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sesion.roles = [];
    sesion.permissions = ["marketplace:set", "compras:set"];
  });

  it("muestra la factura, el estado de pago y el renglón con lo que entra", async () => {
    simularApi(rutaRecepcion());
    await dibujar();

    expect(screen.getByText("Factura A 0003-00004567")).toBeInTheDocument();
    expect(screen.getByTestId("estado-pago-factura")).toHaveTextContent("Pendiente");
    expect(screen.getByText("Gaseosa 500 ml")).toBeInTheDocument();
    expect(screen.getByText(/Caja x 12/)).toBeInTheDocument();
    expect(screen.getByText("Coca-Cola 500 ml")).toBeInTheDocument();
    expect(screen.getByTestId("unidades-1")).toHaveTextContent("Entran 36 unidades");
    expect(screen.getByTestId("costo-1")).toHaveTextContent("$1.000 → $1.000");
    expect(confirmar()).toBeEnabled();
  });

  it("un presupuesto se muestra con su número y avisa que no es fiscal", async () => {
    simularApi(
      rutaRecepcion({
        factura: {
          id: 77,
          tipoTexto: "Presupuesto",
          letra: null,
          esFiscal: false,
          numeroTexto: "00000120",
          fecha: "2026-12-05T15:00:00.000Z",
          total: 36000,
        },
      }),
    );
    await dibujar();
    expect(screen.getByText("Presupuesto N.º 120")).toBeInTheDocument();
    expect(screen.getByText(/No es una factura fiscal/)).toBeInTheDocument();
  });

  it("muestra las NC de la entrega y la que está por emitir", async () => {
    simularApi(
      rutaRecepcion({
        notasCredito: [
          {
            id: 90,
            origen: "PARADA",
            esDevolucion: false,
            tipoTexto: "Nota de Crédito",
            numeroTexto: "0003-00000890",
            fecha: "2026-12-06T15:00:00.000Z",
            total: 12000,
          },
        ],
        ncPorEmitir: [{ id: 91, esDevolucion: false, anulacion: false, esperaArca: true }],
      }),
    );
    await dibujar();
    const nc = screen.getByTestId("notas-de-credito");
    expect(nc).toHaveTextContent("Nota de Crédito 0003-00000890");
    expect(nc).toHaveTextContent("$12.000");
    expect(nc).toHaveTextContent("está por emitir");
  });

  it("con un renglón sin asociar deja 'Confirmar recepción' deshabilitado y dice qué falta", async () => {
    simularApi(rutaRecepcion({}, [renglonSinAsociar(1)]));
    await dibujar();

    expect(screen.getByTestId("sin-asociar-1")).toHaveTextContent("Sin asociar");
    expect(confirmar()).toBeDisabled();
    expect(screen.getByTestId("que-falta")).toHaveTextContent("Falta asociar 1 artículo para poder confirmar");
    // Pero sí se puede guardar el conteo
    expect(guardar()).toBeEnabled();
  });

  it("al elegir un artículo en el buscador, el renglón queda asociado y calcula las unidades", async () => {
    simularApi(
      rutaRecepcion({}, [renglonSinAsociar(1)]),
      (url) =>
        url.startsWith("/api/compras/productos")
          ? respuestaJson({
              data: [
                {
                  Id: 321,
                  Codigo: 15,
                  CodigoBarra: "779",
                  Descripcion: "Coca-Cola 500 ml",
                  PrecioCosto: 1000,
                  PreciosLista: [
                    { ListaPrecioId: 1, PorcentajeGanancia: 50, PrecioFinal: 1500, ListaPrecio: { Nombre: "Minorista" } },
                  ],
                },
              ],
            })
          : undefined,
    );
    await dibujar();

    fireEvent.change(screen.getByLabelText("Buscar artículo para Gaseosa 500 ml"), { target: { value: "coca" } });
    fireEvent.click(await screen.findByRole("button", { name: /Coca-Cola 500 ml/ }));

    expect(screen.queryByTestId("sin-asociar-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("unidades-1")).toHaveTextContent("Entran 36 unidades");
    expect(confirmar()).toBeEnabled();
  });

  it("si llega menos de lo entregado pide el motivo, y sin motivo no deja confirmar", async () => {
    simularApi(rutaRecepcion());
    await dibujar();

    expect(screen.queryByTestId("motivo-1")).not.toBeInTheDocument();
    escribir("Recibido de Gaseosa 500 ml", "2");

    expect(screen.getByTestId("motivo-1")).toBeInTheDocument();
    expect(screen.getByTestId("unidades-1")).toHaveTextContent("Entran 24 unidades");
    expect(confirmar()).toBeDisabled();
    expect(guardar()).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Motivo de Gaseosa 500 ml"), { target: { value: "ROTURA" } });
    expect(confirmar()).toBeEnabled();
  });

  it("no deja recibir más que el tope", async () => {
    simularApi(rutaRecepcion());
    await dibujar();
    escribir("Recibido de Gaseosa 500 ml", "4");
    expect(await screen.findByText("No podés recibir más de 3")).toBeInTheDocument();
    expect(confirmar()).toBeDisabled();
  });

  it("al cambiar el factor recalcula las unidades, el costo y el precio de la lista", async () => {
    simularApi(rutaRecepcion());
    await dibujar();

    escribir("Factor de Gaseosa 500 ml", "6");

    expect(screen.getByTestId("unidades-1")).toHaveTextContent("Entran 18 unidades");
    // $36.000 ÷ 3 cajas ÷ 6 = $2.000 por unidad; con 50 % de ganancia, $3.000
    expect(screen.getByTestId("costo-1")).toHaveTextContent("$1.000 → $2.000");
    expect(screen.getByTestId("precio-1-1")).toHaveTextContent("$3.000");
  });

  it("los pesos y factores con decimales se ven en sus campos y se mandan igual (SPEC-STOCK-002, A13)", async () => {
    const fetchMock = simularApi(
      rutaRecepcion({}, [renglonRecepcion(1, { facturado: 0.355, entregado: 0.355, recibido: 0.355, tope: 0.355, factor: 4.535 })]),
      rutaAccion(),
    );
    await dibujar();

    expect((screen.getByLabelText("Recibido de Gaseosa 500 ml") as HTMLInputElement).value).toBe("0,355");
    expect((screen.getByLabelText("Factor de Gaseosa 500 ml") as HTMLInputElement).value).toBe("4,535");

    fireEvent.click(guardar());
    await waitFor(() => expect(cuerpoPost(fetchMock)).not.toBeNull());
    expect(cuerpoPost(fetchMock).renglones[0]).toMatchObject({ cantidadRecibida: 0.355, factor: 4.535 });
  });

  it("un factor inválido se marca y bloquea la confirmación", async () => {
    simularApi(rutaRecepcion());
    await dibujar();
    escribir("Factor de Gaseosa 500 ml", "0");
    expect(await screen.findByText("El factor tiene que ser mayor a 0")).toBeInTheDocument();
    expect(confirmar()).toBeDisabled();
  });

  it("cambiar el porcentaje de una lista recalcula su precio nuevo y se manda al confirmar", async () => {
    const fetchMock = simularApi(rutaRecepcion(), rutaAccion());
    await dibujar();

    escribir("Porcentaje de ganancia de Minorista para Gaseosa 500 ml", "100");
    expect(screen.getByTestId("precio-1-1")).toHaveTextContent("$2.000");

    fireEvent.click(confirmar());
    await waitFor(() => expect(cuerpoPost(fetchMock)).not.toBeNull());
    expect(cuerpoPost(fetchMock).renglones[0].preciosLista).toEqual([{ listaPrecioId: 1, porcentajeGanancia: 100 }]);
  });

  it("el porcentaje de ganancia con decimales se ve con coma y no vacío", async () => {
    const renglon = renglonRecepcion(1);
    renglon.articuloTienda!.precios = [
      { listaPrecioId: 1, lista: "Minorista", porcentajeGanancia: 33.5, precioActual: 1335 },
    ];
    renglon.preciosNuevos = [{ listaPrecioId: 1, porcentajeGanancia: 33.5, precioFinal: 1335, lista: "Minorista" }];
    simularApi(rutaRecepcion({}, [renglon]));
    await dibujar();
    expect(screen.getByLabelText("Porcentaje de ganancia de Minorista para Gaseosa 500 ml")).toHaveValue("33,5");
  });

  describe("avisos de costo (D17)", () => {
    const renglonQueSube = renglonRecepcion(1, {
      subtotalFacturado: 42480,
      precioFacturado: 14160,
      costoNuevo: 1180,
      avisoCosto: { tipo: "SUBE", porcentaje: 18, texto: "Sube 18 %" },
      avisoPrecio: {
        precioPedido: 12000,
        precioFacturado: 14160,
        texto: "Pediste a $12.000, se facturó a $14.160",
      },
    });
    const renglonIgual = renglonRecepcion(2, {
      articuloProveedor: {
        id: 62,
        codigo: 8,
        descripcion: "Agua mineral 500 ml",
        codigoBarra: "7790000000001",
        unidadVenta: { nombre: "Caja", unidades: 12 },
      },
    });

    it("muestra 'Sube 18 %', el precio pedido contra el facturado y el resumen", async () => {
      simularApi(rutaRecepcion({}, [renglonQueSube]));
      await dibujar();

      expect(screen.getByTestId("aviso-costo-1")).toHaveTextContent("Sube 18 %");
      expect(screen.getByTestId("aviso-precio-1")).toHaveTextContent("Pediste a $12.000, se facturó a $14.160");
      expect(screen.getByTestId("costo-1")).toHaveTextContent("$1.000 → $1.180");
      expect(screen.getByTestId("resumen-recepcion")).toHaveTextContent("1 artículo sube más del 10 %");
      expect(screen.getByTestId("resumen-recepcion")).toHaveTextContent("1 artículo se facturó a otro precio");
      // Solo informa: se puede confirmar igual
      expect(confirmar()).toBeEnabled();
    });

    it("el resumen filtra para ver solo los que suben, y 'Ver todos' los vuelve a mostrar", async () => {
      simularApi(rutaRecepcion({}, [renglonQueSube, renglonIgual]));
      await dibujar();
      expect(screen.getByTestId("renglon-2")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /1 artículo sube más del 10 %/ }));
      expect(screen.queryByTestId("renglon-2")).not.toBeInTheDocument();
      expect(screen.getByTestId("renglon-1")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Ver todos" }));
      expect(screen.getByTestId("renglon-2")).toBeInTheDocument();
    });

    it("recalcula el aviso cuando cambia el factor", async () => {
      simularApi(rutaRecepcion({}, [renglonQueSube]));
      await dibujar();
      // Con factor 6 el costo sería $2.360: sube 136 %
      escribir("Factor de Gaseosa 500 ml", "6");
      expect(screen.getByTestId("aviso-costo-1")).toHaveTextContent("Sube 136 %");
    });
  });

  describe("cuando no se puede confirmar", () => {
    it("muestra el motivo, deja guardar el conteo y no deja confirmar", async () => {
      simularApi(
        rutaRecepcion({
          puedeConfirmar: false,
          motivoNoPuedeConfirmar: "Lo confirma quien tenga la caja abierta en Casa Central",
        }),
      );
      await dibujar();

      expect(screen.getByTestId("motivo-no-confirma")).toHaveTextContent(
        "Lo confirma quien tenga la caja abierta en Casa Central",
      );
      expect(confirmar()).toBeDisabled();
      expect(guardar()).toBeEnabled();
    });
  });

  describe("acciones", () => {
    it("'Guardar conteo' manda CONTAR con los renglones y sin formas de pago", async () => {
      const fetchMock = simularApi(rutaRecepcion(), rutaAccion());
      await dibujar();

      fireEvent.click(guardar());

      await waitFor(() => expect(cuerpoPost(fetchMock)).not.toBeNull());
      expect(cuerpoPost(fetchMock)).toEqual({
        accion: "CONTAR",
        renglones: [
          { detalleId: 1, articuloId: 901, factor: 12, cantidadRecibida: 3, motivo: null, comentario: null },
        ],
      });
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Conteo guardado" })),
      );
      expect(push).not.toHaveBeenCalled();
    });

    it("contar con un renglón sin asociar manda el artículo y el factor en null", async () => {
      const fetchMock = simularApi(rutaRecepcion({}, [renglonSinAsociar(1)]), rutaAccion());
      await dibujar();
      fireEvent.click(guardar());
      await waitFor(() => expect(cuerpoPost(fetchMock)).not.toBeNull());
      expect(cuerpoPost(fetchMock).renglones[0]).toMatchObject({ articuloId: null, factor: null });
    });

    it("'Confirmar recepción' manda CONFIRMAR con renglones y formas de pago, y vuelve al pedido", async () => {
      const fetchMock = simularApi(rutaRecepcion(), rutaAccion(() => respuestaJson({ accion: "CONFIRMAR" })));
      await dibujar();

      fireEvent.click(confirmar());

      await waitFor(() => expect(push).toHaveBeenCalledWith("/compras/marketplace/pedidos/5"));
      expect(cuerpoPost(fetchMock)).toEqual({
        accion: "CONFIRMAR",
        renglones: [
          { detalleId: 1, articuloId: 901, factor: 12, cantidadRecibida: 3, motivo: null, comentario: null },
        ],
        formasPago: [{ tipoPago: 4, monto: 36000 }],
      });
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Recepción confirmada" }));
    });

    it("manda el motivo y el comentario cuando llega menos", async () => {
      const fetchMock = simularApi(rutaRecepcion(), rutaAccion());
      await dibujar();
      escribir("Recibido de Gaseosa 500 ml", "2");
      fireEvent.change(screen.getByLabelText("Motivo de Gaseosa 500 ml"), { target: { value: "ROTURA" } });
      escribir("Comentario de Gaseosa 500 ml", "Una caja mojada");

      fireEvent.click(confirmar());

      await waitFor(() => expect(cuerpoPost(fetchMock)).not.toBeNull());
      expect(cuerpoPost(fetchMock).renglones[0]).toMatchObject({
        cantidadRecibida: 2,
        motivo: "ROTURA",
        comentario: "Una caja mojada",
      });
    });

    it("el error del servidor se muestra con su mensaje y no sale de la pantalla", async () => {
      simularApi(
        rutaRecepcion(),
        rutaAccion(() => respuestaError(409, "Este pedido ya se recibió", undefined, "CONFLICT")),
      );
      await dibujar();

      fireEvent.click(confirmar());

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ description: "Este pedido ya se recibió", color: "danger" }),
        ),
      );
      expect(push).not.toHaveBeenCalled();
    });

    it("el pago tiene que sumar el total: si no, no deja confirmar", async () => {
      simularApi(rutaRecepcion());
      await dibujar();

      escribir("Monto del medio de pago 1", "30000");

      expect(screen.getByTestId("suma-pago")).toHaveTextContent("Faltan $6.000 para llegar al total");
      expect(confirmar()).toBeDisabled();
    });

    it("un monto con centavos se ve con coma y no vacío, y el medio nuevo trae lo que falta", async () => {
      simularApi(rutaRecepcion());
      await dibujar();

      escribir("Monto del medio de pago 1", "16000,25");
      expect(screen.getByLabelText("Monto del medio de pago 1")).toHaveValue("16000,25");
      fireEvent.click(screen.getByRole("button", { name: "Agregar un medio" }));
      expect(screen.getByLabelText("Monto del medio de pago 2")).toHaveValue("19999,75");
      expect(screen.getByTestId("suma-pago")).toHaveTextContent("está completo");
    });

    it("se puede repartir el pago entre efectivo y cuenta corriente", async () => {
      const fetchMock = simularApi(rutaRecepcion(), rutaAccion());
      await dibujar();

      escribir("Monto del medio de pago 1", "16000");
      fireEvent.click(screen.getByRole("button", { name: "Agregar un medio" }));
      // El medio nuevo trae lo que falta
      expect(screen.getByLabelText("Monto del medio de pago 2")).toHaveValue("20000");
      // Sin tocar el medio de pago nuevo: arranca en efectivo
      expect(screen.getByLabelText("Medio de pago 2")).toHaveValue("1");
      expect(screen.getByTestId("suma-pago")).toHaveTextContent("está completo");

      fireEvent.click(confirmar());
      await waitFor(() => expect(cuerpoPost(fetchMock)).not.toBeNull());
      expect(cuerpoPost(fetchMock).formasPago).toEqual([
        { tipoPago: 4, monto: 16000 },
        { tipoPago: 1, monto: 20000 },
      ]);
    });
  });

  describe("marcar como recibido (D19)", () => {
    it("pide confirmación y recién ahí manda MARCAR_RECIBIDO, sin renglones ni pago", async () => {
      const fetchMock = simularApi(rutaRecepcion(), rutaAccion(() => respuestaJson({ accion: "MARCAR_RECIBIDO" })));
      await dibujar();

      fireEvent.click(screen.getByRole("button", { name: "Marcar como recibido sin cargar la compra" }));
      expect(cuerpoPost(fetchMock)).toBeNull();
      const dialogo = await screen.findByRole("dialog");
      expect(within(dialogo).getByText(/no se carga la compra/)).toBeInTheDocument();

      fireEvent.click(within(dialogo).getByRole("button", { name: "Marcar como recibido" }));

      await waitFor(() => expect(push).toHaveBeenCalledWith("/compras/marketplace/pedidos/5"));
      expect(cuerpoPost(fetchMock)).toEqual({ accion: "MARCAR_RECIBIDO" });
    });

    it("muestra el aviso de compra parecida con el botón", async () => {
      simularApi(
        rutaRecepcion({
          compraParecida: { compraId: 3, texto: "Ya cargaste una compra de Distribuidora Norte por $36.000 el 05/12" },
        }),
      );
      await dibujar();
      const aviso = screen.getByTestId("compra-parecida");
      expect(aviso).toHaveTextContent("Ya cargaste una compra de Distribuidora Norte por $36.000 el 05/12");
      expect(within(aviso).getByRole("button", { name: "Marcar como recibido sin cargar la compra" })).toBeInTheDocument();
    });

    it("sin la sucursal de entrega activa no ofrece marcar como recibido", async () => {
      simularApi(
        rutaRecepcion({
          puedeConfirmar: false,
          puedeMarcarRecibido: false,
          motivoNoPuedeConfirmar: "Cambiá a la sucursal Casa Central para recibir este pedido",
        }),
      );
      await dibujar();
      expect(screen.queryByRole("button", { name: "Marcar como recibido sin cargar la compra" })).not.toBeInTheDocument();
      expect(screen.getByTestId("motivo-no-confirma")).toHaveTextContent("Cambiá a la sucursal Casa Central");
    });
  });

  describe("estados del pedido", () => {
    it("en reparto avisa que se confirma hasta lo facturado", async () => {
      simularApi(
        rutaRecepcion(
          { pedido: { ...pantallaRecepcion().pedido, estado: "EN_REPARTO", enReparto: true } },
          [renglonRecepcion(1, { entregado: null })],
        ),
      );
      await dibujar();
      expect(screen.getByText(/todavía está en reparto/)).toBeInTheDocument();
      expect(screen.getByText("Hasta 3 (lo facturado)")).toBeInTheDocument();
    });

    it("con un conteo guardado lo avisa", async () => {
      simularApi(rutaRecepcion({ conteo: { guardado: true, fecha: "2026-12-06T15:00:00.000Z" } }));
      await dibujar();
      expect(screen.getByTestId("conteo-guardado")).toHaveTextContent("Ya hay un conteo guardado");
    });

    it("un pedido ya recibido no deja cargar nada", async () => {
      simularApi(
        rutaRecepcion({
          pedido: { ...pantallaRecepcion().pedido, recepcionConfirmada: true, fechaRecepcion: "2026-12-07T15:00:00.000Z" },
          puedeConfirmar: false,
          puedeContar: false,
          motivoNoPuedeConfirmar: "Este pedido ya se recibió",
        }),
      );
      await dibujar();
      expect(screen.getByText(/Este pedido ya se recibió el/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Confirmar recepción" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Guardar conteo" })).not.toBeInTheDocument();
      expect(screen.getByLabelText("Recibido de Gaseosa 500 ml")).toBeDisabled();
    });

    it("un pedido ajeno (404) muestra el error y el link para volver", async () => {
      simularApi((url) =>
        url === `/api/marketplace/pedidos/${ID}/recepcion` ? respuestaError(404, "Pedido no encontrado", undefined, "NOT_FOUND") : undefined,
      );
      renderConQuery(<PantallaRecepcion id={ID} />);
      expect(await screen.findByRole("alert")).toHaveTextContent("No encontramos este pedido.");
      expect(screen.getByRole("button", { name: /Volver al pedido/ })).toHaveAttribute(
        "href",
        "/compras/marketplace/pedidos/5",
      );
    });
  });

  describe("Crear artículo (D20)", () => {
    const catalogos = (url: string) => {
      if (url === "/api/rubros") return respuestaJson({ data: [{ Id: 1, Descripcion: "Bebidas" }] });
      if (url === "/api/marcas") return respuestaJson({ data: [{ Id: 2, Descripcion: "Coca-Cola" }] });
      if (url === "/api/unidades-medidas") return respuestaJson({ data: [{ Id: 3, Descripcion: "Unidad" }] });
      if (url === "/api/ivas") {
        return respuestaJson({
          data: [
            { Id: 4, Descripcion: "IVA 10,5 %", Porcentaje: "10.5" },
            { Id: 5, Descripcion: "IVA 21 %", Porcentaje: "21" },
          ],
        });
      }
      if (url === "/api/listas-precios") return respuestaJson({ data: [{ Id: 1, Nombre: "Minorista" }] });
      if (url === "/api/productos/ultimo-codigo") return respuestaJson({ ultimoCodigo: 13 });
      return undefined;
    };

    it("sin 'productos:set' no se ve el botón", async () => {
      simularApi(rutaRecepcion({}, [renglonSinAsociar(1)]), catalogos);
      await dibujar();
      expect(screen.queryByRole("button", { name: /Crear artículo/ })).not.toBeInTheDocument();
    });

    it("con 'productos:set' se ve el botón y el modal viene precargado", async () => {
      sesion.permissions = ["marketplace:set", "compras:set", "productos:set"];
      simularApi(rutaRecepcion({}, [renglonSinAsociar(1)]), catalogos);
      await dibujar();

      fireEvent.click(screen.getByRole("button", { name: "Crear artículo para Gaseosa 500 ml" }));

      const dialogo = await screen.findByRole("dialog");
      expect(within(dialogo).getByLabelText("Descripción")).toHaveValue("Gaseosa 500 ml");
      // El código de barras del proveedor (no autogenerado) viene cargado
      expect(within(dialogo).getByLabelText("Código de barras")).toHaveValue("7790895000997");
      // El costo: $36.000 ÷ 3 cajas ÷ 12 = $1.000
      expect(within(dialogo).getByLabelText("Costo por unidad")).toHaveValue("1000");
      await waitFor(() => expect(within(dialogo).getByText("13")).toBeInTheDocument());
      // Falta elegir rubro, marca y unidad de medida
      expect(within(dialogo).getByRole("button", { name: "Crear artículo" })).toBeDisabled();
    });

    it("un costo con centavos se ve con coma y no vacío", async () => {
      sesion.permissions = ["marketplace:set", "compras:set", "productos:set"];
      // $36.018 ÷ 3 cajas ÷ 12 = $1.000,50
      simularApi(rutaRecepcion({}, [renglonSinAsociar(1, { subtotalFacturado: 36018, costoNuevo: 1000.5 })]), catalogos);
      await dibujar();

      fireEvent.click(screen.getByRole("button", { name: "Crear artículo para Gaseosa 500 ml" }));
      const dialogo = await screen.findByRole("dialog");
      expect(within(dialogo).getByLabelText("Costo por unidad")).toHaveValue("1000,5");
      const ganancia = within(dialogo).getByLabelText("Ganancia en tus listas");
      fireEvent.change(ganancia, { target: { value: "12,5" } });
      expect(ganancia).toHaveValue("12,5");
    });

    it("crea el artículo con el alta de siempre y deja el renglón asociado", async () => {
      sesion.permissions = ["marketplace:set", "compras:set", "productos:set"];
      const fetchMock = simularApi(
        rutaRecepcion({}, [renglonSinAsociar(1)]),
        (url, init) =>
          url === "/api/productos" && init?.method === "POST" ? respuestaJson({ producto: { Id: 555 } }, 201) : undefined,
        catalogos,
      );
      await dibujar();
      fireEvent.click(screen.getByRole("button", { name: "Crear artículo para Gaseosa 500 ml" }));
      const dialogo = await screen.findByRole("dialog");
      await waitFor(() => expect(within(dialogo).getByText("13")).toBeInTheDocument());

      for (const [campo, opcion] of [
        ["Rubro", "Bebidas"],
        ["Marca", "Coca-Cola"],
        ["Unidad de medida", "Unidad"],
      ]) {
        fireEvent.click(within(dialogo).getByRole("button", { name: new RegExp(campo) }));
        fireEvent.click(await screen.findByRole("option", { name: opcion }));
      }
      const crear = within(dialogo).getByRole("button", { name: "Crear artículo" });
      await waitFor(() => expect(crear).toBeEnabled());
      fireEvent.click(crear);

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      const alta = JSON.parse(String(llamadas(fetchMock, "POST").find(([u]) => u === "/api/productos")?.[1]?.body));
      expect(alta).toMatchObject({
        MarcaId: 2,
        RubroId: 1,
        UnidadMedidaId: 3,
        IvaId: 5,
        Codigo: 13,
        CodigoBarra: "7790895000997",
        CodigoBarraGenerado: false,
        Descripcion: "Gaseosa 500 ml",
        PrecioCosto: 1000,
        PreciosLista: [{ ListaPrecioId: 1, PorcentajeGanancia: 0, PrecioFinal: 1000 }],
      });
      // El renglón queda asociado al artículo nuevo
      expect(screen.queryByTestId("sin-asociar-1")).not.toBeInTheDocument();
      expect(within(screen.getByTestId("renglon-1")).getByText(/Cód\. 13 · Elegido recién/)).toBeInTheDocument();
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Artículo creado" }));
    });

    /** Abre "Crear artículo", elige rubro, marca y unidad, y crea; devuelve el cuerpo del alta. */
    async function crearArticulo(renglon: ReturnType<typeof renglonSinAsociar>) {
      sesion.permissions = ["marketplace:set", "compras:set", "productos:set"];
      const fetchMock = simularApi(
        rutaRecepcion({}, [renglon]),
        (url, init) =>
          url === "/api/productos" && init?.method === "POST" ? respuestaJson({ producto: { Id: 555 } }, 201) : undefined,
        catalogos,
      );
      await dibujar();
      fireEvent.click(screen.getByRole("button", { name: "Crear artículo para Gaseosa 500 ml" }));
      const dialogo = await screen.findByRole("dialog");
      await waitFor(() => expect(within(dialogo).getByText("13")).toBeInTheDocument());
      for (const [campo, opcion] of [
        ["Rubro", "Bebidas"],
        ["Marca", "Coca-Cola"],
        ["Unidad de medida", "Unidad"],
      ]) {
        fireEvent.click(within(dialogo).getByRole("button", { name: new RegExp(campo) }));
        fireEvent.click(await screen.findByRole("option", { name: opcion }));
      }
      const crear = within(dialogo).getByRole("button", { name: "Crear artículo" });
      await waitFor(() => expect(crear).toBeEnabled());
      fireEvent.click(crear);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      return JSON.parse(String(llamadas(fetchMock, "POST").find(([u]) => u === "/api/productos")?.[1]?.body));
    }

    it("precarga el IVA de la factura del proveedor (10,5 %), no el de 21 %", async () => {
      const base = renglonSinAsociar(1);
      const alta = await crearArticulo({
        ...base,
        articuloProveedor: { ...base.articuloProveedor, ivaPorcentaje: 10.5 },
      });
      expect(alta.IvaId).toBe(4);
    });

    it("un código de barras autogenerado por el proveedor no se copia: usa uno propio y lo marca como generado", async () => {
      const base = renglonSinAsociar(1);
      const alta = await crearArticulo({
        ...base,
        articuloProveedor: { ...base.articuloProveedor, codigoBarra: "1001234567890", codigoBarraGenerado: true },
      });
      expect(alta.CodigoBarraGenerado).toBe(true);
      expect(alta.CodigoBarra).toMatch(/^100\d{9}$/);
      expect(alta.CodigoBarra).not.toBe("1001234567890");
    });

    it("un código de apariencia propia pero NO autogenerado se copia tal cual (manda el servidor, no el patrón)", async () => {
      const base = renglonSinAsociar(1);
      const alta = await crearArticulo({
        ...base,
        articuloProveedor: { ...base.articuloProveedor, codigoBarra: "1001234567890", codigoBarraGenerado: false },
      });
      expect(alta).toMatchObject({ CodigoBarra: "1001234567890", CodigoBarraGenerado: false });
    });

    it("el administrador también lo ve", async () => {
      sesion.roles = [{ Tipo: "ADMINISTRADOR" }];
      simularApi(rutaRecepcion({}, [renglonSinAsociar(1)]), catalogos);
      await dibujar();
      expect(screen.getByRole("button", { name: "Crear artículo para Gaseosa 500 ml" })).toBeInTheDocument();
    });

    it("no ofrece crear uno nuevo en un renglón que ya tiene artículo", async () => {
      sesion.permissions = ["marketplace:set", "compras:set", "productos:set"];
      simularApi(rutaRecepcion(), catalogos);
      await dibujar();
      expect(screen.queryByRole("button", { name: /Crear artículo/ })).not.toBeInTheDocument();
    });
  });
});

describe("dos renglones del mismo artículo (SPEC-PROV-013)", () => {
  const FACTOR = "Factor de Gaseosa 500 ml";
  const GANANCIA = "Porcentaje de ganancia de Minorista para Gaseosa 500 ml";
  const RECIBIDO = "Recibido de Gaseosa 500 ml";
  const campos = (etiqueta: string) => screen.getAllByLabelText(etiqueta) as HTMLInputElement[];
  const valores = (etiqueta: string) => campos(etiqueta).map((c) => c.value);
  const { articuloProveedor, articuloTienda } = renglonRecepcion(1);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("el factor y la ganancia se copian al otro renglón; lo recibido no", async () => {
    const fetchMock = simularApi(
      rutaRecepcion({}, [renglonRecepcion(1), renglonRecepcion(2, { articuloProveedor, articuloTienda })]),
      rutaAccion(),
    );
    await dibujar();

    fireEvent.change(campos(FACTOR)[1], { target: { value: "6" } });
    fireEvent.change(campos(GANANCIA)[0], { target: { value: "80" } });
    fireEvent.change(campos(RECIBIDO)[0], { target: { value: "2,5" } });
    expect(valores(FACTOR)).toEqual(["6", "6"]);
    expect(valores(GANANCIA)).toEqual(["80", "80"]);
    expect(valores(RECIBIDO)).toEqual(["2,5", "3"]);

    fireEvent.change(campos(RECIBIDO)[0], { target: { value: "3" } });
    fireEvent.click(guardar());
    await waitFor(() => expect(cuerpoPost(fetchMock)).not.toBeNull());
    const comun = { articuloId: 901, factor: 6, preciosLista: [{ listaPrecioId: 1, porcentajeGanancia: 80 }] };
    expect(cuerpoPost(fetchMock).renglones).toMatchObject([comun, comun]);
  });

  it("al elegir el artículo en un renglón quedan asociados los dos", async () => {
    simularApi(
      rutaRecepcion({}, [renglonSinAsociar(1), renglonSinAsociar(2, { articuloProveedor })]),
      (url) =>
        url.startsWith("/api/compras/productos")
          ? respuestaJson({
              data: [{ Id: 321, Codigo: 15, CodigoBarra: "779", Descripcion: "Coca-Cola 500 ml", PrecioCosto: 1000, PreciosLista: [] }],
            })
          : undefined,
    );
    await dibujar();
    expect(screen.getByTestId("que-falta")).toHaveTextContent("Falta asociar 1 artículo");

    fireEvent.change(campos("Buscar artículo para Gaseosa 500 ml")[0], { target: { value: "coca" } });
    fireEvent.click(await screen.findByRole("button", { name: /Coca-Cola 500 ml/ }));

    expect(screen.queryByTestId("sin-asociar-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sin-asociar-2")).not.toBeInTheDocument();
  });

  it("entre artículos distintos no se copia nada", async () => {
    simularApi(rutaRecepcion({}, [renglonRecepcion(1), renglonRecepcion(2)]));
    await dibujar();
    fireEvent.change(campos(FACTOR)[0], { target: { value: "6" } });
    expect(valores(FACTOR)).toEqual(["6", "12"]);
  });
});
