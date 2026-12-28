import { expect, it } from "vitest";
import { vaAlMismoOrigen } from "./mismoOrigen";

const PAGINA = "https://app.puntox.test/portal-proveedor/preventa/ruta";

it.each([
  ["/api/ventas", true],
  ["api/ventas?x=1", true],
  ["https://app.puntox.test/api/ventas", true],
  ["https://tiles.openfreemap.org/styles/liberty", false],
  ["//tiles.openfreemap.org/x", false],
  ["https://app.puntox.test.otro.com/api", false],
  ["http://app.puntox.test/api", false],
  ["blob:https://app.puntox.test/1", true],
  ["http://", false],
])("%s → %s", (url, esperado) => expect(vaAlMismoOrigen(url, PAGINA)).toBe(esperado));
