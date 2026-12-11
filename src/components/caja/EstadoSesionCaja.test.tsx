/**
 * EstadoSesionCaja (SPEC-CAJA-001 T16): los textos salen de las capacidades que
 * informa el backend; la pantalla no calcula permisos.
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { EstadoSesionCaja } from "./EstadoSesionCaja";
import { cajaAbierta, capacidades, sesion } from "@/test/cajaFixtures";

describe("EstadoSesionCaja", () => {
  it("no renderiza nada sin sesión o sin caja", () => {
    const { container, rerender } = render(
      <EstadoSesionCaja sesion={null} caja={cajaAbierta()} puedeCerrarExcepcional={false} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(
      <EstadoSesionCaja sesion={sesion()} caja={null} puedeCerrarExcepcional={false} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("responsable que puede cerrar: rol de responsable y sin aviso", () => {
    render(
      <EstadoSesionCaja
        sesion={sesion({
          esResponsable: true,
          capacidades: capacidades({ cerrarOrdinariamente: true }),
        })}
        caja={cajaAbierta()}
        puedeCerrarExcepcional={false}
      />,
    );
    expect(screen.getByText("Sos la persona responsable")).toBeInTheDocument();
    expect(screen.getByText("Caja compartida")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("operador compartido no responsable: avisa que solo el responsable cierra y pide cierre excepcional a supervisión", () => {
    render(
      <EstadoSesionCaja
        sesion={sesion({ capacidades: capacidades({ operar: true }) })}
        caja={cajaAbierta()}
        puedeCerrarExcepcional={false}
      />,
    );
    expect(screen.getByText("Podés operar en esta caja")).toBeInTheDocument();
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent(
      "Podés cobrar y registrar movimientos en esta caja, pero solo Juan Pérez puede cerrarla.",
    );
    expect(aviso).toHaveTextContent("pedí un cierre excepcional a supervisión");
  });

  it("supervisor: el aviso le ofrece el cierre excepcional", () => {
    render(
      <EstadoSesionCaja
        sesion={sesion({
          capacidades: capacidades({ operar: false, cerrarExcepcionalmente: true }),
        })}
        caja={cajaAbierta()}
        puedeCerrarExcepcional
      />,
    );
    expect(screen.getByText("Solo consulta")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Como supervisor podés hacer un cierre excepcional.",
    );
  });

  it("turno único sin capacidad de operar: modo consulta", () => {
    render(
      <EstadoSesionCaja
        sesion={sesion({
          modalidad: "TURNO_UNICO",
          capacidades: capacidades({ operar: false }),
        })}
        caja={cajaAbierta()}
        puedeCerrarExcepcional={false}
      />,
    );
    expect(screen.getByText("Turno único")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "la ves en modo consulta y solo Juan Pérez puede cerrarla",
    );
  });

  it("sesión suspendida: muestra el chip y el aviso de que nadie opera ni cierra de forma ordinaria", () => {
    render(
      <EstadoSesionCaja
        sesion={sesion({
          suspendida: true,
          capacidades: capacidades({ operar: false, cerrarExcepcionalmente: true }),
        })}
        caja={cajaAbierta()}
        puedeCerrarExcepcional
      />,
    );
    expect(screen.getByText("Sesión suspendida")).toBeInTheDocument();
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent("Caja suspendida: Juan Pérez ya no puede operar.");
    expect(aviso).toHaveTextContent("ni la cierra de forma ordinaria");
    expect(aviso).toHaveTextContent("Como supervisor podés hacer un cierre excepcional.");
  });

  it("modalidad POR_USUARIO: avisa que no está disponible y es sólo consulta", () => {
    render(
      <EstadoSesionCaja
        sesion={sesion({ modalidad: "POR_USUARIO" })}
        caja={cajaAbierta()}
        puedeCerrarExcepcional={false}
      />,
    );
    expect(screen.getByText("Caja por usuario")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "todavía no está disponible. Solo se puede consultar.",
    );
  });

  it("toma el nombre del responsable de la apertura si la sesión no lo trae", () => {
    render(
      <EstadoSesionCaja
        sesion={sesion({ responsable: null })}
        caja={cajaAbierta()}
        puedeCerrarExcepcional={false}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("solo Juan Pérez puede cerrarla");
  });
});
