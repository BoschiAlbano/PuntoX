/**
 * Tests del modal "Resolver inconsistencia" (SPEC-FISC-003 T13).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});

import ResolverInconsistenciaModal from "./ResolverInconsistenciaModal";

type Respuesta = { ok: boolean; json: () => Promise<unknown> };

function renderModal(respuesta: Respuesta) {
  const fetchMock = vi.fn(async () => respuesta);
  vi.stubGlobal("fetch", fetchMock);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidar = vi.spyOn(queryClient, "invalidateQueries");
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <ResolverInconsistenciaModal
        isOpen
        onClose={onClose}
        comprobanteId={10}
        etiqueta="Factura B #00000012"
      />
    </QueryClientProvider>,
  );
  return { fetchMock, invalidar, onClose };
}

const MOTIVO = "Lo hablamos con el contador y con ARCA";

describe("ResolverInconsistenciaModal", () => {
  beforeEach(() => addToast.mockClear());
  afterEach(() => vi.unstubAllGlobals());

  it("explica cada acción y arranca en volver a verificar", async () => {
    renderModal({ ok: true, json: async () => ({}) });
    expect(await screen.findByText("Resolver inconsistencia")).toBeInTheDocument();
    expect(screen.getByText(/Factura B #00000012/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Volver a verificar en ARCA/)).toBeChecked();
    expect(screen.getByText(/No se carga ningún CAE a mano/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Derivar a soporte técnico/)).not.toBeChecked();
    expect(screen.getByText(/No cambia el estado del comprobante/)).toBeInTheDocument();
  });

  it("el motivo es obligatorio y de al menos 10 caracteres: no envía y marca el error", async () => {
    const { fetchMock } = renderModal({ ok: true, json: async () => ({}) });
    const confirmar = await screen.findByRole("button", { name: "Verificar y consolidar" });

    await userEvent.click(confirmar);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await screen.findByText(/al menos 10 caracteres/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Motivo/), "corto");
    await userEvent.click(confirmar);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(/al menos 10 caracteres/)).toBeInTheDocument();
  });

  it("los espacios de los costados no cuentan para el mínimo", async () => {
    const { fetchMock } = renderModal({ ok: true, json: async () => ({}) });
    await userEvent.type(await screen.findByLabelText(/Motivo/), "   corto    ");
    await userEvent.click(screen.getByRole("button", { name: "Verificar y consolidar" }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reverificar: manda motivo y acción, avisa y refresca comprobante e historial", async () => {
    const { fetchMock, invalidar } = renderModal({
      ok: true,
      json: async () => ({
        success: true,
        accion: "REVERIFICAR_Y_CONSOLIDAR",
        resuelto: true,
        estadoVisible: "Sí",
        mensaje: "ARCA coincide: quedó autorizado",
      }),
    });

    await userEvent.type(await screen.findByLabelText(/Motivo/), `  ${MOTIVO}  `);
    await userEvent.click(screen.getByRole("button", { name: "Verificar y consolidar" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/facturacion/electronica/10/resolver");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      motivo: MOTIVO,
      accion: "REVERIFICAR_Y_CONSOLIDAR",
    });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Inconsistencia resuelta",
          description: "ARCA coincide: quedó autorizado",
          color: "success",
        }),
      ),
    );
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["comprobante"] });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["historial-fiscal", 10] });
    // Sin exportación, no hay descarga
    expect(screen.queryByRole("button", { name: /Descargar archivo/ })).not.toBeInTheDocument();
  });

  it("reverificar sin éxito avisa que sigue inconsistente", async () => {
    renderModal({
      ok: true,
      json: async () => ({
        success: false,
        accion: "REVERIFICAR_Y_CONSOLIDAR",
        resuelto: false,
        estadoVisible: "Inconsistente",
        mensaje: "ARCA sigue sin coincidir",
      }),
    });
    await userEvent.type(await screen.findByLabelText(/Motivo/), MOTIVO);
    await userEvent.click(screen.getByRole("button", { name: "Verificar y consolidar" }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Verificación hecha: sigue inconsistente",
          color: "warning",
        }),
      ),
    );
  });

  it("derivar a soporte: ofrece descargar la exportación como JSON", async () => {
    const exportacion = { comprobanteId: 10, intentos: [{ intentoNumero: 1 }] };
    const { fetchMock } = renderModal({
      ok: true,
      json: async () => ({
        success: false,
        accion: "DERIVAR_A_SOPORTE",
        resuelto: false,
        estadoVisible: "Inconsistente",
        mensaje: "Derivación registrada",
        exportacionSoporte: exportacion,
      }),
    });

    const crearUrl = vi.fn(() => "blob:soporte");
    const revocar = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: crearUrl, revokeObjectURL: revocar }));
    let descargado: { nombre: string; href: string } | null = null;
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        descargado = { nombre: this.download, href: this.href };
      });

    await userEvent.click(await screen.findByLabelText(/Derivar a soporte técnico/));
    await userEvent.type(screen.getByLabelText(/Motivo/), MOTIVO);
    await userEvent.click(screen.getByRole("button", { name: "Derivar a soporte" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ motivo: MOTIVO, accion: "DERIVAR_A_SOPORTE" });

    await userEvent.click(
      await screen.findByRole("button", { name: /Descargar archivo para soporte/ }),
    );
    expect(crearUrl).toHaveBeenCalledTimes(1);
    const blob = (crearUrl.mock.calls[0] as unknown as [Blob])[0];
    expect(JSON.parse(await blob.text())).toEqual(exportacion);
    expect(descargado).toEqual({
      nombre: "soporte-fiscal-comprobante-10.json",
      href: expect.stringContaining("blob:soporte"),
    });
    expect(revocar).toHaveBeenCalledWith("blob:soporte");
    click.mockRestore();
  });

  it("si la API falla muestra el error y deja corregir y reintentar", async () => {
    const { onClose } = renderModal({
      ok: false,
      json: async () => ({ error: { message: "No tenés permiso para resolver" } }),
    });
    await userEvent.type(await screen.findByLabelText(/Motivo/), MOTIVO);
    await userEvent.click(screen.getByRole("button", { name: "Verificar y consolidar" }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "No tenés permiso para resolver",
          color: "danger",
        }),
      ),
    );
    // Sigue el formulario con lo escrito
    expect(screen.getByLabelText(/Motivo/)).toHaveValue(MOTIVO);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Cancelar cierra sin enviar", async () => {
    const { fetchMock, onClose } = renderModal({ ok: true, json: async () => ({}) });
    await userEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
