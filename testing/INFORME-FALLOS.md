# Informe de tests que fallan o no corren

**Actualizado:** 2 de diciembre de 2026

Registro de los tests que **fallan** o **no se ejecutan**. Solo lista lo pendiente; lo ya corregido queda en [SOLUCION-FALLOS.md](SOLUCION-FALLOS.md) y en el [CHANGELOG](../docs/CHANGELOG.md).

---

## 1. Estado actual

| Suite | Resultado | Pendientes |
|---|---|---|
| Vitest (`pnpm test`) | 940/940, 187 archivos | **0** |
| E2E fases 0–13 (`e2e/journey/`) | 152 pasaron, 1 salteado, 0 fallaron | **0** |

## 2. Fallos pendientes

*(Ninguno. Si aparece uno, anotarlo acá antes de corregirlo: test, error, causa probable y dónde corregir.)*

## 3. Tests que no se ejecutan (a propósito)

| Test | Motivo |
|---|---|
| E2E 5.10 — paginación de clientes (`e2e/journey/04-clientes.spec.ts`) | Se saltea solo si el comercio de prueba tiene una sola página de clientes |
| E2E sueltos fuera de `e2e/journey/` (`e2e/caja`, `ventas`, `clientes`, …) | Smoke tests anteriores a las fases; no forman parte de la verificación. Decidir si se borran o se migran (ver [ROADMAP](../docs/ROADMAP.md)) |

## 4. Cómo verificar

```bash
pnpm test
npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1
```
