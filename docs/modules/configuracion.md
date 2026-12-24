# Módulo: Configuración del comercio

**Actualizado:** 2 de diciembre de 2026

Datos del negocio y preferencias de cada comercio. Todo vive en la tabla `Configuracion` (una por comercio) y en el `Tenant` (nombre y dominio). Se edita en `/configuracion`, dividida en cinco pantallas.

---

## 1. Pantallas

| Ruta | Componente | Qué se configura | API |
|---|---|---|---|
| `/configuracion` | `components/configuracion/PerfilTab.tsx` | **Perfil del negocio**: nombre del comercio, nombre de fantasía, dominio web, razón social, logo; contacto (email, teléfono, celular, dirección); ubicación (provincia → departamento → localidad); texto al pie del ticket | `PUT /api/configuracion` (+ `tenant`), `PUT /api/configuracion/branding` (logo) |
| `/configuracion/ventas` | `VentasTab.tsx` + `ventas/*` | **Stock y compras** (qué comprobantes descuentan stock; actualizar costo y precio desde la compra) · **Caja y pagos** (medios de pago habilitados, tarjetas y plataformas, forma de pago por defecto en ventas y compras, ingreso manual de caja inicial, puesto de caja separado) · **Productos** (unificar renglones) · **Báscula** (activar, etiqueta por peso, prefijo de 2 dígitos) · **Balanza de esta computadora** (ver abajo) | `PUT /api/configuracion/preferencias`, `PUT /api/configuracion` |
| `/configuracion/fiscal` | `FiscalTab.tsx`, `ArcaSettings.tsx`, `PuntosVentaSettings.tsx` | **Región** (moneda, zona horaria, idioma) · **Situación fiscal** (condición de IVA, CUIT, ingresos brutos, inicio de actividades) · **ARCA** (interruptor, entorno, certificado y clave, probar conexión) · **Punto de venta por sucursal** | `/api/configuracion/fiscal` y subrutas |
| `/configuracion/seguridad` | `SeguridadTab.tsx` | Forzar 2FA, expirar sesiones por inactividad (días), bloqueo tras N intentos fallidos, alertar dispositivo nuevo; sesiones activas, dispositivos de confianza y estado de seguridad | `/api/configuracion/seguridad` y subrutas |
| `/configuracion/notificaciones` | `NotificacionesTab.tsx` | Resumen diario por email, email al cerrar caja, alerta de stock bajo | `PUT /api/configuracion/notificaciones` |

Hook: `useConfiguracion` (`src/hooks/useConfiguracion.ts`). Cada pantalla guarda con su propio botón "Guardar cambios".

## 2. Reglas

1. **Perfil sin guardados a medias**: nombre y dominio del comercio (`Tenant`) se guardan en la **misma transacción** que la `Configuracion` (`PUT /api/configuracion` con `tenant`). Si falta un dato obligatorio no se guarda nada. El logo se sube después; si falla, avisa que los datos sí se guardaron.
2. **Dominio repetido** entre comercios → mensaje claro.
3. **Permisos**: leer pide `configuracion:get` y modificar `configuracion:set` (cambiar el nombre del comercio también; antes cualquier empleado podía).
4. **Certificados de ARCA** cifrados con AES-256-GCM; se guarda la fecha de vencimiento.
5. **Puesto de caja separado**: las facturas se cobran en Caja › Cobros y se autorizan en ARCA al cobrarlas (ver [caja.md](caja.md)).

### Medios de pago

[SPEC-PAGO-001](../../Specs/gestion-medios-pago/spec.md). Valen para todas las sucursales.

- **Medios habilitados:** los cinco vienen activos y tiene que quedar al menos uno. Lo deshabilitado deja de ofrecerse; los pagos ya registrados no cambian. Las notas de crédito y devoluciones lo siguen aceptando, porque devuelven plata ya cobrada.
- **Sin Cuenta Corriente** no se vende, compra ni factura un pedido a cuenta. Las deudas existentes se siguen cobrando.
- **Tarjetas y plataformas** (`CatalogoPagos`): etiquetas para clasificar los cobros, sin integración con nadie. Se desactivan; solo se borran si nunca se usaron. Renombrar una plataforma no cambia los pagos anteriores.
- No se guarda ningún número de tarjeta: las etiquetas y el cupón rechazan un texto que lo parezca.

