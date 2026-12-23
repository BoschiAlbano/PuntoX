# SPEC-VENT-002 — Plan de implementación, Etapa B

> **Estado (23/12/2026):** ✅ **aprobado por Albano** y ejecutado; falta la prueba con una balanza real. Cubre la **Etapa B** (balanza por Web Serial) de la [spec](spec.md) v1.3.0. La Etapa A está cerrada ([plan](plan.md)).
>
> Parte del código de `c25f006`.

**Objetivo:** que el campo Peso del POS siga a la balanza en vivo y Enter cargue el peso estable. Se construye y se prueba con una balanza simulada; la prueba con una balanza real (B7) queda pendiente.

**Sin** migración, rutas nuevas, permisos nuevos ni dependencias nuevas. Todo ocurre en el navegador.

## Componentes

| Pieza | Qué hace |
|---|---|
| `src/lib/balanza/perfiles.ts` (nuevo) | Los perfiles de la spec §7.3: velocidad, pedido, unidad, decimales y lector |
| `src/lib/balanza/lectores.ts` (nuevo) | Funciones puras: de bytes a gramos, con estabilidad y verificación |
| `src/lib/balanza/conexion.ts` (nuevo) | Abre el puerto, pide el peso, se reconecta y cierra. Recibe el puerto desde afuera |
| `src/lib/balanza/preferencias.ts` (nuevo) | Lo que se guarda en el navegador y si la prueba de peso sigue vigente |
| `src/lib/balanza/simulador.ts` (nuevo) | Un puerto falso que contesta como cada perfil |
| `src/types/web-serial.d.ts` (nuevo) | Los tipos de Web Serial que se usan; TypeScript no los trae |
| `src/hooks/useBalanza.ts` (nuevo) | Une la conexión con las pantallas |
| `src/components/configuracion/ventas/BalanzaComputadora.tsx` y `PruebaDePeso.tsx` (nuevos) | "Balanza de esta computadora": conectar, detectar, ver mensajes y probar |
| `src/components/ventas/useArticuloEnEspera.ts` | Toma el peso de la balanza al confirmar (D9, D10, D16, R19, R20) |
| `src/components/ventas/CantidadInput.tsx` | Peso en vivo, estado y botones "Usar la balanza" y "Conectar balanza" |
| `src/components/ventas/VentasScreen.tsx` y `VentaGrid.tsx` | Conexión mientras la venta está abierta, y la marca del renglón (R15) |

```mermaid
stateDiagram-v2
    [*] --> SinConexion
    SinConexion --> Conectando: abrir la venta, o "Conectar balanza"
    Conectando --> Leyendo: llega un peso válido
    Conectando --> SinConexion: puerto ocupado, sin permiso o sin respuesta
    Leyendo --> SinConexion: se desconecta el cable o deja de responder
    Leyendo --> [*]: salir de la venta
```

## Decisiones técnicas

- **PD9. El lector no conoce el puerto.** Recibe bytes en pedazos de cualquier tamaño, porque Web Serial no respeta el límite de los mensajes, y devuelve gramos enteros. Corregir la Cuora es cambiar un perfil y sus tests.
- **PD10. El protocolo A se corta por las marcas `02` y `03`, no por el largo.** El manual dice 6 caracteres, pero su captura muestra 7 (`000,075`). El C no trae marca de final: se corta cuando deja de llegar algo.
- **PD11. Un pedido por vez, cada 300 ms.** No se envía el siguiente hasta tener respuesta o 500 ms sin ella. Lo que llegó tarde se descarta antes de volver a pedir. Tres pedidos seguidos sin respuesta válida son "Balanza sin conexión", y sigue intentando.
- **PD12. Solo pedidos de peso.** Salen de los perfiles; en la Cuora solo cambia la dirección. En "Otra, por texto" el pedido admite hasta 2 bytes, para que no se pueda armar una orden de la Cuora, que lleva 3 o más.
- **PD13. El peso en vivo no se escribe en el campo.** Se muestra como texto de fondo y el campo sigue vacío. Así, al escribir empieza un número nuevo en lugar de sumarse al de la balanza. Lectores de pantalla: el estado se anuncia aparte.
- **PD14. Solo el campo se redibuja** con cada lectura, no toda la pantalla de venta. Enter usa la última lectura en ese momento.
- **PD15. Preferencia en `localStorage`**, con la clave `puntox_balanza_v1`. Guarda el perfil, sus datos y la identificación USB del puerto, y no se borra al cerrar sesión. La prueba guarda con qué datos se hizo: si cambia alguno, deja de valer (B5).
- **PD16. Elección del puerto.** Al abrir la venta se usa el puerto ya permitido que coincide con el guardado. Si no hay, o hay más de uno, aparece "Conectar balanza". Si se elige un puerto distinto del probado, hay que repetir la prueba.
- **PD17. El navegador no dice por qué falló al abrir el puerto.** El aviso cubre los casos probables: otra pestaña, Qendra u otro programa usándolo.
- **PD18. La pantalla va debajo de "Báscula / Balanza"**, solo en Configuración › Ventas y no en el alta inicial del comercio. No depende de "Activar báscula", que es para las etiquetas.
- **PD19. La balanza simulada existe solo en desarrollo** (`next dev`). En Vercel no aparece ni se puede activar: podría cargar pesos inventados en una venta. Responde byte por byte, así se prueba el recorrido completo. La usan los tests, el E2E y una prueba a mano.

## Orden

1. **Base sin pantalla:** lectores, perfiles y preferencias.
2. **Conexión** y balanza simulada.
3. **Configuración** y prueba de peso.
4. **POS.**
5. **E2E, documentación y cierre** como "pendiente de prueba con una balanza real".

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| La simulada responde como creemos y no como la balanza real | Los tests usan los mensajes publicados: dos del manual de Systel y uno de una Cuora real. El resto lo cubre B7 |
| Romper la carga manual o las etiquetas | Los tests de la Etapa A y las pruebas 8.30 a 8.32 no se modifican |
| El puerto queda abierto al salir de la venta y la configuración no puede usarlo | Una sola conexión por página; abrir espera a que termine de cerrar, con test |
| Cargar un peso viejo o de otro producto | D10, D16 y R19, con tests de tiempo |

**Cruce con las specs 13, 14 y 18:** ninguna nombra la pantalla de venta ni la configuración de ventas. Solo se comparten documentos (ROADMAP, CHANGELOG e índices).

## Puntos de control

- **Después de TB3:** los tres mensajes publicados se leen bien y la conexión soporta cortes y demoras.
- **Después de TB5:** Albano puede probarla en su computadora con la balanza simulada.
- **Cierre:** `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`, fase 8 y suite E2E completa.
