/**
 * "Avisame cuando haya" en las tarjetas del catálogo (SPEC-PROV-012, D10).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { TarjetaCatalogo, type ItemTarjetaCatalogo } from "./TarjetaCatalogo";
import { TarjetaProductoPublico } from "./TarjetaProductoPublico";
import type { ItemGeneralNoClienteDto } from "./useCatalogoGeneral";
import { llamadas, renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

const { addToast, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  sesion: { roles: [], permissions: [] as string[] },
}));
vi.mock("@heroui/react", async () => ({
  ...(await vi.importActual<typeof import("@heroui/react")>("@heroui/react")),
  addToast,
}));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const SIN_STOCK = { tipo: "SIN_STOCK", texto: "Sin stock" } as const;

const deCliente = (stock: ItemTarjetaCatalogo["stock"]): ItemTarjetaCatalogo => ({
  publicacionId: 1,
  proveedor: { id: 100, nombre: "Norte" },
  descripcion: "Yerba",
  foto: null,
  marca: "",
  unidadVenta: { nombre: "Unidad", unidades: 1 },
  cantidadMinima: 1,
  multiploVenta: 1,
  precio: 100,
  precioPorUnidad: 100,
  precioSinIva: null,
  stock,
});

const publico = (stock: ItemGeneralNoClienteDto["stock"]): ItemGeneralNoClienteDto => ({
  relacion: "NO_CLIENTE",
  publicacionId: 2,
  proveedor: { id: 300, nombre: "Centro" },
  descripcion: "Fideos",
  descripcionLarga: null,
  foto: null,
  marca: "",
  rubro: "",
  categoria: null,
  enPromocion: false,
  unidadVenta: { nombre: "Unidad", unidades: 1 },
  stock,
});

const api = (
  publicacionIds: number[],
  escribir: (init: RequestInit) => Promise<unknown> = (init) =>
    respuestaJson({ publicacionId: 1, pedido: init.method === "POST" }),
) =>
  simularApi((url, init) =>
    url.startsWith("/api/marketplace/avisos-reposicion")
      ? init?.method
        ? escribir(init)
        : respuestaJson({ publicacionIds })
      : undefined,
  );

const ambas = (
  <>
    <TarjetaCatalogo item={deCliente(SIN_STOCK)} onAgregar={vi.fn()} />
    <TarjetaProductoPublico item={publico(SIN_STOCK)} />
  </>
);

describe("BotonAvisame", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sesion.permissions = ["marketplace:set"];
  });

  it("aparece para clientes y no clientes, con una sola consulta por pantalla", async () => {
    const fetchMock = api([2]);
    renderConQuery(ambas);
    expect(await screen.findByRole("button", { name: /quitar aviso/i })).toHaveAccessibleName(/fideos/i);
    expect(screen.getByRole("button", { name: "Avisame cuando haya Yerba" })).toBeEnabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("con stock no aparece ni consulta", () => {
    const fetchMock = api([]);
    renderConQuery(
      <>
        <TarjetaCatalogo item={deCliente({ tipo: "POCAS", texto: "Pocas" })} onAgregar={vi.fn()} />
        <TarjetaProductoPublico item={publico({ tipo: "DISPONIBLE", texto: "Disponible" })} />
      </>,
    );
    expect(screen.queryByRole("button", { name: /avisame/i })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sin marketplace:set, o en la vista previa del proveedor, no aparece ni consulta", () => {
    const fetchMock = api([]);
    const { unmount } = renderConQuery(<TarjetaCatalogo item={deCliente(SIN_STOCK)} />);
    expect(screen.queryByRole("button", { name: /avisame/i })).toBeNull();
    unmount();
    sesion.permissions = ["marketplace:get"];
    renderConQuery(ambas);
    expect(screen.queryByRole("button", { name: /avisame/i })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("se pide y se quita", async () => {
    const fetchMock = api([]);
    renderConQuery(ambas);
    const pedir = await screen.findByRole("button", { name: "Avisame cuando haya Yerba" });
    await waitFor(() => expect(pedir).toBeEnabled());
    fireEvent.click(pedir);
    const quitar = await screen.findByRole("button", { name: /yerba. quitar aviso/i });
    await waitFor(() => expect(quitar).toBeEnabled());
    expect(JSON.parse(String(llamadas(fetchMock, "POST")[0][1]?.body))).toEqual({ publicacionId: 1 });

    fireEvent.click(quitar);
    expect(await screen.findByRole("button", { name: "Avisame cuando haya Yerba" })).toBeInTheDocument();
    await waitFor(() =>
      expect(llamadas(fetchMock, "DELETE")[0]?.[0]).toBe("/api/marketplace/avisos-reposicion?publicacionId=1"),
    );
  });

  it("si ya hay stock (409) vuelve atrás y lo dice", async () => {
    api([], () => respuestaError(409, "Este producto ya tiene stock", undefined, "CONFLICT"));
    renderConQuery(ambas);
    const pedir = await screen.findByRole("button", { name: "Avisame cuando haya Yerba" });
    await waitFor(() => expect(pedir).toBeEnabled());
    fireEvent.click(pedir);
    await waitFor(() => expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Ya hay stock" })));
    expect(await screen.findByRole("button", { name: "Avisame cuando haya Yerba" })).toBeInTheDocument();
  });
});