### Balanza de esta computadora

`BalanzaComputadora.tsx` y `PruebaDePeso.tsx` ([SPEC-VENT-002](../../Specs/cantidad-peso-balanza/spec.md), Etapa B, implementada, pendiente de prueba con una balanza real). Se guarda en el navegador (`puntox_balanza_v1`), no en `Configuracion`; no aparece en el alta inicial y es aparte de "Activar báscula", que es para las etiquetas.

1. Conectar la balanza por cable. Windows la tiene que mostrar como puerto COM.
2. "Conectar balanza" y elegir el puerto.
3. "Detectar", o elegir el modelo y la velocidad a mano. Para otra marca, "Otra, por texto" con los datos de su manual.
4. Prueba de peso: vacía y dos productos distintos. Recién ahí queda habilitada para las ventas; cambiar un dato o el puerto obliga a repetirla.

Si no lee nada: cerrar otras pestañas de PuntoX y Qendra, revisar la dirección (Cuora) y copiar lo que muestra "Ver lo que manda la balanza". Lo que falta comprobar con un equipo real está en la spec, §7.6.

## 3. Datos (`Configuracion`)

| Grupo | Campos |
|---|---|
| Negocio | `RazonSocial`, `NombreFantasia`, `Cuit`, `Telefono`, `Celular`, `Direccion`, `Email`, `LocalidadId`, `Foto` (logo), `ObservacionEnPieFactura` |
| Fiscal y región | `CondicionIvaId`, `IngresosBrutos`, `InicioActividades`, `PuntoVenta`, `Moneda`, `ZonaHoraria`, `Idioma` |
| ARCA | `AfipHabilitado`, `AfipEntornoProduccion`, `AfipCertificado`, `AfipClavePrivada`, `AfipCertificadoVence` |
| Stock y compras | `FacturaDescuentaStock`, `PresupuestoDescuentaStock`, `RemitoDescuentaStock`, `ActualizaCostoDesdeCompra`, `ModificaPrecioVentaDesdeCompra` |
| Caja y ventas | `TipoFormaPagoPorDefectoVenta`, `TipoFormaPagoPorDefectoCompra`, `MediosPagoHabilitados`, `IngresoManualCajaInicial`, `PuestoCajaSeparado`, `UnificarRenglonesIngresarMismoProducto`, `ActivarBascula`, `EtiquetaPorPeso`, `CodigoBascula` |
| Seguridad | `Forzar2FA`, `ExpirarSesiones30Dias`, `DiasExpiracionSesion`, `BloquearTrasIntentos`, `AlertarNuevoDispositivo` |
| Notificaciones | `NotificacionesResumenDiario`, `NotificacionesCierreCaja`, `NotificacionesStockBajo` |

El punto de venta de ARCA de cada sucursal está en `Sucursal.PuntoVentaAfip`.

Hay campos en el schema que ninguna pantalla usa (por ejemplo `BloquearPorInactividad`, `TiempoInactividadMinutos` y `NotificacionesPush`).

## 4. Otras rutas relacionadas

| Ruta | Para qué |
|---|---|
| `/api/tenant` | Nombre del comercio (leer: sesión; cambiar: `configuracion:set`) |
| `/onboarding` + `POST /api/onboarding/complete` | Asistente inicial de un comercio nuevo |
| `/admin/configuracion` + `/api/admin/configuracion/*` | Perfil y preferencias de venta **de la plataforma** (solo superadmin) |

## 5. Tests

`src/app/api/configuracion/**/route.test.ts` (configuración, branding, fiscal, notificaciones, preferencias, seguridad y sus subrutas), `src/components/configuracion/{Perfil,Ventas,Fiscal,Seguridad,Notificaciones}Tab.test.tsx`, hook `useConfiguracion`. E2E: Fase 2 — `e2e/journey/01-onboarding.spec.ts` (perfil, preferencias, guardado atómico) y Fase 13 (nombre de fantasía).
