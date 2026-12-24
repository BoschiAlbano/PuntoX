import { vi } from "vitest";
import type { MediosPagoComercio } from "@/hooks/useMediosPago";

/** Lo que devuelve `useMediosPago` en los tests de pantallas. */
export const mediosDePrueba = (cambios: Partial<MediosPagoComercio> = {}) => ({
  habilitados: [1, 2, 5, 3, 4],
  porDefecto: { venta: 1, compra: 1 },
  tarjetas: [{ id: 9, nombre: "Visa" }],
  plataformas: [{ id: 4, nombre: "Payway" }],
  ...cambios,
  refrescar: vi.fn(),
});
