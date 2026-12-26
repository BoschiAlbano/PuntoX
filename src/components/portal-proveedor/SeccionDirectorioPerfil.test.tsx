/**
 * Sección "Directorio y verificación" del perfil comercial (SPEC-PROV-011, T14).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PerfilComercialForm } from "./PerfilComercialForm";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});

const base = {
  perfil: {
    descripcion: "Mayorista",
    depositoPedidosId: 1,
    depositoPedidosNombre: "Casa Central",
    fechaActualizacion: null,
    montoMinimoPedido: 0,
    aceptaContraEntrega: true,
    aceptaAnticipado: false,
    diasToleranciaDeudaVencida: 0,
    revisarTodosLosPedidos: false,
    permiteRetiro: false,
    diasVigenciaReserva: 3,
    estadoVerificacion: "SIN_SOLICITAR",
    observacionVerificacion: null,
    mostrarEnDirectorio: false,
    preciosPublicos: "OCULTOS",
  },
  comercio: null,
  sucursales: [{ id: 1, nombre: "Casa Central" }],
  faltaParaVerificar: [] as { codigo: string; texto: string }[],
};

const json = (body: unknown, status = 200) =>
  Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });

function montar(datos: unknown = base, post?: () => Promise<unknown>) {
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      return json({ perfil: { ...(datos as typeof base).perfil, ...JSON.parse(String(init.body)) } });
    }
    if (init?.method === "POST") return post?.() ?? json({ ok: true });
    return json(datos);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}
    >
      <PerfilComercialForm />
    </QueryClientProvider>,
  );
  return fetchMock;
}

const llamadas = (m: ReturnType<typeof vi.fn>, metodo: string) =>
  m.mock.calls.filter(([, i]) => i?.method === metodo);

describe("Directorio y verificación del perfil", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra el estado y la observación", async () => {
    montar({
      ...base,
      perfil: { ...base.perfil, estadoVerificacion: "RECHAZADO", observacionVerificacion: "Falta el logo" },
    });
    expect(await screen.findByText("Rechazado")).toBeInTheDocument();
    expect(screen.getByText(/Falta el logo/)).toBeInTheDocument();
  });

  it("lista lo que falta y deshabilita 'Pedir verificación'", async () => {
    montar({ ...base, faltaParaVerificar: [{ codigo: "ZONA", texto: "una zona de reparto" }] });
    expect(await screen.findByText("Falta: una zona de reparto")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /pedir verificación/i })).toBeDisabled();
  });

  it("pide la verificación cuando no falta nada", async () => {
    const fetchMock = montar();
    const boton = await screen.findByRole("button", { name: /pedir verificación/i });
    await waitFor(() => expect(boton).toBeEnabled());
    fireEvent.click(boton);
    await waitFor(() => expect(llamadas(fetchMock, "POST")).toHaveLength(1));
    expect(llamadas(fetchMock, "POST")[0][0]).toBe("/api/portal-proveedor/perfil/verificacion");
  });

  it("un 400 muestra el mensaje del servidor", async () => {
    montar(base, () => json({ error: { message: "Todavía falta completar datos" } }, 400));
    fireEvent.click(await screen.findByRole("button", { name: /pedir verificación/i }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ color: "danger", description: "Todavía falta completar datos" }),
      ),
    );
  });

  it("con la verificación pendiente no ofrece pedirla", async () => {
    montar({ ...base, perfil: { ...base.perfil, estadoVerificacion: "PENDIENTE" } });
    await screen.findByText("Pendiente de revisión");
    expect(screen.queryByRole("button", { name: /pedir verificación/i })).toBeNull();
  });

  it("el interruptor del directorio se guarda con el PATCH y aclara que requiere verificación", async () => {
    const fetchMock = montar();
    const interruptor = await screen.findByRole("switch", { name: /aparecer en el directorio/i });
    expect(screen.getByText(/solo se ve en el directorio si tu comercio está verificado/i)).toBeInTheDocument();
    fireEvent.click(interruptor);
    fireEvent.click(screen.getByRole("button", { name: /^guardar$/i }));
    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    expect(JSON.parse(llamadas(fetchMock, "PATCH")[0][1].body)).toEqual({ mostrarEnDirectorio: true });
  });

  it("con cambios sin guardar no deja pedir la verificación", async () => {
    montar();
    fireEvent.click(await screen.findByRole("switch", { name: /aparecer en el directorio/i }));
    expect(screen.getByRole("button", { name: /pedir verificación/i })).toBeDisabled();
    expect(screen.getByTestId("aviso-cambios-sin-guardar")).toHaveTextContent(
      "Guardá primero los cambios del perfil para poder pedir la verificación.",
    );
  });

  it("sin cambios sin guardar no muestra el aviso de guardar primero", async () => {
    montar();
    await screen.findByRole("button", { name: /pedir verificación/i });
    expect(screen.queryByTestId("aviso-cambios-sin-guardar")).toBeNull();
  });

  it("con faltantes y cambios sin guardar muestra ambos avisos", async () => {
    montar({ ...base, faltaParaVerificar: [{ codigo: "ZONA", texto: "una zona de reparto" }] });
    fireEvent.click(await screen.findByRole("switch", { name: /aparecer en el directorio/i }));
    expect(screen.getByText("Falta: una zona de reparto")).toBeInTheDocument();
    expect(screen.getByTestId("aviso-cambios-sin-guardar")).toBeInTheDocument();
  });
});
