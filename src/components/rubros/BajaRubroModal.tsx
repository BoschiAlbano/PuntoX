"use client";

/**
 * Baja de un rubro con productos activos (SPEC-PROV-011 T15B). Se abre cuando `/api/rubros`
 * responde 409 `RUBRO_CON_PRODUCTOS`. Cada producto activo se mueve a otro rubro activo (con la
 * opción de pasar los públicos a solo clientes) o se da de baja; ninguno queda sin resolver.
 * Nada se escribe hasta confirmar; cancelar no llama a ninguna ruta de escritura.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Button,
  addToast,
} from "@heroui/react";
import { modalMotionProps } from "@/lib/motionConfig";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import { useUserStore } from "@/store/useUserStore";
import type { ArticuloImpacto, ImpactoRubro } from "@/lib/proveedor/bajaRubro";

const URL_BAJA = "/api/portal-proveedor/rubros/baja";
const URL_CATEGORIAS = "/api/portal-proveedor/categorias";

export const CODIGO_RUBRO_CON_PRODUCTOS = "RUBRO_CON_PRODUCTOS";

/** Detalles de un error de la API (`error.details`), o `{}`. */
export function detallesDeError(body: unknown): Record<string, unknown> {
  const b = body as { error?: { details?: Record<string, unknown> }; details?: Record<string, unknown> } | null;
  return b?.error?.details ?? b?.details ?? {};
}

interface RubroDestino {
  rubroId: number;
  nombre: string;
  estado: string;
}

type Modo = "TODOS" | "ELEGIR" | "BAJA";
type AccionResto = "" | "MOVER" | "BAJA";

interface Grupo {
  accion: "MOVER" | "DAR_DE_BAJA";
  rubroDestinoId?: number;
  articuloIds: number[];
  visibilidad?: "SOLO_CLIENTES";
}

export interface BajaRubroModalProps {
  isOpen: boolean;
  onClose: () => void;
  rubro: { Id: number | string; Descripcion?: string } | null;
  /** Se llama tras una baja exitosa (para refrescar la tabla). */
  onSuccess?: () => void;
  /** Rubro ya dado de baja con productos activos heredados: solo se resuelven los productos. */
  modoHeredados?: boolean;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

const NOMBRE_VISIBILIDAD: Record<string, string> = {
  PUBLICA: "Pública",
  SOLO_CLIENTES: "Solo clientes",
  PAUSADA: "Pausada",
};

export function BajaRubroModal({ isOpen, onClose, rubro, onSuccess, modoHeredados = false }: BajaRubroModalProps) {
  const puedePasarASoloClientes = useUserStore(
    (s) =>
      s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
      s.permissions.includes("publicaciones:set") ||
      s.permissions.includes("*"),
  );
  const rubroId = rubro ? Number(rubro.Id) : 0;

  const [impacto, setImpacto] = useState<ImpactoRubro | null>(null);
  const [destinos, setDestinos] = useState<RubroDestino[]>([]);
  const [cargando, setCargando] = useState(false);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const [modo, setModo] = useState<Modo | null>(null);
  const [destinoA, setDestinoA] = useState("");
  const [soloClientesA, setSoloClientesA] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set());
  const [restoAccion, setRestoAccion] = useState<AccionResto>("");
  const [destinoB, setDestinoB] = useState("");
  const [soloClientesB, setSoloClientesB] = useState(false);

  const reiniciarDecision = () => {
    setModo(null);
    setDestinoA("");
    setSoloClientesA(false);
    setSeleccion(new Set());
    setRestoAccion("");
    setDestinoB("");
    setSoloClientesB(false);
  };

