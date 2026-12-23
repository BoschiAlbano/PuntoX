"use client";

/**
 * Sección "Pedidos" del perfil comercial del proveedor (SPEC-PROV-005, D5, D6, D7, D17, §5.4):
 * monto mínimo, condiciones de pago aceptadas, días de tolerancia de la deuda vencida,
 * días de vigencia de la reserva (PROV-006, D11),
 * "Revisar todos los pedidos" y "Los clientes pueden retirar en el local". Es controlada:
 * el formulario del perfil guarda el borrador y arma el PATCH con `cambiosDePedidos`.
 */
import { Input, Switch } from "@heroui/react";
import { ClipboardList } from "lucide-react";
import { SectionPanel } from "@/components/configuracion/SectionPanel";
import type { CambiosPerfilProveedor, PerfilProveedorDto } from "@/components/portal-proveedor/usePerfilProveedor";

/** Lo que se tocó de la sección; lo que no está, se muestra como está guardado. */
export interface BorradorPedidos {
  montoMinimo?: string;
  aceptaContraEntrega?: boolean;
  aceptaAnticipado?: boolean;
  dias?: string;
  revisarTodos?: boolean;
  permiteRetiro?: boolean;
  diasVigencia?: string;
}

/** Mismos topes que el schema del servidor. */
export const MONTO_MINIMO_MAX = 999_999_999_999;
export const DIAS_TOLERANCIA_MAX = 365;
export const DIAS_VIGENCIA_MAX = 30;

const labelCls = "text-slate-500 font-bold uppercase text-[10px] tracking-widest ml-0.5";

