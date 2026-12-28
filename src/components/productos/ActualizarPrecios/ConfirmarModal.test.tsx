/**
 * Tests de ConfirmarModal: textos (SPEC-COR-001, A27, D2) y aplicar ahora o programar
 * (SPEC-PREC-001, T08).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConfirmarModal } from "./ConfirmarModal";
import { ErrorCambioPrecio, type ReglaActualizacion } from "@/hooks/useActualizarPrecios";
import type { VistaPreviaCambio } from "@/lib/precios/cambios";
import { fechaArgentina, sumarDias } from "@/lib/utils/rangoFechas";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return {
    ...actual,
    Modal: ({ children, isOpen, placement, backdrop, scrollBehavior, motionProps }: any) =>
      isOpen ? (
        <div data-testid="modal" data-props={[placement, backdrop, scrollBehavior, !!motionProps].join()}>
          {children}
        </div>
      ) : null,
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

const URL_PREVIA = "/api/precios/actualizar-masivo/vista-previa";
const URL_AUDIENCIA = "/api/portal-proveedor/comunicados/audiencia";
const en = (dias: number) => sumarDias(fechaArgentina(new Date()), dias);
const respuesta = (cuerpo: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => cuerpo }) as Response;

const previa = (extra: Partial<VistaPreviaCambio> = {}): VistaPreviaCambio => ({
  articulos: 3,
  omitidos: 0,
  renglones: 6,
  superposiciones: { articulos: 0, cambios: [] },
  aviso: null,
  ...extra,
});
const AVISO: VistaPreviaCambio["aviso"] = {
  tiendas: 34,
  articulosPublicados: 3,
  audienciaSugerida: { audiencia: "CLIENTES", audienciaRefIds: [] },
};

let responderPrevia: () => Response;
const fetchMock = vi.fn();
const pedidos = (url: string) =>
  fetchMock.mock.calls.filter(([u]) => u === url).map(([, init]) => JSON.parse(init.body));

beforeEach(() => {
  vi.clearAllMocks();
  responderPrevia = () => respuesta(previa());
  fetchMock.mockImplementation(async (url: string) => {
    if (url === URL_PREVIA) return responderPrevia();
    if (url === URL_AUDIENCIA) return respuesta({ tiendas: 40, clientes: 34 });
    return respuesta({ data: [{ Id: 5, Nombre: "Mayorista" }] });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const boton = (name: string) => screen.getByRole("button", { name });
const elegirProgramar = () => fireEvent.click(screen.getByRole("radio", { name: "Programar para" }));
const ponerFecha = (value: string) =>
  fireEvent.change(screen.getByLabelText("Fecha"), { target: { value } });

function renderModal(
  regla: Partial<ReglaActualizacion> = {},
  extra: { onConfirm?: () => Promise<void> | void; onClose?: () => void; count?: number } = {},
) {
  const completa: ReglaActualizacion = {
    objetivo: "todas_las_listas",
    listaPrecioId: null,
    tipo: "incremento_porcentaje",
    valor: 10,
    redondear: false,
    redondeoTipo: "none",
    ...regla,
  };
  const onConfirm = extra.onConfirm ?? vi.fn();
  const onClose = extra.onClose ?? vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
    <ConfirmarModal
      isOpen
      onClose={onClose}
      onConfirm={onConfirm}
      regla={completa}
      articuloIds={Array.from({ length: extra.count ?? 3 }, (_, i) => i + 1)}
      listas={[{ Id: 5, Nombre: "Mayorista" }]}
      isApplying={false}
    />
    </QueryClientProvider>,
  );
  return { onConfirm, onClose };
}

describe("ConfirmarModal - textos de A27", () => {
  it("muestra la cantidad de artículos", () => {
    renderModal({}, { count: 7 });
    expect(screen.getByText("7 artículos")).toBeInTheDocument();
  });

  it("listas: dice que se modifica el % de ganancia de todas las listas y que se omiten los artículos sin costo", () => {
    renderModal({ objetivo: "todas_las_listas" });
    const p = screen.getByText(/Estás por actualizar/i);
    expect(p).toHaveTextContent("el % de ganancia de todas sus listas de precio activas");
    expect(p).toHaveTextContent("el precio final se recalcula desde el costo");
    expect(p).toHaveTextContent("Los artículos sin precio de costo se omiten.");
  });

  it("lista específica: habla del % de ganancia de la lista elegida y omite los artículos sin costo", () => {
    renderModal({ objetivo: "lista_especifica", listaPrecioId: 1 });
    const p = screen.getByText(/Estás por actualizar/i);
    expect(p).toHaveTextContent("el % de ganancia de la lista elegida");
    expect(p).toHaveTextContent("Los artículos sin precio de costo se omiten.");
  });

  it("costo: habla del precio de costo y NO dice que se omiten artículos sin costo", () => {
    renderModal({ objetivo: "costo" });
    const p = screen.getByText(/Estás por actualizar/i);
    expect(p).toHaveTextContent("el precio de costo");
    expect(p).toHaveTextContent("con su markup");
    expect(p).not.toHaveTextContent("sin precio de costo se omiten");
    expect(p).not.toHaveTextContent("% de ganancia");
  });

  it("listas + porcentaje: tipo 'incremento en % sobre la ganancia actual' y valor en %", () => {
    renderModal({ objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 });
    expect(screen.getByText("incremento en % sobre la ganancia actual")).toBeInTheDocument();
    expect(screen.getByText("10%")).toBeInTheDocument();
  });

  it("listas + descuento porcentual: 'descuento en % sobre la ganancia actual'", () => {
    renderModal({ objetivo: "todas_las_listas", tipo: "decremento_porcentaje", valor: 10 });
    expect(screen.getByText("descuento en % sobre la ganancia actual")).toBeInTheDocument();
  });

  it("listas + monto fijo: 'suma de puntos de ganancia' y valor en puntos", () => {
    renderModal({ objetivo: "todas_las_listas", tipo: "incremento_fijo", valor: 5 });
    expect(screen.getByText("suma de puntos de ganancia")).toBeInTheDocument();
    expect(screen.getByText("5 pts")).toBeInTheDocument();
  });

  it("listas + descuento fijo: 'resta de puntos de ganancia'", () => {
    renderModal({ objetivo: "lista_especifica", listaPrecioId: 1, tipo: "decremento_fijo", valor: 5 });
    expect(screen.getByText("resta de puntos de ganancia")).toBeInTheDocument();
    expect(screen.getByText("5 pts")).toBeInTheDocument();
  });

  it("costo + monto fijo: 'incremento fijo' y valor en pesos", () => {
    renderModal({ objetivo: "costo", tipo: "incremento_fijo", valor: 50 });
    expect(screen.getByText("incremento fijo")).toBeInTheDocument();
    expect(screen.getByText("$50")).toBeInTheDocument();
    expect(screen.queryByText(/puntos de ganancia/i)).not.toBeInTheDocument();
  });

  it("costo + porcentaje: 'incremento en porcentaje' (sin hablar de ganancia)", () => {
    renderModal({ objetivo: "costo", tipo: "incremento_porcentaje", valor: 10 });
    expect(screen.getByText("incremento en porcentaje")).toBeInTheDocument();
    expect(screen.queryByText(/sobre la ganancia actual/i)).not.toBeInTheDocument();
  });

  it("muestra el redondeo solo cuando está activo", () => {
    renderModal({ redondear: true, redondeoTipo: "ceil_99" });
    expect(screen.getByText(/Ceil \$99/)).toBeInTheDocument();
  });

  it("no muestra la fila de redondeo si está desactivado", () => {
    renderModal({ redondear: false });
    expect(screen.queryByText("Redondeo:")).not.toBeInTheDocument();
  });

  it("los botones llaman a onConfirm y onClose", () => {
    const { onConfirm, onClose } = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /Confirmar y Aplicar/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Cancelar/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("ConfirmarModal - aplicar ahora", () => {
  it("queda elegido, confirma sin opciones y dice que no se puede deshacer", async () => {
    const { onConfirm } = renderModal();
    expect(screen.getByRole("radio", { name: "Aplicar ahora" })).toBeChecked();
    expect(screen.getByText(/no se puede deshacer/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Fecha")).not.toBeInTheDocument();
    expect(screen.getByTestId("modal")).toHaveAttribute("data-props", "center,opaque,inside,true");
    fireEvent.click(boton("Confirmar y aplicar"));
    expect(onConfirm).toHaveBeenCalledWith({});
  });

  it("muestra cuántos cambian, cuántos se omiten y los que ya están programados", async () => {
    responderPrevia = () =>
      respuesta(
        previa({
          articulos: 12,
          omitidos: 2,
          superposiciones: {
            articulos: 12,
            cambios: [{ id: 1, numero: 1, fecha: "2026-12-05", articulos: 12 }],
          },
        }),
      );
    renderModal({}, { count: 15 });
    expect(screen.getByText("Revisando los artículos…")).toBeInTheDocument();
    expect(await screen.findByText("12 artículos cambian de precio")).toBeInTheDocument();
    expect(screen.getByText(/2 se omiten · 1 queda igual/)).toBeInTheDocument();
    expect(
      screen.getByText(
        "12 artículos tienen un cambio programado para el 05/12, que después va a reemplazar este precio.",
      ),
    ).toBeInTheDocument();
  });

  it("si falla la vista previa, lo dice y deja aplicar", async () => {
    responderPrevia = () => respuesta({ error: { message: "Sin base" } }, 500);
    const { onConfirm } = renderModal();
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin base");
    fireEvent.click(boton("Confirmar y aplicar"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("dos toques seguidos confirman una sola vez", () => {
    const { onConfirm } = renderModal({}, { onConfirm: vi.fn(() => new Promise<void>(() => {})) });
    fireEvent.click(boton("Confirmar y aplicar"));
    fireEvent.click(boton("Confirmar y aplicar"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("ConfirmarModal - programar", () => {
  it("manda la fecha y la descripción, y explica cómo se calcula y cómo se cancela", () => {
    const { onConfirm } = renderModal();
    elegirProgramar();
    expect(screen.getByText(/Se calcula sobre el precio de hoy/)).toHaveTextContent(
      "Se calcula sobre el precio de hoy. Si un artículo tiene otro cambio programado, no se suman: gana el último.",
    );
    expect(screen.queryByText(/no se puede deshacer/)).not.toBeInTheDocument();
    expect(screen.getByText("Lo podés cancelar antes de esa fecha en Cambios de precio.")).toBeInTheDocument();
    ponerFecha(en(5));
    fireEvent.change(screen.getByLabelText("Descripción (opcional)"), { target: { value: " Lácteos " } });
    fireEvent.click(boton("Programar cambio"));
    expect(onConfirm).toHaveBeenCalledWith({ vigenteDesde: en(5), descripcion: "Lácteos" });
  });

  it.each([
    ["", "Elegí la fecha"],
    [en(0), "Elegí una fecha a partir de mañana o aplicalo ahora"],
    [en(91), "Se puede programar hasta 90 días para adelante"],
  ])("no manda la fecha %s", (fecha, mensaje) => {
    const { onConfirm } = renderModal();
    elegirProgramar();
    if (fecha) ponerFecha(fecha);
    fireEvent.click(boton("Programar cambio"));
    expect(screen.getByText(mensaje)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it.each([1, 90])("acepta a %i días", (dias) => {
    const { onConfirm } = renderModal();
    elegirProgramar();
    ponerFecha(en(dias));
    fireEvent.click(boton("Programar cambio"));
    expect(onConfirm).toHaveBeenCalledWith({ vigenteDesde: en(dias) });
  });

  it("con varias fechas programadas, las lista", async () => {
    responderPrevia = () =>
      respuesta(
        previa({
          superposiciones: {
            articulos: 3,
            cambios: [5, 6, 7, 8, 9, 10].map((d) => ({
              id: d,
              numero: d,
              fecha: `2026-12-${String(d).padStart(2, "0")}`,
              articulos: 1,
            })),
          },
        }),
      );
    renderModal();
    elegirProgramar();
    expect(await screen.findByText("3 artículos ya tienen cambios programados:")).toBeInTheDocument();
    expect(screen.getByText("05/12: 1 artículo")).toBeInTheDocument();
    expect(screen.queryByText("09/12: 1 artículo")).not.toBeInTheDocument();
    expect(screen.getByText("y 2 más")).toBeInTheDocument();
  });

  it("un error no borra lo escrito y se puede reintentar", async () => {
    const onConfirm = vi
      .fn()
      .mockRejectedValueOnce(new ErrorCambioPrecio("Sin cupo", ["Artículo Id=1: sin costo"]))
      .mockResolvedValueOnce(undefined);
    renderModal({}, { onConfirm });
    elegirProgramar();
    ponerFecha(en(5));
    fireEvent.change(screen.getByLabelText("Descripción (opcional)"), { target: { value: "Lácteos" } });
    fireEvent.click(boton("Programar cambio"));
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("Sin cupo");
    expect(alerta).toHaveTextContent("Artículo Id=1: sin costo");
    expect(screen.getByLabelText("Fecha")).toHaveValue(en(5));
    expect(screen.getByLabelText("Descripción (opcional)")).toHaveValue("Lácteos");
    fireEvent.click(boton("Programar cambio"));
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });
});

describe("ConfirmarModal - avisar a los clientes", () => {
  const casilla = () => screen.findByRole("checkbox", { name: "Avisar a mis clientes" });

  it("no aparece si el servidor dice que no puede avisar, ni al aplicar ahora", async () => {
    renderModal();
    elegirProgramar();
    await waitFor(() => expect(pedidos(URL_PREVIA)).toHaveLength(2));
    await screen.findByText("3 artículos cambian de precio");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("apagado por defecto; al marcarlo manda la audiencia sugerida", async () => {
    responderPrevia = () => respuesta(previa({ aviso: AVISO }));
    const { onConfirm } = renderModal();
    await screen.findByText("3 artículos cambian de precio");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    elegirProgramar();
    expect(await casilla()).not.toBeChecked();
    fireEvent.click(await casilla());
    expect(screen.getByText("Le llega a 34 tiendas")).toBeInTheDocument();
    expect(screen.getByText(/quienes te siguen/)).toBeInTheDocument();
    ponerFecha(en(5));
    fireEvent.click(boton("Programar cambio"));
    expect(onConfirm).toHaveBeenCalledWith({
      vigenteDesde: en(5),
      aviso: { audiencia: "CLIENTES", audienciaRefIds: [] },
    });
  });

  it("al cambiar la audiencia recalcula las tiendas", async () => {
    responderPrevia = () => respuesta(previa({ aviso: AVISO }));
    renderModal();
    elegirProgramar();
    fireEvent.click(await casilla());
    fireEvent.click(screen.getByRole("radio", { name: /Todos mis seguidores/ }));
    expect(await screen.findByText("Le llega a 40 tiendas")).toBeInTheDocument();
    expect(pedidos(URL_AUDIENCIA)).toEqual([{ tipo: "CAMBIO_PRECIO", audiencia: "SEGUIDORES", refIds: [] }]);
  });

  it("de una sola lista, propone los clientes de esa lista y exige al menos una", async () => {
    responderPrevia = () =>
      respuesta(
        previa({
          aviso: { ...AVISO!, audienciaSugerida: { audiencia: "LISTA_PRECIO", audienciaRefIds: [5] } },
        }),
      );
    const { onConfirm } = renderModal({ objetivo: "lista_especifica", listaPrecioId: 5 });
    elegirProgramar();
    ponerFecha(en(5));
    fireEvent.click(await casilla());
    const mayorista = await screen.findByRole("checkbox", { name: "Mayorista" });
    expect(mayorista).toBeChecked();
    fireEvent.click(mayorista);
    fireEvent.click(boton("Programar cambio"));
    expect(screen.getByRole("alert")).toHaveTextContent("Elegí al menos una opción");
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Mayorista" }));
    fireEvent.click(boton("Programar cambio"));
    expect(onConfirm).toHaveBeenCalledWith({
      vigenteDesde: en(5),
      aviso: { audiencia: "LISTA_PRECIO", audienciaRefIds: [5] },
    });
  });

  it("sin artículos publicados queda deshabilitado, con el motivo", async () => {
    responderPrevia = () => respuesta(previa({ aviso: { ...AVISO!, articulosPublicados: 0 } }));
    renderModal();
    elegirProgramar();
    expect(await casilla()).toBeDisabled();
    expect(screen.getByText(/ninguno de los artículos que cambian de precio está publicado/)).toBeInTheDocument();
  });
});
