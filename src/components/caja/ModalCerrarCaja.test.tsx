/**
 * ModalCerrarCaja (SPEC-CAJA-001 T16): esperado del backend, diferencia en vivo,
 * motivos obligatorios y errores del servidor.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ModalCerrarCaja, MOTIVO_CIERRE_MAX } from "./ModalCerrarCaja";
import { presentarResumenCaja } from "./CajaResumenCompartido";
import { CajaApiError } from "@/hooks/useCaja";
import { cajaAbierta, resumenLedger } from "@/test/cajaFixtures";

const cierreLedger = () =>
  presentarResumenCaja(cajaAbierta({ MontoInicial: "1000.00" as any }), resumenLedger());

function montar(
  props: Partial<React.ComponentProps<typeof ModalCerrarCaja>> = {},
) {
  const onConfirmar = vi.fn().mockResolvedValue(undefined);
  const onOpenChange = vi.fn();
  const onImprimir = vi.fn();
  const utils = render(
    <ModalCerrarCaja
      isOpen
      onOpenChange={onOpenChange}
      modo="ORDINARIO"
      cierre={cierreLedger()}
      responsableNombre="Juan Pérez"
      isClosing={false}
      onConfirmar={onConfirmar}
      onImprimir={onImprimir}
      {...props}
    />,
  );
  return { ...utils, onConfirmar, onOpenChange, onImprimir };
}

const campoContado = () => screen.getByLabelText("Efectivo contado en la caja");
const botonConfirmar = () => screen.getByRole("button", { name: /Confirmar Cierre/i });

describe("ModalCerrarCaja", () => {
  it("muestra el efectivo esperado que calculó el backend, sin recalcularlo", () => {
    montar();
    // Apertura 1000 + 5500 - 500 de efectivo (backend: 6000)
    expect(screen.getByText("Efectivo esperado en el cajón")).toBeInTheDocument();
    expect(screen.getByText("$6.000,00")).toBeInTheDocument();
  });

  it("muestra el esperado del backend aunque no coincida con lo que sumarían las filas", () => {
    const cierre = presentarResumenCaja(
      cajaAbierta({ MontoInicial: "1000.00" as any }),
      resumenLedger({ efectivoEsperado: "9999.00" }),
    );
    montar({ cierre });
    expect(screen.getByText("$9.999,00")).toBeInTheDocument();
    expect(screen.queryByText("$6.000,00")).toBeNull();
  });

  it("sin esperado informado muestra 'No disponible'", () => {
    const cierre = presentarResumenCaja(
      cajaAbierta({ MontoInicial: "1000.00" as any }),
      resumenLedger({ efectivoEsperado: null }),
    );
    montar({ cierre });
    expect(screen.getByText("No disponible")).toBeInTheDocument();
  });

  it("el botón confirmar está deshabilitado hasta cargar el efectivo contado", async () => {
    const user = userEvent.setup();
    montar();
    expect(botonConfirmar()).toBeDisabled();
    await user.type(campoContado(), "6000");
    expect(botonConfirmar()).toBeEnabled();
  });

  it("diferencia en vivo: cuadra perfecto cuando contado = esperado, y no pide motivo", async () => {
    const user = userEvent.setup();
    const { onConfirmar } = montar();
    await user.type(campoContado(), "6000");
    expect(screen.getByRole("status")).toHaveTextContent("cuadra perfecto");
    expect(screen.queryByLabelText(/Motivo de la diferencia/i)).toBeNull();

    await user.click(botonConfirmar());
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(onConfirmar).toHaveBeenCalledWith({
      montoCierre: 6000,
      motivoDiferencia: undefined,
      motivoCierreExcepcional: undefined,
    });
  });

  it("el punto del contado es separador de miles: \"6.000\" son seis mil y cuadra", async () => {
    const user = userEvent.setup();
    const { onConfirmar } = montar();
    await user.type(campoContado(), "6.000");
    expect(campoContado()).toHaveValue("6.000");
    expect(screen.getByRole("status")).toHaveTextContent("cuadra perfecto");

    await user.click(botonConfirmar());
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(onConfirmar).toHaveBeenCalledWith(expect.objectContaining({ montoCierre: 6000 }));
  });

  it("coma decimal con miles: \"5.999,50\" da una diferencia de -$0,50", async () => {
    const user = userEvent.setup();
    montar();
    await user.type(campoContado(), "5.999,50");
    expect(screen.getByRole("status")).toHaveTextContent("Diferencia: -$0,50");
  });

  it("diferencia en vivo: faltante con signo negativo y pide el motivo", async () => {
    const user = userEvent.setup();
    montar();
    await user.type(campoContado(), "5900");
    const estado = screen.getByRole("status");
    expect(estado).toHaveTextContent("Diferencia: -$100,00");
    expect(estado).toHaveTextContent("falta dinero en el cajón");
    expect(screen.getByLabelText(/Motivo de la diferencia/i)).toBeInTheDocument();
  });

  it("diferencia en vivo: sobrante con signo positivo", async () => {
    const user = userEvent.setup();
    montar();
    await user.type(campoContado(), "6050,50");
    const estado = screen.getByRole("status");
    expect(estado).toHaveTextContent("Diferencia: +$50,50");
    expect(estado).toHaveTextContent("hay dinero de más");
  });

  it("diferencia ≠ 0 sin motivo: no manda el cierre y marca el motivo como obligatorio", async () => {
    const user = userEvent.setup();
    const { onConfirmar } = montar();
    await user.type(campoContado(), "5900");
    await user.click(botonConfirmar());

    expect(onConfirmar).not.toHaveBeenCalled();
    expect(
      await screen.findByText("Indicá el motivo de la diferencia para cerrar la caja"),
    ).toBeInTheDocument();
  });

  it("un motivo en blanco (solo espacios) tampoco alcanza", async () => {
    const user = userEvent.setup();
    const { onConfirmar } = montar();
    await user.type(campoContado(), "5900");
    await user.type(screen.getByLabelText(/Motivo de la diferencia/i), "    ");
    await user.click(botonConfirmar());
    expect(onConfirmar).not.toHaveBeenCalled();
  });

  it("diferencia ≠ 0 con motivo: manda contado y motivo (sin espacios sobrantes)", async () => {
    const user = userEvent.setup();
    const { onConfirmar } = montar();
    await user.type(campoContado(), "5900");
    await user.type(
      screen.getByLabelText(/Motivo de la diferencia/i),
      "  Vuelto mal dado  ",
    );
    await user.click(botonConfirmar());

    await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
    expect(onConfirmar).toHaveBeenCalledWith({
      montoCierre: 5900,
      motivoDiferencia: "Vuelto mal dado",
      motivoCierreExcepcional: undefined,
    });
  });

  it("el motivo de la diferencia tiene un tope de 500 caracteres", async () => {
    expect(MOTIVO_CIERRE_MAX).toBe(500);
    const user = userEvent.setup();
    montar();
    await user.type(campoContado(), "5900");
    const motivo = screen.getByLabelText(/Motivo de la diferencia/i);
    expect(motivo).toHaveAttribute("maxlength", "500");
  });

  it("contado en 0 es válido (no quedó efectivo) y calcula la diferencia contra el esperado", async () => {
    const user = userEvent.setup();
    const { onConfirmar } = montar();
    await user.type(campoContado(), "0");
    expect(screen.getByRole("status")).toHaveTextContent("Diferencia: -$6.000,00");
    await user.type(screen.getByLabelText(/Motivo de la diferencia/i), "Se retiró todo");
    await user.click(botonConfirmar());
    await waitFor(() =>
      expect(onConfirmar).toHaveBeenCalledWith(
        expect.objectContaining({ montoCierre: 0, motivoDiferencia: "Se retiró todo" }),
      ),
    );
  });

  it("no acepta letras ni negativos en el efectivo contado", async () => {
    const user = userEvent.setup();
    montar();
    await user.type(campoContado(), "abc-12");
    expect(campoContado()).toHaveValue("12");
  });

  describe("cierre excepcional", () => {
    it("aclara de quién es la caja y que queda registrado con el usuario y el motivo", () => {
      montar({ modo: "EXCEPCIONAL" });
      const nota = screen.getByRole("note");
      expect(nota).toHaveTextContent("Vas a cerrar la caja de Juan Pérez como supervisión");
      expect(nota).toHaveTextContent("Queda registrado con tu usuario y el motivo");
      expect(screen.getByText("Cierre excepcional")).toBeInTheDocument();
    });

    it("exige el motivo aunque el conteo cuadre: sin motivo no manda el cierre", async () => {
      const user = userEvent.setup();
      const { onConfirmar } = montar({ modo: "EXCEPCIONAL" });
      await user.type(campoContado(), "6000");
      await user.click(botonConfirmar());

      expect(onConfirmar).not.toHaveBeenCalled();
      expect(
        await screen.findByText("El cierre excepcional requiere un motivo"),
      ).toBeInTheDocument();
    });

    it("con motivo manda el motivo excepcional; el de la diferencia solo si hay diferencia", async () => {
      const user = userEvent.setup();
      const { onConfirmar } = montar({ modo: "EXCEPCIONAL" });
      await user.type(campoContado(), "6000");
      await user.type(
        screen.getByLabelText(/Motivo del cierre excepcional/i),
        "Responsable ausente",
      );
      await user.click(botonConfirmar());

      await waitFor(() => expect(onConfirmar).toHaveBeenCalledTimes(1));
      expect(onConfirmar).toHaveBeenCalledWith({
        montoCierre: 6000,
        motivoDiferencia: undefined,
        motivoCierreExcepcional: "Responsable ausente",
      });
    });

    it("con diferencia pide los dos motivos y el motivo excepcional tiene tope de 500", async () => {
      const user = userEvent.setup();
      const { onConfirmar } = montar({ modo: "EXCEPCIONAL" });
      await user.type(campoContado(), "5900");
      expect(screen.getByLabelText(/Motivo de la diferencia/i)).toBeInTheDocument();
      const excepcional = screen.getByLabelText(/Motivo del cierre excepcional/i);
      expect(excepcional).toHaveAttribute("maxlength", "500");

      // Falta el motivo de la diferencia: no manda
      await user.type(excepcional, "Responsable ausente");
      await user.click(botonConfirmar());
      expect(onConfirmar).not.toHaveBeenCalled();

      await user.type(screen.getByLabelText(/Motivo de la diferencia/i), "Faltante");
      await user.click(botonConfirmar());
      await waitFor(() =>
        expect(onConfirmar).toHaveBeenCalledWith({
          montoCierre: 5900,
          motivoDiferencia: "Faltante",
          motivoCierreExcepcional: "Responsable ausente",
        }),
      );
    }, 15000); // tipea dos motivos: bajo la carga de la suite completa supera los 5 s

    it("el modo ordinario no muestra el campo del motivo excepcional ni el aviso", () => {
      montar({ modo: "ORDINARIO" });
      expect(screen.queryByLabelText(/Motivo del cierre excepcional/i)).toBeNull();
      expect(screen.queryByRole("note")).toBeNull();
    });
  });

  describe("errores del servidor", () => {
    it("409 COBROS_PENDIENTES: muestra el mensaje, la cantidad y el acceso a Cobros", async () => {
      const user = userEvent.setup();
      const error = new CajaApiError(
        "No se puede cerrar la caja: hay 3 comprobantes pendientes de cobro.",
        409,
        "CONFLICT",
        { codigo: "COBROS_PENDIENTES", pendientesCount: 3 },
      );
      const { onConfirmar } = montar({
        onConfirmar: vi.fn().mockRejectedValue(error),
      });
      void onConfirmar;
      await user.type(campoContado(), "6000");
      await user.click(botonConfirmar());

      const alerta = await screen.findByRole("alert");
      expect(alerta).toHaveTextContent("hay 3 comprobantes pendientes de cobro");
      expect(screen.getByText("3 cobros pendientes")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Ir a Cobros" })).toHaveAttribute(
        "href",
        "/caja/cobros",
      );
    });

    it("409 de la última caja operativa (POR_USUARIO): lo dice claro y ofrece Cobros", async () => {
      const user = userEvent.setup();
      montar({
        onConfirmar: vi.fn().mockRejectedValue(
          new CajaApiError(
            "No se puede cerrar la caja: es la última caja operativa de la sucursal y hay 2 comprobantes pendientes de cobro.",
            409,
            "CONFLICT",
            { codigo: "COBROS_PENDIENTES", pendientesCount: 2, ultimaCajaOperativa: true },
          ),
        ),
      });
      await user.type(campoContado(), "6000");
      await user.click(botonConfirmar());

      const alerta = await screen.findByRole("alert");
      expect(alerta).toHaveTextContent("es la última caja operativa de la sucursal");
      expect(alerta).toHaveTextContent("solo supervisión puede hacer un cierre excepcional");
      expect(screen.getByText("2 cobros pendientes")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Ir a Cobros" })).toBeInTheDocument();
    });

    it("el 409 de pendientes común no muestra el aviso de última caja", async () => {
      const user = userEvent.setup();
      montar({
        onConfirmar: vi.fn().mockRejectedValue(
          new CajaApiError("hay 3 pendientes", 409, "CONFLICT", {
            codigo: "COBROS_PENDIENTES",
            pendientesCount: 3,
          }),
        ),
      });
      await user.type(campoContado(), "6000");
      await user.click(botonConfirmar());
      await screen.findByRole("alert");
      expect(screen.queryByText(/última caja operativa/)).toBeNull();
    });

    it("un solo cobro pendiente va en singular", async () => {
      const user = userEvent.setup();
      montar({
        onConfirmar: vi
          .fn()
          .mockRejectedValue(
            new CajaApiError("hay 1 pendiente", 409, "CONFLICT", {
              codigo: "COBROS_PENDIENTES",
              pendientesCount: 1,
            }),
          ),
      });
      await user.type(campoContado(), "6000");
      await user.click(botonConfirmar());
      expect(await screen.findByText("1 cobro pendiente")).toBeInTheDocument();
    });

    it("otro error se muestra como texto, sin chip de pendientes ni '[object Object]'", async () => {
      const user = userEvent.setup();
      montar({
        onConfirmar: vi
          .fn()
          .mockRejectedValue(new CajaApiError("La caja ya fue cerrada", 409, "CONFLICT")),
      });
      await user.type(campoContado(), "6000");
      await user.click(botonConfirmar());

      const alerta = await screen.findByRole("alert");
      expect(alerta).toHaveTextContent("La caja ya fue cerrada");
      expect(alerta).not.toHaveTextContent("[object Object]");
      expect(screen.queryByText(/cobros? pendientes?/i)).toBeNull();
      expect(screen.queryByRole("link", { name: "Ir a Cobros" })).toBeNull();
    });

    it("sesión suspendida: avisa que hace falta un cierre excepcional", async () => {
      const user = userEvent.setup();
      montar({
        onConfirmar: vi.fn().mockRejectedValue(
          new CajaApiError("Sesión suspendida", 409, "CONFLICT", {
            motivo: "SESION_SUSPENDIDA",
          }),
        ),
      });
      await user.type(campoContado(), "6000");
      await user.click(botonConfirmar());
      expect(
        await screen.findByText("Hace falta un cierre excepcional de supervisión."),
      ).toBeInTheDocument();
    });

    it("un error que no es CajaApiError también se muestra como texto", async () => {
      const user = userEvent.setup();
      montar({ onConfirmar: vi.fn().mockRejectedValue(new Error("Sin conexión")) });
      await user.type(campoContado(), "6000");
      await user.click(botonConfirmar());
      expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión");
    });
  });

  it("inconsistente: avisa que el sistema no va a dejar cerrar", () => {
    montar({ inconsistente: true });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "no va a dejar cerrar la caja hasta resolverlos",
    );
  });

  it("la ganancia de ventas se rotula como informativa y no es efectivo", () => {
    montar({ gananciaVentas: 1234.5 });
    expect(
      screen.getByText(/Ganancia de ventas \(informativa, no es efectivo\): \$1\.234,50/),
    ).toBeInTheDocument();
  });

  it("imprimir el reporte llama al callback del padre", async () => {
    const user = userEvent.setup();
    const { onImprimir } = montar();
    await user.click(screen.getByRole("button", { name: /Imprimir Reporte/i }));
    expect(onImprimir).toHaveBeenCalledTimes(1);
  });

  it("al cerrarse y volver a abrir arranca vacío (sin conteo ni errores anteriores)", async () => {
    const user = userEvent.setup();
    const { rerender, onConfirmar, onOpenChange, onImprimir } = montar({
      onConfirmar: vi.fn().mockRejectedValue(new Error("Falló")),
    });
    void onConfirmar;
    await user.type(campoContado(), "6000");
    await user.click(botonConfirmar());
    await screen.findByRole("alert");

    const props = {
      onOpenChange,
      modo: "ORDINARIO" as const,
      cierre: cierreLedger(),
      isClosing: false,
      onConfirmar: vi.fn(),
      onImprimir,
    };
    rerender(<ModalCerrarCaja isOpen={false} {...props} />);
    rerender(<ModalCerrarCaja isOpen {...props} />);

    await waitFor(() => expect(campoContado()).toHaveValue(""));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
