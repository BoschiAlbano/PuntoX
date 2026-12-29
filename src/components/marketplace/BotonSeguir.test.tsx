/**
 * Seguir, silenciar y dejar de seguir (SPEC-PROV-012, D1, D2), sobre la página "Explorar proveedores".
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import ExplorarProveedores from "./ExplorarProveedores";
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

const proveedor = (id: number, seguimiento: unknown) => ({
  id,
  nombre: `Proveedor ${id}`,
  logo: null,
  localidad: null,
  descripcion: null,
  estadoVinculo: null,
  montoMinimo: 0,
  diasEntregaFueraZona: null,
  repartoEnTuZona: null,
  diasReparto: null,
  seguimiento,
});

const SIGUE = { silenciado: false, tiposSilenciados: [] as string[] };

/** Una respuesta que se resuelve cuando el test quiere. */
function pendiente() {
  let resolver!: (r: unknown) => void;
  const promesa = new Promise<unknown>((r) => (resolver = r));
  return { promesa, responder: async (r: Promise<unknown>) => resolver(await r) };
}

const montar = (data: unknown[], escribir: (url: string, init?: RequestInit) => Promise<unknown> | undefined = () => undefined) => {
  const fetchMock = simularApi(
    (url, init) => (init?.method ? escribir(url, init) : undefined),
    (url) =>
      url.startsWith("/api/marketplace/proveedores?")
        ? respuestaJson({
            data,
            pagination: { total: data.length, page: 1, limit: 12, totalPages: 1 },
            zonaDisponible: true,
            aviso: null,
          })
        : undefined,
  );
  renderConQuery(<ExplorarProveedores />);
  return fetchMock;
};

const abrirMenu = async () => fireEvent.click(await screen.findByRole("button", { name: /^siguiendo a proveedor 1/i }));

describe("BotonSeguir", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sesion.permissions = ["marketplace:get", "marketplace:set"];
  });

  it("seguir se ve al instante, antes de que responda el servidor", async () => {
    const { promesa, responder } = pendiente();
    const fetchMock = montar([proveedor(1, null), proveedor(2, null)], () => promesa);
    fireEvent.click(await screen.findByRole("button", { name: "Seguir a Proveedor 1" }));

    expect(await screen.findByRole("button", { name: /^siguiendo a proveedor 1/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Seguir a Proveedor 2" })).toBeInTheDocument();
    await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(1));
    expect(llamadas(fetchMock, "POST")[0][0]).toBe("/api/marketplace/proveedores/1/seguir");

    await responder(respuestaJson({ seguimiento: SIGUE }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^siguiendo a proveedor 1/i })).toBeEnabled());
  });

  it("si falla, vuelve atrás con el mensaje", async () => {
    montar([proveedor(1, null)], () => respuestaError(404, "No encontramos a este proveedor"));
    fireEvent.click(await screen.findByRole("button", { name: "Seguir a Proveedor 1" }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "No encontramos a este proveedor", color: "danger" }),
      ),
    );
    expect(await screen.findByRole("button", { name: "Seguir a Proveedor 1" })).toBeInTheDocument();
  });

  it("dejar de seguir vuelve a 'Seguir'", async () => {
    const fetchMock = montar([proveedor(1, SIGUE)], () => respuestaJson({ seguimiento: null }));
    await abrirMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Dejar de seguir" }));
    expect(await screen.findByRole("button", { name: "Seguir a Proveedor 1", hidden: true })).toBeInTheDocument();
    await waitFor(() => expect(llamadas(fetchMock, "DELETE")).toHaveLength(1));
  });

  it("silenciar conserva los tipos, se ve al instante y vuelve atrás si falla", async () => {
    const { promesa, responder } = pendiente();
    const fetchMock = montar([proveedor(1, { silenciado: false, tiposSilenciados: ["PROMOCION"] })], () => promesa);
    await abrirMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Silenciar" }));

    expect(await screen.findByRole("button", { name: /proveedor 1, silenciado/i, hidden: true })).toBeInTheDocument();
    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    const [url, init] = llamadas(fetchMock, "PATCH")[0];
    expect(url).toBe("/api/marketplace/proveedores/1/preferencias");
    expect(JSON.parse(String(init?.body))).toEqual({ silenciado: true, tiposSilenciados: ["PROMOCION"] });

    await responder(respuestaError(500, "Falló el servidor"));
    await waitFor(() => expect(addToast).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /proveedor 1, silenciado/i, hidden: true })).toBeNull();
  });

  it("se eligen los tipos y la reposición no se puede silenciar", async () => {
    const fetchMock = montar([proveedor(1, SIGUE)], () =>
      respuestaJson({ seguimiento: { silenciado: false, tiposSilenciados: ["AVISO"] } }),
    );
    await abrirMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Elegir qué recibir" }));

    fireEvent.click(await screen.findByRole("switch", { name: "Avisos" }));
    expect(screen.getAllByRole("switch").map((s) => s.closest("label")?.textContent)).toEqual([
      "Silenciar todo",
      "Productos nuevos",
      "Promociones",
      "Cambios de precio",
      "Avisos",
      "Visitas",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    expect(JSON.parse(String(llamadas(fetchMock, "PATCH")[0][1]?.body))).toEqual({
      silenciado: false,
      tiposSilenciados: ["AVISO"],
    });
  });

  it("sin marketplace:set no aparece", async () => {
    sesion.permissions = ["marketplace:get"];
    montar([proveedor(1, null), proveedor(2, SIGUE)]);
    await screen.findByText("Proveedor 1");
    expect(screen.queryByRole("button", { name: /seguir|siguiendo/i })).toBeNull();
  });
});
