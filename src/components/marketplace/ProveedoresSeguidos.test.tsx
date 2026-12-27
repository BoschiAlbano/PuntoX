/**
 * "Proveedores que sigo" (SPEC-PROV-012, D12).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import ProveedoresSeguidos from "./ProveedoresSeguidos";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

const { addToast, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  sesion: { roles: [], permissions: [] as string[] },
}));
vi.mock("@heroui/react", async () => ({
  ...(await vi.importActual<typeof import("@heroui/react")>("@heroui/react")),
  addToast,
}));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const seguido = (id: number, extra: Record<string, unknown> = {}) => ({
  proveedor: { id, nombre: `Proveedor ${id}`, logo: null, localidad: "Córdoba", verificado: false },
  silenciado: false,
  tiposSilenciados: [],
  fechaSeguimiento: "2026-12-20T15:00:00.000Z",
  esCliente: false,
  disponible: true,
  ...extra,
});

const api = (data: unknown[], borrar: () => Promise<unknown> = () => respuestaJson({ seguimiento: null })) =>
  simularApi((url, init) => {
    if (init?.method === "DELETE") return borrar();
    return url.startsWith("/api/marketplace/seguidos")
      ? respuestaJson({ data, pagination: { total: data.length, page: 1, limit: 24, totalPages: data.length ? 1 : 0 } })
      : undefined;
  });

const dejar = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /^siguiendo a proveedor 1/i }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Dejar de seguir" }));
};

describe("ProveedoresSeguidos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sesion.permissions = ["marketplace:set"];
  });

  it("muestra lo silenciado, y el que ya no aparece se puede dejar pero no abrir", async () => {
    api([
      seguido(1, { tiposSilenciados: ["PROMOCION", "AVISO"], esCliente: true }),
      seguido(2, { silenciado: true, disponible: false }),
    ]);
    renderConQuery(<ProveedoresSeguidos />);
    expect(await screen.findByTestId("seguido-1")).toHaveTextContent("Silenciaste: Promociones, Avisos");
    expect(screen.getByTestId("seguido-1")).toHaveTextContent("Sos cliente");
    expect(screen.getByTestId("seguido-2")).toHaveTextContent("Silenciado: no recibís sus novedades");
    expect(screen.queryByRole("button", { name: "Ver a Proveedor 2" })).toBeNull();
    expect(screen.getByRole("button", { name: /^siguiendo a proveedor 2/i })).toBeInTheDocument();
  });

  it("al dejar de seguir sale de la lista al instante", async () => {
    api([seguido(1), seguido(2)], () => new Promise(() => undefined));
    renderConQuery(<ProveedoresSeguidos />);
    await dejar();
    await waitFor(() => expect(screen.queryByTestId("seguido-1")).toBeNull());
    expect(screen.getByTestId("seguido-2")).toBeInTheDocument();
  });

  it("si falla, vuelve a la lista con el mensaje", async () => {
    api([seguido(1)], () => respuestaError(500, "Falló el servidor"));
    renderConQuery(<ProveedoresSeguidos />);
    await dejar();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ description: "Falló el servidor" })),
    );
    expect(await screen.findByTestId("seguido-1")).toBeInTheDocument();
  });

  it("vacía invita a explorar; sin marketplace:set no hay botones para cambiar", async () => {
    api([]);
    const { unmount } = renderConQuery(<ProveedoresSeguidos />);
    expect(await screen.findByText(/todavía no seguís a ningún proveedor/i)).toBeInTheDocument();
    unmount();

    sesion.permissions = ["marketplace:get"];
    api([seguido(1)]);
    renderConQuery(<ProveedoresSeguidos />);
    await screen.findByTestId("seguido-1");
    expect(screen.queryByRole("button", { name: /siguiendo/i })).toBeNull();
  });
});