/** Número de un texto con coma o punto decimal; `null` si no es un número. */
function leerNumero(texto: string): number | null {
  const limpio = texto.trim().replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/** Errores de los campos numéricos del borrador (vacío = sin errores). */
export function erroresDePedidos(borrador: BorradorPedidos): {
  monto?: string;
  dias?: string;
  vigencia?: string;
} {
  const errores: { monto?: string; dias?: string; vigencia?: string } = {};
  if (borrador.montoMinimo !== undefined) {
    const n = leerNumero(borrador.montoMinimo);
    if (n === null) errores.monto = "Ingresá un monto";
    else if (n < 0) errores.monto = "El monto mínimo no puede ser negativo";
    else if (n > MONTO_MINIMO_MAX) errores.monto = "El monto mínimo es demasiado alto";
  }
  if (borrador.dias !== undefined) {
    const n = leerNumero(borrador.dias);
    if (n === null || !Number.isInteger(n)) errores.dias = "Ingresá un número entero de días";
    else if (n < 0) errores.dias = "Los días no pueden ser negativos";
    else if (n > DIAS_TOLERANCIA_MAX) errores.dias = `Los días no pueden superar ${DIAS_TOLERANCIA_MAX}`;
  }
  if (borrador.diasVigencia !== undefined) {
    const n = leerNumero(borrador.diasVigencia);
    if (n === null || !Number.isInteger(n)) errores.vigencia = "Ingresá un número entero de días";
    else if (n < 0) errores.vigencia = "Los días no pueden ser negativos";
    else if (n > DIAS_VIGENCIA_MAX) errores.vigencia = `Los días no pueden superar ${DIAS_VIGENCIA_MAX}`;
  }
  return errores;
}

/** Solo lo que cambió respecto de lo guardado, listo para el PATCH del perfil. */
export function cambiosDePedidos(perfil: PerfilProveedorDto, borrador: BorradorPedidos): CambiosPerfilProveedor {
  const cambios: CambiosPerfilProveedor = {};
  const errores = erroresDePedidos(borrador);

  if (borrador.montoMinimo !== undefined && !errores.monto) {
    const n = Math.round((leerNumero(borrador.montoMinimo) ?? 0) * 100) / 100;
    if (n !== perfil.montoMinimoPedido) cambios.montoMinimoPedido = n;
  }
  if (borrador.dias !== undefined && !errores.dias) {
    const n = leerNumero(borrador.dias) ?? 0;
    if (n !== perfil.diasToleranciaDeudaVencida) cambios.diasToleranciaDeudaVencida = n;
  }
  if (borrador.diasVigencia !== undefined && !errores.vigencia) {
    const n = leerNumero(borrador.diasVigencia) ?? 0;
    if (n !== perfil.diasVigenciaReserva) cambios.diasVigenciaReserva = n;
  }
  if (borrador.aceptaContraEntrega !== undefined && borrador.aceptaContraEntrega !== perfil.aceptaContraEntrega) {
    cambios.aceptaContraEntrega = borrador.aceptaContraEntrega;
  }
  if (borrador.aceptaAnticipado !== undefined && borrador.aceptaAnticipado !== perfil.aceptaAnticipado) {
    cambios.aceptaAnticipado = borrador.aceptaAnticipado;
  }
  if (borrador.revisarTodos !== undefined && borrador.revisarTodos !== perfil.revisarTodosLosPedidos) {
    cambios.revisarTodosLosPedidos = borrador.revisarTodos;
  }
  if (borrador.permiteRetiro !== undefined && borrador.permiteRetiro !== perfil.permiteRetiro) {
    cambios.permiteRetiro = borrador.permiteRetiro;
  }
  return cambios;
}

interface Props {
  perfil: PerfilProveedorDto;
  borrador: BorradorPedidos;
  onChange: (cambio: Partial<BorradorPedidos>) => void;
}

export function SeccionPedidosPerfil({ perfil, borrador, onChange }: Props) {
  const errores = erroresDePedidos(borrador);
  const monto = borrador.montoMinimo ?? String(perfil.montoMinimoPedido);
  const dias = borrador.dias ?? String(perfil.diasToleranciaDeudaVencida);
  const vigencia = borrador.diasVigencia ?? String(perfil.diasVigenciaReserva);

  return (
    <SectionPanel
      id="pedidos"
      title="Pedidos"
      description="Cómo recibís los pedidos de tus tiendas: mínimo, condiciones de pago y cuándo los revisás."
      summary=""
      icon={<ClipboardList size={18} strokeWidth={2.5} />}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          type="number"
          min={0}
          step="0.01"
          label="Monto mínimo del pedido"
          labelPlacement="outside"
          variant="bordered"
          description="Con IVA y sin percepciones. 0 = sin mínimo."
          startContent={<span className="text-sm text-slate-400">$</span>}
          value={monto}
          onValueChange={(v) => onChange({ montoMinimo: v })}
          isInvalid={!!errores.monto}
          errorMessage={errores.monto}
          classNames={{ label: labelCls }}
        />
        <Input
          type="number"
          min={0}
          max={DIAS_TOLERANCIA_MAX}
          step={1}
          label="Días de tolerancia de deuda vencida"
          labelPlacement="outside"
          variant="bordered"
          description="Con más atraso que estos días, el pedido de una tienda va a revisión."
          value={dias}
          onValueChange={(v) => onChange({ dias: v })}
          isInvalid={!!errores.dias}
          errorMessage={errores.dias}
          classNames={{ label: labelCls }}
        />
        <Input
          type="number"
          min={0}
          max={DIAS_VIGENCIA_MAX}
          step={1}
          label="Días de vigencia de la reserva"
          labelPlacement="outside"
          variant="bordered"
          description="0 = la reserva no vence."
          value={vigencia}
          onValueChange={(v) => onChange({ diasVigencia: v })}
          isInvalid={!!errores.vigencia}
          errorMessage={errores.vigencia}
          classNames={{ label: labelCls }}
        />
      </div>

      <div className="flex flex-col gap-3">
        <p className={labelCls}>Condiciones de pago que aceptás</p>
        <Switch
          size="sm"
          isSelected={borrador.aceptaContraEntrega ?? perfil.aceptaContraEntrega}
          onValueChange={(v) => onChange({ aceptaContraEntrega: v })}
        >
          Contra entrega
        </Switch>
        <Switch
          size="sm"
          isSelected={borrador.aceptaAnticipado ?? perfil.aceptaAnticipado}
          onValueChange={(v) => onChange({ aceptaAnticipado: v })}
        >
          Pago anticipado
        </Switch>
        <p className="text-xs text-slate-400">
          La cuenta corriente depende de cada cliente: se activa en su ficha.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <Switch
          size="sm"
          isSelected={borrador.revisarTodos ?? perfil.revisarTodosLosPedidos}
          onValueChange={(v) => onChange({ revisarTodos: v })}
        >
          Revisar todos los pedidos
        </Switch>
        <p className="-mt-2 ml-12 text-xs text-slate-400">
          Todos los pedidos de las tiendas esperan tu aceptación, aunque no tengan ningún problema.
        </p>
        <Switch
          size="sm"
          isSelected={borrador.permiteRetiro ?? perfil.permiteRetiro}
          onValueChange={(v) => onChange({ permiteRetiro: v })}
        >
          Los clientes pueden retirar en el local
        </Switch>
        <p className="-mt-2 ml-12 text-xs text-slate-400">
          La tienda elige entre que se lo lleven o retirarlo en el depósito de pedidos.
        </p>
      </div>
    </SectionPanel>
  );
}