  /** Lee el impacto vigente y los rubros destino. Reinicia la decisión (hay que reconfirmar). */
  const cargar = useCallback(async () => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const [rImpacto, rCategorias] = await Promise.all([
        fetch(`${URL_BAJA}?rubroId=${rubroId}`),
        fetch(URL_CATEGORIAS),
      ]);
      if (!rImpacto.ok) {
        throw new Error(extractErrorMessage(await rImpacto.json().catch(() => ({})), "No se pudo leer el impacto"));
      }
      if (!rCategorias.ok) {
        throw new Error(
          extractErrorMessage(await rCategorias.json().catch(() => ({})), "No se pudieron leer los rubros"),
        );
      }
      const dataImpacto = (await rImpacto.json()) as ImpactoRubro;
      const dataCategorias = (await rCategorias.json()) as { rubros?: RubroDestino[] };
      setImpacto(dataImpacto);
      setDestinos((dataCategorias.rubros ?? []).filter((r) => r.rubroId !== rubroId));
      reiniciarDecision();
    } catch (e) {
      setErrorCarga(e instanceof Error ? e.message : "No se pudo cargar el rubro");
    } finally {
      setCargando(false);
    }
  }, [rubroId]);

  useEffect(() => {
    if (!isOpen || !rubro) return;
    setAviso(null);
    setImpacto(null);
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, rubroId]);

  // Heredados: lo pide quien abre el modal o lo indica el impacto (el rubro ya está dado de baja)
  const heredados = modoHeredados || !!impacto?.rubro?.estaEliminado;
  const articulos: ArticuloImpacto[] = useMemo(() => impacto?.articulos ?? [], [impacto]);
  const porId = useMemo(() => new Map(articulos.map((a) => [a.id, a])), [articulos]);
  const nombreDestino = (id: string) => destinos.find((d) => String(d.rubroId) === id)?.nombre ?? "";

  const moviblesIds = useMemo(() => {
    if (modo === "TODOS") return articulos.map((a) => a.id);
    if (modo === "ELEGIR") return articulos.filter((a) => seleccion.has(a.id)).map((a) => a.id);
    return [];
  }, [modo, articulos, seleccion]);
  const restoIds = useMemo(
    () => (modo === "ELEGIR" ? articulos.filter((a) => !seleccion.has(a.id)).map((a) => a.id) : []),
    [modo, articulos, seleccion],
  );

  const tienePublicas = (ids: number[]) => ids.some((id) => porId.get(id)?.visibilidad === "PUBLICA");
  const conReservas = (ids: number[]) => ids.filter((id) => (porId.get(id)?.reservado ?? 0) > 0);

  const motivoReservas = (ids: number[]) => {
    const r = conReservas(ids);
    if (r.length === 0) return null;
    return `${plural(r.length, "producto tiene", "productos tienen")} stock reservado por pedidos sin facturar: no se puede dar de baja (${r
      .map((id) => porId.get(id)?.descripcion)
      .join(", ")}). Movelos a otro rubro.`;
  };

  /** Un destino no sirve para públicos si no tiene categoría válida. */
  const destinoInvalidoPara = (d: RubroDestino, ids: number[], soloClientes: boolean) =>
    !soloClientes && tienePublicas(ids) && d.estado !== "VALIDA";

  const opcionesDestino = (valor: string, onChange: (v: string) => void, ids: number[], soloClientes: boolean, etiqueta: string) => (
    <select
      aria-label={etiqueta}
      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
      value={valor}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Elegí un rubro de destino</option>
      {destinos.map((d) => {
        const deshabilitado = destinoInvalidoPara(d, ids, soloClientes);
        return (
          <option key={d.rubroId} value={String(d.rubroId)} disabled={deshabilitado}>
            {d.nombre}
            {deshabilitado ? " (sin categoría válida)" : ""}
          </option>
        );
      })}
    </select>
  );

  const casillaSoloClientes = (
    valor: boolean,
    onChange: (v: boolean) => void,
    ids: number[],
  ) =>
    puedePasarASoloClientes && tienePublicas(ids) ? (
      <label className="mt-2 flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={valor} onChange={(e) => onChange(e.target.checked)} />
        Pasar los públicos a solo clientes
      </label>
    ) : null;

  const cantidadPublicas = (ids: number[]) =>
    ids.filter((id) => porId.get(id)?.visibilidad === "PUBLICA").length;

  // ── Grupos y validez ─────────────────────────────────────────────────────────
  const { grupos, problemas } = useMemo(() => {
    const out: Grupo[] = [];
    const faltan: string[] = [];
    if (!modo || articulos.length === 0) return { grupos: out, problemas: ["Elegí una acción"] };

    const grupoMover = (ids: number[], destino: string, solo: boolean, nombre: string) => {
      if (!destino) {
        faltan.push(`Elegí el rubro de destino (${nombre})`);
        return;
      }
      const d = destinos.find((x) => String(x.rubroId) === destino);
      if (!d || destinoInvalidoPara(d, ids, solo)) {
        faltan.push(`El rubro de destino (${nombre}) no tiene categoría válida para productos públicos`);
        return;
      }
      out.push({
        accion: "MOVER",
        rubroDestinoId: Number(destino),
        articuloIds: ids,
        ...(solo && tienePublicas(ids) ? { visibilidad: "SOLO_CLIENTES" as const } : {}),
      });
    };

    if (modo === "TODOS") {
      grupoMover(moviblesIds, destinoA, soloClientesA, "todos los productos");
    } else if (modo === "BAJA") {
      if (motivoReservas(articulos.map((a) => a.id))) faltan.push("Hay productos con reservas");
      else out.push({ accion: "DAR_DE_BAJA", articuloIds: articulos.map((a) => a.id) });
    } else {
      if (moviblesIds.length === 0) faltan.push("Elegí al menos un producto para mover");
      else grupoMover(moviblesIds, destinoA, soloClientesA, "los elegidos");
      if (restoIds.length > 0) {
        if (restoAccion === "") faltan.push("Resolvé los productos restantes: moverlos o darlos de baja");
        else if (restoAccion === "BAJA") {
          if (motivoReservas(restoIds)) faltan.push("Hay productos restantes con reservas");
          else out.push({ accion: "DAR_DE_BAJA", articuloIds: restoIds });
        } else grupoMover(restoIds, destinoB, soloClientesB, "el resto");
      }
    }
    return { grupos: out, problemas: faltan };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modo, articulos, destinos, moviblesIds, restoIds, destinoA, destinoB, soloClientesA, soloClientesB, restoAccion]);

  const valido = problemas.length === 0 && grupos.length > 0;

  const lineasResumen = grupos.map((g) => {
    if (g.accion === "DAR_DE_BAJA") {
      return `${plural(g.articuloIds.length, "producto se da", "productos se dan")} de baja`;
    }
    const n = g.articuloIds.length;
    const pasan = g.visibilidad === "SOLO_CLIENTES" ? cantidadPublicas(g.articuloIds) : 0;
    return (
      `${plural(n, "producto se mueve", "productos se mueven")} a "${nombreDestino(String(g.rubroDestinoId))}"` +
      (pasan > 0 ? ` (${plural(pasan, "pasa", "pasan")} a solo clientes)` : "")
    );
  });

  // ── Confirmar ────────────────────────────────────────────────────────────────
  const confirmar = async () => {
    if (!valido || !impacto) return;
    setEnviando(true);
    try {
      const res = await fetch(URL_BAJA, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rubroId,
          grupos,
          idsConfirmados: articulos.map((a) => a.id),
        }),
      });
      if (res.ok) {
        addToast(
          heredados
            ? {
                title: "Productos resueltos",
                description: `Los productos de ${rubro?.Descripcion ?? "el rubro"} quedaron resueltos`,
                color: "success",
              }
            : {
                title: "Rubro dado de baja",
                description: `${rubro?.Descripcion ?? "El rubro"} se dio de baja con todos sus productos resueltos`,
                color: "success",
              },
        );
        onSuccess?.();
        onClose();
        return;
      }
      const body = await res.json().catch(() => ({}));
      const det = detallesDeError(body);
      if (res.status === 409 && det.codigo === "CAMBIO_EL_RUBRO") {
        await cargar();
        setAviso("Los productos del rubro cambiaron mientras decidías. Revisá la lista y confirmá de nuevo.");
        return;
      }
      if (res.status === 409 && det.codigo === "PRODUCTOS_CON_TRANSFERENCIAS") {
        // El mensaje ya dice qué transferencias recibir o anular
        setAviso(extractErrorMessage(body, "Hay productos en transferencias en camino."));
        return;
      }
      if (res.status === 409 && det.codigo === "PRODUCTOS_CON_RESERVAS") {
        const productos = (det.productos as { descripcion: string; reservado: number }[] | undefined) ?? [];
        await cargar();
        setAviso(
          `${extractErrorMessage(body, "Hay productos con stock reservado.")}` +
            (productos.length ? ` Con reservas: ${productos.map((p) => p.descripcion).join(", ")}.` : ""),
        );
        return;
      }
      addToast({ title: "Error", description: extractErrorMessage(body, "No se pudo dar de baja el rubro"), color: "danger" });
    } catch (e) {
      addToast({
        title: "Error",
        description: e instanceof Error ? e.message : "No se pudo dar de baja el rubro",
        color: "danger",
      });
    } finally {
      setEnviando(false);
    }
  };

  const alternarSeleccion = (id: number) =>
    setSeleccion((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const motivoBajaTodos = motivoReservas(articulos.map((a) => a.id));
  const motivoBajaResto = motivoReservas(restoIds);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="2xl"
      placement="center"
      backdrop="opaque"
      scrollBehavior="inside"
      motionProps={modalMotionProps}
      classNames={{
        wrapper: "items-end sm:items-center",
        base: "rounded-t-2xl rounded-b-none sm:rounded-2xl w-full sm:w-auto m-0 sm:m-auto max-h-[90vh]",
      }}
    >
      <ModalContent>
        <ModalHeader className="border-b border-gray-200">
          {heredados ? "Resolver productos del rubro" : "Dar de baja el rubro"} {rubro?.Descripcion ?? ""}
        </ModalHeader>
        <ModalBody className="py-4 space-y-4">
          {cargando && !impacto ? <p className="text-sm text-gray-600">Cargando productos...</p> : null}
          {errorCarga ? (
            <p role="alert" className="text-sm text-danger">
              {errorCarga}
            </p>
          ) : null}
          {aviso ? (
            <p role="alert" className="rounded-lg bg-warning-50 p-3 text-sm text-warning-700">
              {aviso}
            </p>
          ) : null}

          {impacto ? (
            <>
              <p className="text-sm text-gray-600">
                El rubro tiene <strong>{plural(articulos.length, "producto activo", "productos activos")}</strong>.
                {heredados
                  ? "El rubro ya está dado de baja: cada producto se mueve a otro rubro o se da de baja."
                  : "Cada uno se mueve a otro rubro o se da de baja antes de dar de baja el rubro."}
              </p>

              <ul className="max-h-48 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 text-sm">
                {articulos.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    {modo === "ELEGIR" ? (
                      <input
                        type="checkbox"
                        aria-label={`Mover ${a.descripcion}`}
                        checked={seleccion.has(a.id)}
                        onChange={() => alternarSeleccion(a.id)}
                      />
                    ) : null}
                    <span className="font-medium text-gray-700">{a.descripcion}</span>
                    <span className="text-gray-500">
                      {a.visibilidad ? NOMBRE_VISIBILIDAD[a.visibilidad] : "Sin publicar"}
                    </span>
                    {a.reservado > 0 ? (
                      <span className="text-warning-700">Reservado: {a.reservado}</span>
                    ) : null}
                    {a.integraCombo ? <span className="text-gray-500">Integra un combo</span> : null}
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={modo === "TODOS" ? "solid" : "bordered"} onPress={() => setModo("TODOS")}>
                  Mover todos…
                </Button>
                <Button size="sm" variant={modo === "ELEGIR" ? "solid" : "bordered"} onPress={() => setModo("ELEGIR")}>
                  Elegir cuáles mover…
                </Button>
                <Button
                  size="sm"
                  variant={modo === "BAJA" ? "solid" : "bordered"}
                  isDisabled={!!motivoBajaTodos}
                  onPress={() => setModo("BAJA")}
                >
                  Dar de baja todos
                </Button>
              </div>
              {motivoBajaTodos ? <p className="text-xs text-warning-700">{motivoBajaTodos}</p> : null}

              {modo === "TODOS" || modo === "ELEGIR" ? (
                <div className="space-y-1">
                  <p className="text-sm font-medium text-gray-700">
                    {modo === "ELEGIR"
                      ? `Destino de los ${moviblesIds.length} elegidos`
                      : "Destino de todos los productos"}
                  </p>
                  {opcionesDestino(destinoA, setDestinoA, moviblesIds, soloClientesA, "Rubro de destino")}
                  {casillaSoloClientes(soloClientesA, setSoloClientesA, moviblesIds)}
                </div>
              ) : null}

              {modo === "ELEGIR" && restoIds.length > 0 ? (
                <div className="space-y-2 rounded-lg border border-gray-200 p-3">
                  <p className="text-sm font-medium text-gray-700">
                    Resolvé los {restoIds.length} productos restantes
                  </p>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="resto"
                      checked={restoAccion === "MOVER"}
                      onChange={() => setRestoAccion("MOVER")}
                    />
                    Moverlos a otro rubro
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="resto"
                      checked={restoAccion === "BAJA"}
                      disabled={!!motivoBajaResto}
                      onChange={() => setRestoAccion("BAJA")}
                    />
                    Darlos de baja
                  </label>
                  {motivoBajaResto ? <p className="text-xs text-warning-700">{motivoBajaResto}</p> : null}
                  {restoAccion === "MOVER" ? (
                    <div>
                      {opcionesDestino(destinoB, setDestinoB, restoIds, soloClientesB, "Rubro de destino del resto")}
                      {casillaSoloClientes(soloClientesB, setSoloClientesB, restoIds)}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {modo ? (
                <div className="rounded-lg bg-gray-50 p-3 text-sm" data-testid="resumen-baja">
                  <p className="font-medium text-gray-700">Resumen</p>
                  {valido ? (
                    <ul className="list-disc pl-5 text-gray-600">
                      {lineasResumen.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                      {heredados ? null : <li>{`El rubro "${rubro?.Descripcion ?? ""}" se da de baja`}</li>}
                    </ul>
                  ) : (
                    <p className="text-gray-500">{problemas[0]}</p>
                  )}
                </div>
              ) : null}
            </>
          ) : null}
        </ModalBody>
        <ModalFooter className="border-t border-gray-200">
          <Button variant="light" onPress={onClose} isDisabled={enviando}>
            Cancelar
          </Button>
          <Button
            className="modal-primary-action"
            onPress={confirmar}
            isLoading={enviando}
            isDisabled={!valido}
          >
            {heredados ? "Confirmar" : "Confirmar baja del rubro"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export default BajaRubroModal;
