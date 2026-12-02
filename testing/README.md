# Testing — PuntoX

**Actualizado:** 2 de diciembre de 2026

Documentación de los tests unitarios y de integración (Vitest). El panorama completo, con los E2E de Playwright, está en [docs/TESTING.md](../docs/TESTING.md).

**Estado:** 949/949 tests de Vitest en verde (188 archivos) y E2E fases 0–13 con 152 en verde, 1 salteado y 0 fallos.

| Documento | Para qué |
|---|---|
| [GUIA.md](GUIA.md) | **Empezar acá**: cómo correr los tests, dónde está cada uno, infraestructura y convenciones |
| [PLAN-TESTING.md](PLAN-TESTING.md) | Principios, tipos de test y criterios de aceptación |
| [PLAN-E2E-USUARIO-COMPLETO.md](PLAN-E2E-USUARIO-COMPLETO.md) | Plan de las 14 fases E2E (cumplido; el estado vivo está en [e2e/journey/README.md](../e2e/journey/README.md)) |
| [INFORME-FALLOS.md](INFORME-FALLOS.md) | Tests que fallan o no corren (hoy, ninguno) |
| [INFORME-VALIDACIONES.md](INFORME-VALIDACIONES.md) | Hallazgos de los tests de validación de fronteras |
| [SOLUCION-FALLOS.md](SOLUCION-FALLOS.md) | Historial de correcciones de validaciones |

```bash
pnpm test            # Vitest una vez
pnpm test:watch      # Vitest en modo watch
pnpm test:coverage   # Vitest con cobertura
pnpm test:e2e        # Playwright
```
