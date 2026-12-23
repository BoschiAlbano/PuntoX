# SPEC-VENT-002 — Plan de implementación, Etapa A

> **Estado (22/12/2026):** ✅ **aprobado por Albano** y 🟢 ejecutado. Cubre solo la **Etapa A** (campo Cantidad / Peso) de la [spec](spec.md) v1.2.0. El plan de la Etapa B se escribe después de la prueba previa con la balanza (spec §7.6).
>
> Parte del código de `d01e5ff`.

**Objetivo:** buscar, Enter, cantidad o peso, Enter, y el artículo entra a la grilla. Las etiquetas de balanza siguen entrando directo.

**Sin** migración, rutas nuevas, permisos nuevos ni dependencias nuevas. Todo el cambio está en la pantalla de venta.

## Componentes

| Pieza | Qué hace |
|---|---|
| `src/lib/ventas/cantidadPos.ts` (nuevo) | Funciones puras: interpretar lo escrito (cantidad, código de barras o error) y redondear a 3 decimales y a centavos |
| `src/components/ventas/useArticuloEnEspera.ts` (nuevo) | Estado del flujo: sin artículo, buscando o en espera; texto de la cantidad y códigos escaneados en cola |
| `src/components/ventas/CantidadInput.tsx` (nuevo) | El campo, el resumen del artículo en espera y sus teclas |
| `src/components/ventas/ProductSearch.tsx` | Informa cuándo empieza y termina una búsqueda y de dónde salió el artículo: búsqueda, etiqueta o cámara |
| `src/components/ventas/VentasScreen.tsx` | Une las piezas: decide si el artículo espera o entra directo, y maneja el foco |
| `src/components/ventas/VentaFooter.tsx` | No cobra con un artículo en espera |
| `src/store/ventaStore.ts` | Redondeo (R7) y cálculo de precio exportado para el total previo |

```mermaid
stateDiagram-v2
    [*] --> Vacio
    Vacio --> Buscando: Enter en el buscador
    Buscando --> EnEspera: encontró un artículo
    Buscando --> Vacio: etiqueta (entra directo), varios o ninguno
    Vacio --> EnEspera: clic o Enter en un resultado
    EnEspera --> Vacio: Enter válido, Esc o F2
    EnEspera --> EnEspera: error de cantidad, stock o límite
    EnEspera --> Buscando: escanear otro (UNIDAD)
```

## Decisiones técnicas

- **PD1. El estado no va al store.** Vive en la pantalla: el store se guarda en el navegador y el artículo en espera no tiene que sobrevivir a una recarga (R8).
- **PD2. El origen decide.** `onProductSelect` recibe `origen`. `etiqueta` va directo a `addItem` con la cantidad leída; `camara` va directo si es `UNIDAD`; el resto queda en espera. La lectura de la etiqueta no se modifica (R10).
- **PD3. El foco se mueve al presionar Enter, no al llegar la respuesta** (R6). Mientras busca, el campo acepta texto. Un Enter anticipado queda anotado y se aplica cuando llega el artículo.
- **PD4. Cola de códigos.** Hoy, lo que se escanea durante una búsqueda se pierde. Los códigos quedan en cola y se procesan en orden con R4. La cola se vacía si aparece un `PESO`, si hay varios resultados o ninguno, o si falla el control de stock; el aviso dice qué códigos no se cargaron.
- **PD5. Campo de texto, no numérico:** `type="text"` con `inputMode="decimal"`, para aceptar coma y punto. Sin artículo usa `readOnly` y no `disabled`, porque un campo deshabilitado no recibe el foco en el mismo momento en que se habilita. Id: `product-quantity-input`.
- **PD6. `handleAddItem` devuelve si pudo agregar.** Con `false`, el artículo sigue en espera (R5).
- **PD7. El control de "artículo en espera" va al principio de `handleFinalizeSale`**, así cubre `F10` y el botón "Confirmar venta". Dentro del campo, `F10` lo captura el propio campo, porque los atajos generales ignoran los campos de texto.
- **PD8. Un solo cálculo de precio.** El total previo usa el mismo `calcularPrecio` del store. Si "Unificar renglones" va a sumar al renglón existente, la promoción que muestra la grilla puede cambiar al agregar; el total previo es el del artículo en espera.

## Orden

1. **Red de seguridad:** tests de cómo funcionan hoy las etiquetas y el buscador, antes de tocar nada.
2. **Base:** funciones puras y redondeo del carrito.
3. **Pantalla:** buscador, campo y unión.
4. **E2E, documentación y cierre.**

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Romper la lectura de etiquetas, que los comercios ya usan | T01 fija el comportamiento actual con el lector real, sin simularlo; esos tests no se cambian después |
| Perder un artículo al escanear rápido | Cola de PD4 y tests con respuestas demoradas |
| El redondeo cambia totales ya probados | Solo redondea lo que excedía los centavos; corre toda la suite de ventas |
| Los E2E de otras fases agregan artículos con un Enter | T07 adapta los de caja, ventas, viaje completo y portal en la misma tarea |

## Puntos de control

- **Después de T01:** los tests nuevos pasan sobre el código **sin cambios**.
- **Después de T06:** `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y una prueba a mano en el navegador.
- **Cierre:** fases E2E afectadas y después la suite completa.
