/**
 * Pantalla Cambios de precio: listado, filtros, detalle, acciones y permisos (SPEC-PREC-001, T09).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { llamadas, respuestaError, respuestaJson, simularApi } from "@/components/marketplace/test-utils";
import type { CambioDelHistorial, RenglonDelHistorial } from "@/lib/precios/cambios";
import { useUserStore } from "@/store/useUserStore";
import { cambio, renglon } from "./fixtures-tests";
import CambiosPrecio from "./index";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  const Caja = ({ children }: any) => <div>{children}</div>;
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen }: any) => (isOpen ? <div role="dialog">{children}</div> : null),
    ModalContent: Caja,
    ModalHeader: Caja,
    ModalBody: Caja,
    ModalFooter: Caja,
  };
});

const pagina = (data: unknown[], totalPages = 1) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 10, totalPages },
});

let invalidar: ReturnType<typeof vi.spyOn>;

function abrir({
  filas = [cambio()],
  totalPages = 1,
  renglones = [renglon()],
  patch = () => respuestaJson({ success: true, id: 1, estado: "CANCELADO" }),
  permisos = ["productos:get", "productos:set"],
}: {
  filas?: CambioDelHistorial[];
  totalPages?: number;
  renglones?: RenglonDelHistorial[];
  patch?: () => Promise<unknown>;
  permisos?: string[];
} = {}) {
  useUserStore.setState({ roles: [], permissions: permisos } as any);
  const fetchMock = simularApi((url, init) => {
    if (!url.startsWith("/api/precios/cambios")) return undefined;
    if (init?.method === "PATCH") return patch();
    const params = new URL(url, "http://x").searchParams;
    if (params.has("Id")) {
      const elegido = filas.find((f) => f.Id === Number(params.get("Id")));
      const resultado = params.get("resultado");
      return respuestaJson({
        cambio: elegido,
        ...pagina(renglones.filter((r) => !resultado || r.resultado === resultado)),
      });
    }
    const estado = params.get("estado");
    return respuestaJson(
      pagina(filas.filter((f) => !estado || f.estado === estado), totalPages),
    );
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  invalidar = vi.spyOn(queryClient, "invalidateQueries");
  render(
    <QueryClientProvider client={queryClient}>
      <CambiosPrecio />
    </QueryClientProvider>,
  );
  const listados = () =>
    fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes("sortBy="));
  return { fetchMock, listados, user: userEvent.setup() };
}

// El nombre accesible de la fila lo arma react-aria con sus celdas
const fila = (id: number) => screen.findByLabelText(`Fila ${id}`);
const clavesInvalidadas = () => invalidar.mock.calls.map(([f]: any) => f.queryKey[0]);

describe("CambiosPrecio", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra número, vigencia, regla, artículos, estado, usuario y resultados", async () => {
    abrir({
      filas: [
        cambio({ Id: 1, numero: 7, fecha: "2026-12-07", estado: "APLICADO", habiaCambiado: 3, omitidos: 1 }),
        cambio({ Id: 2, numero: 8, enCurso: true, descripcion: null }),
      ],
    });
    const uno = await fila(1);
    for (const t of ["7", "07/12/2026", "Aumento lácteos", "+8 % al costo", "40", "Aplicado", "Ana Gómez", "3 habían cambiado · 1 omitido"]) {
      expect(within(uno).getByText(t)).toBeInTheDocument();
    }
    expect(within(await fila(2)).getByText("Aplicándose")).toBeInTheDocument();
  });

  it("busca, filtra, ordena y pagina en el servidor", async () => {
    const { user, listados } = abrir({ totalPages: 3 });
    await fila(1);
    expect(listados()[0]).toContain("sortBy=numero&sortOrder=desc");

    await user.click(screen.getByRole("button", { name: /next page/i }));
    await waitFor(() => expect(listados().at(-1)).toContain("page=2"));

    await user.click(screen.getByRole("columnheader", { name: /VIGENCIA/ }));
    await waitFor(() => expect(listados().at(-1)).toMatch(/page=1&.*sortBy=fecha&sortOrder=asc/));

    await user.type(screen.getByRole("textbox", { name: "Buscar en la tabla" }), "lácteos");
    await waitFor(() => expect(listados().at(-1)).toContain("q=l%C3%A1cteos"));

    await user.click(screen.getByRole("button", { name: /filtrar por estado/i }));
    await user.click(await screen.findByRole("option", { name: "Cancelado" }));
    await waitFor(() => expect(listados().at(-1)).toContain("estado=CANCELADO"));
    // También está en la tabla de impresión, oculta
    expect((await screen.findAllByText("Ningún cambio coincide con lo que buscás")).length).toBeGreaterThan(0);
  });

  it("sin ningún cambio lleva a Actualizar precios", async () => {
    abrir({ filas: [] });
    expect(await screen.findByRole("link", { name: /actualizar precios/i })).toHaveAttribute(
      "href",
      "/productos/actualizar-precios",
    );
  });

  it("las acciones dependen del estado", async () => {
    abrir({
      filas: [
        cambio({ Id: 1, numero: 1 }),
        cambio({ Id: 2, numero: 2, enCurso: true }),
        cambio({ Id: 3, numero: 3, estado: "APLICADO" }),
        cambio({ Id: 4, numero: 4, estado: "CANCELADO" }),
      ],
    });
    const botones = async (id: number) =>
      within(await fila(id)).getAllByRole("button").map((b) => b.textContent);
    expect(await botones(1)).toEqual(["Ver", "Aplicar ahora", "Cancelar"]);
    expect(await botones(2)).toEqual(["Ver", "Terminar de aplicar"]);
    expect(await botones(3)).toEqual(["Ver"]);
    expect(await botones(4)).toEqual(["Ver"]);
  });

  it("sin productos:set es solo lectura", async () => {
    abrir({ permisos: ["productos:get"] });
    const botones = within(await fila(1)).getAllByRole("button");
    expect(botones.map((b) => b.textContent)).toEqual(["Ver"]);
  });

  it("cancelar pide confirmación y recuerda el aviso a los clientes", async () => {
    const { user, fetchMock } = abrir({ filas: [cambio({ avisado: true })] });
    await user.click(within(await fila(1)).getByRole("button", { name: /^Cancelar/ }));
    const dialogo = screen.getByRole("dialog");
    expect(
      within(dialogo).getByText("Ya avisaste a tus clientes. Van a ver que este cambio se canceló."),
    ).toBeInTheDocument();
    expect(llamadas(fetchMock, "PATCH")).toHaveLength(0);

    await user.click(within(dialogo).getByRole("button", { name: "Cancelar el cambio" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(JSON.parse(llamadas(fetchMock, "PATCH")[0][1].body)).toEqual({ id: 1, accion: "CANCELAR" });
    expect(clavesInvalidadas()).toContain("cambios-precio");
    expect(clavesInvalidadas()).not.toContain("productos-generic");
  });

  it("aplicar ahora actualiza también los artículos", async () => {
    const { user } = abrir({
      filas: [cambio({ avisado: true })],
      patch: () =>
        respuestaJson({ id: 1, estado: "APLICADO", articulosActualizados: 39, habiaCambiado: 2, omitidos: 1 }),
    });
    await user.click(within(await fila(1)).getByRole("button", { name: /^Aplicar ahora/ }));
    const dialogo = screen.getByRole("dialog");
    expect(
      within(dialogo).getByText("Avisaste que regía desde el 07/12 y se va a aplicar hoy."),
    ).toBeInTheDocument();
    await user.click(within(dialogo).getByRole("button", { name: "Aplicar ahora" }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "39 artículos actualizados · 2 habían cambiado · 1 omitido",
          color: "success",
        }),
      ),
    );
    expect(clavesInvalidadas()).toEqual(
      expect.arrayContaining(["cambios-precio", "articulos-con-precios", "productos-generic", "producto-detail"]),
    );
  });

  it("si quedó una parte, lo dice", async () => {
    const { user } = abrir({
      patch: () =>
        respuestaJson({ id: 1, estado: "INCOMPLETO", articulosActualizados: 9, habiaCambiado: 0, omitidos: 0 }),
    });
    await user.click(within(await fila(1)).getByRole("button", { name: /^Aplicar ahora/ }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Aplicar ahora" }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          color: "warning",
          description:
            "Se aplicó una parte. El resto se completa solo a la madrugada, o podés terminarlo ahora.",
        }),
      ),
    );
  });

  it("un 409 muestra el mensaje y refresca", async () => {
    const { user, listados } = abrir({
      patch: () => respuestaError(409, "El cambio de precios ya se aplicó"),
    });
    await user.click(within(await fila(1)).getByRole("button", { name: /^Cancelar/ }));
    const antes = listados().length;
    await user.click(screen.getByRole("button", { name: "Cancelar el cambio" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("El cambio de precios ya se aplicó");
    await waitFor(() => expect(listados().length).toBeGreaterThan(antes));
    expect(addToast).not.toHaveBeenCalled();
  });

  describe("detalle", () => {
    const aplicado = cambio({ estado: "APLICADO", habiaCambiado: 1 });
    const abrirDetalle = async (opciones: Parameters<typeof abrir>[0]) => {
      const r = abrir(opciones);
      await r.user.click(within(await fila(1)).getByRole("button", { name: /^Ver/ }));
      return { ...r, dialogo: within(screen.getByRole("dialog")) };
    };

    it("muestra antes y después por lista y filtra por resultado", async () => {
      const { user, dialogo } = await abrirDetalle({
        filas: [aplicado],
        renglones: [
          renglon({ Id: 1, resultado: "HABIA_CAMBIADO" }),
          renglon({ Id: 2, lista: "Mayorista", listaPrecioId: 3, resultado: "APLICADO" }),
        ],
      });
      const costo = await dialogo.findByRole("row", { name: /Costo/ });
      expect(costo).toHaveTextContent(/900,00.*970,00.*Había cambiado/);
      expect(dialogo.getByRole("row", { name: /Mayorista/ })).toHaveTextContent("Aplicado");

      await user.click(dialogo.getByRole("button", { name: "Había cambiado" }));
      await waitFor(() => expect(dialogo.queryByRole("row", { name: /Mayorista/ })).toBeNull());
      await user.click(dialogo.getByRole("button", { name: "Omitidos" }));
      expect(await dialogo.findByText("No se omitió ningún artículo.")).toBeInTheDocument();
    });

    it("avisa si los productos se borraron", async () => {
      const { dialogo } = await abrirDetalle({ filas: [aplicado], renglones: [] });
      expect(await dialogo.findByText(/se borraron definitivamente/)).toBeInTheDocument();
    });

    it("programado: renglones pendientes y sin filtros", async () => {
      const { dialogo } = await abrirDetalle({});
      expect(await dialogo.findByText("Pendiente")).toBeInTheDocument();
      expect(dialogo.queryByRole("button", { name: "Omitidos" })).toBeNull();
    });
  });
});
