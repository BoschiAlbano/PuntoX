/**
 * Bloque de verificación de la ficha del superadmin (SPEC-PROV-011, T16).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import VerificacionProveedor, {
  URL_CONSTANCIA_ARCA,
  type PerfilVerificacion,
} from "./VerificacionProveedor";

const perfil = (estado: PerfilVerificacion["estadoVerificacion"]): PerfilVerificacion => ({
  descripcion: "Distribuidora mayorista",
  estadoVerificacion: estado,
  fechaSolicitudVerificacion: "2026-12-01T12:00:00.000Z",
  fechaVerificacion: null,
  observacionVerificacion: null,
  mostrarEnDirectorio: true,
  preciosPublicos: "SOLO_CLIENTES",
});

const fetchMock = vi.fn();

const montar = (estado: PerfilVerificacion["estadoVerificacion"]) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <VerificacionProveedor tenantId="7" cuit="30-12345678-9" perfil={perfil(estado)} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", fetchMock);
});

describe("VerificacionProveedor", () => {
  it("abrir la constancia es un enlace y no llama a la API", () => {
    montar("PENDIENTE");
    const enlace = screen.getByRole("button", { name: /ver constancia en arca/i });
    expect(enlace).toHaveAttribute("href", URL_CONSTANCIA_ARCA);
    fireEvent.click(enlace);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("copia el CUIT al portapapeles", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    montar("PENDIENTE");
    fireEvent.click(screen.getByRole("button", { name: /copiar cuit/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("30-12345678-9"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pendiente: verifica sin motivo", async () => {
    montar("PENDIENTE");
    fireEvent.click(screen.getByRole("button", { name: "Verificar" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/admin/tenants/7/verificacion");
    expect(JSON.parse(init.body)).toEqual({ accion: "VERIFICAR" });
  });

  it("rechazar exige motivo y no llama a la API sin él", async () => {
    montar("PENDIENTE");
    fireEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText("El motivo es obligatorio.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "CUIT no coincide" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      accion: "RECHAZAR",
      observacion: "CUIT no coincide",
    });
  });

  it("verificado: solo ofrece quitar, con motivo", async () => {
    montar("VERIFICADO");
    expect(screen.queryByRole("button", { name: "Verificar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /quitar verificación/i }));
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Baja de ARCA" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      accion: "QUITAR",
      observacion: "Baja de ARCA",
    });
  });

  it("muestra el error 409 cuando el estado cambió", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: "El estado de la verificación ya cambió." }),
    });
    montar("PENDIENTE");
    fireEvent.click(screen.getByRole("button", { name: "Verificar" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(/ya cambió/)).toBeInTheDocument();
  });

  it("sin solicitar: no hay acciones de decisión", () => {
    montar("SIN_SOLICITAR");
    expect(screen.queryByRole("button", { name: "Verificar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rechazar" })).toBeNull();
  });
});
