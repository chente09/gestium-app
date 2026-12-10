# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

GestiumSli is an Angular 19 (standalone components, no NgModules) intranet for a legal/notification office (`gestium`). Código y comentarios están en español. Módulos principales:

- **Oficina / agenda**: itinerarios del personal, actividades por área (`agenda-area`), consulta pública de procesos.
- **Documentos**: generación de `.docx` desde plantillas (procesos ordinarios, matriz ISSFA, IESS).
- **IESS (cobranza coactiva)**: coactivados, títulos de crédito, bitácora de gestiones, carteras, convenios, pagos/honorarios, reportes, trámites y avisos pre-coactivos por correo.
- **RR.HH.**: roles de pago (`payroll`) y permisos/vacaciones (`permisos`).
- **Administración**: usuarios, roles y áreas de oficina.
- **Concurso de disfraces** (temporal): votación pública del jurado + panel admin.

Backend: Firebase (Auth, Firestore, Storage, Analytics, Cloud Functions, extensión Trigger Email x2) vía `@angular/fire`. UI: `ng-zorro-antd`. Proyecto Firebase: `gestium-intranet`.

## Commands

```bash
npm start                # ng serve, http://localhost:4200
npm run build            # production build -> dist/gestium-sli
npm run watch            # dev build, watch mode
npm test                 # ng test (Karma + Jasmine, launches Chrome)
```

Run a single spec: no hay filtro por archivo en esta config; usa `fdescribe`/`fit` en el spec. No hay script de lint (sin ESLint).

Firebase (CLI, no hay script npm): `firebase deploy --only firestore:rules`, `--only functions`, `--only storage`, `--only extensions`. `firebase.json` declara firestore (rules + indexes), storage, `functions/` y dos instancias de `firestore-send-email` (`extensions/*.env`).

Dependencias de documentos/exportación: `docxtemplater` + `pizzip` (.docx), `exceljs` (Excel/plantillas), `pdfmake`, `jspdf` + `jspdf-autotable`, `html2canvas`, `file-saver`.

## Source layout (`src/app`)

```
app.component.*        shell: sidebar/menú (áreas desde Firestore), logout, rutas "standalone" sin shell
app.routes.ts          rutas agrupadas por nivel de acceso
app.config.ts          providers + config Firebase inline (no hay src/environments)
guards/                CanActivateFn por módulo (+ AdminGuard clase)
services/<dominio>/    *.service.ts (Firestore) y *.util.ts (lógica pura, con .spec.ts)
pages/<modulo>/        páginas ruteadas (iess-*, payroll, permisos, admin-itinerario, ...)
components/            agenda-area, consultas, iess-nav
```

Plantillas `.docx` y la imagen de fondo viven en `src/assets/` (no `public/`; `public/` solo tiene favicon/logo).

## Convenciones del código (importante)

- **Patrón `*.util.ts` puro + `*.service.ts`**: toda regla de negocio/cálculo se escribe en un `.util.ts` sin Angular ni Firestore y se prueba con Jasmine (`*.util.spec.ts`); el servicio solo hace I/O. Al agregar lógica, ponla en el util.
- **Fechas**: las de calendario se guardan como `"yyyy-MM-dd"` (strings); las de evento como `Date`/Timestamp (se convierten con `.toDate()` al leer). Usa `services/date-utils` (Ecuador-aware) y `fechaIso` de `vacaciones-saldo.util.ts` (hora local; `toISOString` corre el día).
- **Auditoría**: los registros llevan `{uid, nombre}` de quien los creó/editó (`creadoPor`, `registradoPor`, `editadoPor`, `realizadoPor`...). Las reglas de Firestore lo exigen en varias colecciones.
- **Lotes**: `services/firestore-utils/batch-delete.ts` (`borrarEnLotes`, `escribirEnLotes`) para escrituras masivas; Firestore `in` admite máx. 30 valores (`TAM_CHUNK_IN`).
- **Datos compartidos**: listas de dropdowns en `services/sharedData/shared-data.service.ts` (unidades, materias, diligencias, pisos, `carterasIess`, géneros de firma). Las áreas de oficina NO van ahí: viven en Firestore (`areasOficina`).
- **Guards con refresh duro**: `auth.currentUser` puede ser `null` un instante al recargar. Los guards hacen `await firstValueFrom(usersService.user$)` (authState) en vez de `getCurrentUser()`. Copia ese patrón en guards nuevos.
- Dinero/títulos: `formatoMoneda`, `fechaCorta`, `normalizarRuc`, `esRucValido` están en `titulosCredito/titulos-credito.util.ts` (Excel se come el cero inicial: RUC de 12 → 13, cédula de 9 → 10).

## Routing & access control (`app.routes.ts`)

Grupos de rutas combinados con spread; los que añaden guards propios usan `withAuthAnd([guard])` (NO `{...route, ...canActivate(...)}`, que pisa el `canActivate` propio):

| Grupo | Rutas | Acceso |
|---|---|---|
| `publicRoutes` | `/`, `/login`, `/consultas`, `/votar` | sin sesión |
| `basicProtectedRoutes` | `/welcome`, `/area/:id`, `/permisos` | sesión |
| `adminRoutes` | itinerario, itinerario-form, history-itinerario, dmd-proc-ordinario, matriz-doc-isffa, procesos | solo sesión (sin chequeo de rol) |
| `superAdminRoutes` | `/admin/users`, `/iess/{reportes,titulos,recuperacion,pagos,duplicados}`, `/concurso` | `AdminGuard` (role `admin`) |
| `payrollRoutes` | `/payroll/{employees,roles,roles/:id,recibo/:rolId/:employeeId}` | `payrollGuard` (admin o gerente) |
| `solicitudesAprobarRoutes` | `/permisos/{aprobar,saldos,saldos/:id}` | `solicitudesAprobarGuard` (admin, gerente, coordinador) |
| `iessRoutes` | `/iess/{bitacora,cartera/:cartera,convenios,comprobantes}` | `iessGuard` (admin, coordinador o `areaAsignada === 'iess'`, y `activo`) |
| `tramitesIessRoutes` | `/iess/tramites` | `tramitesIessGuard` (admin o `tramitesIess === true`) |
| `errorRoutes` | `/unauthorized`, `/not-found`, `**` | — |

`authAreaGuard` (`guards/areas/area.guard.ts`) es el guard por área. `app.component.isStandaloneRoute()` oculta el shell en `login`, `consultas`, `votar` y `''`: una ruta pública nueva sin shell se añade ahí.

## Identity & roles

- `UsersService` envuelve Firebase Auth (login, Google, persistencia, `user$`). Su lookup `users/{uid}.roles` es legacy.
- `RegistersService` es la **fuente de verdad de autorización**: documento `registers/{uid}` (`Register`) con `role: 'admin' | 'coordinador' | 'gerente' | 'empleado'`, `areaAsignada` (slug o `'sin_asignar'`), `activo` y `tramitesIess?`. Cachea `currentRegister` tras el login. Login con Google solo para `*.gestium@gmail.com` o `@gestium-sli.com` (también lo exigen las reglas) y auto-crea el `Register` como `empleado`.
- Helpers de permiso en `RegistersService` (úsalos, no compares `role` a mano):
  - `isCurrentUserAdmin()`, `hasFullAccess()` (admin|coordinador, sin restricción de área), `canAccessArea(area)`.
  - `canAccessPayroll()` (admin|gerente; el coordinador NO), `canApproveSolicitudes()` (admin|gerente|coordinador, todas las áreas), `canAccessTramitesIess()` (admin o flag `tramitesIess`; coordinador NO entra solo por serlo).
  - `setAccesoTramitesIess(uid, bool)`: solo admin (lo exigen las reglas).
- Áreas de oficina (`areasOficina`): CRUD en `RegistersService` con slug autogenerado, soft-delete (`activo:false`) o borrado permanente que reasigna usuarios. `findAreaByIdentifier(slugOrName)` resuelve un área; `Register.areaAsignada` y `AreaActivity.area` guardan el **slug**.
- **Los roles se aplican en dos lugares**: guards/componentes Y `firestore.rules`. Un cambio de permiso debe tocar ambos.

## Firestore: colecciones y dueños

| Colección | Servicio | Notas |
|---|---|---|
| `registers`, `areasOficina` | RegistersService | perfiles/roles; áreas solo escribe admin |
| `area_activities` | AreaActivitiesService | agenda por área; empleado solo su área. Recordatorios de bitácora llevan `coactivadoId` |
| `itinerarios`, `rutasDiarias` | ItinerarioService | cualquier usuario activo escribe; delete solo admin |
| `procesos` | ProcesosService | gestión de procesos (etapas/documentos) |
| `coactivados/{cedula}` | CoactivadosService | ID = cédula/RUC normalizado; `nombreBusqueda` + `nombrePalabras` para búsqueda |
| `titulos_credito/{numero}` | TitulosCreditoService | ID = nº de título; crear solo admin, abonos/pagos por el área IESS (campos limitados); `honorarioCobrado*` solo admin |
| `gestiones_coactivado` | GestionesCoactivadoService | bitácora de gestiones (llamada/correo/mensaje/reunión/otro/migrado) |
| `cargas_titulos`, `cargas_pagos_honorarios` | TitulosCreditoService | auditoría de importaciones, inmutable |
| `tramites_iess` | TramitesIessService | trámites con cobros y costos a terceros |
| `solicitudes_comprobante` | ComprobantesService | cola de comprobantes que se piden al IESS (pendiente → solicitado); área IESS |
| `payrollEmployees`, `sbuConfig`, `rolesPago` | PayrollService | solo admin/gerente (coordinador toca solo saldo de vacaciones) |
| `solicitudesPermiso` | SolicitudesPermisoService | permisos/vacaciones; justificativos en Storage |
| `mail`, `mail_iess` | SolicitudesPermiso / CorreosIess | colas de la extensión Trigger Email (dos instancias/cuentas) |
| `concurso_*` | ConcursoService | acceso público limitado (ver reglas) |

`firestore.rules` termina en deny-all: **toda colección nueva necesita su `match`**. `storage.rules`: lectura a cualquier logueado, escritura solo a `registers.activo == true`.

## Cloud Functions (`functions/index.js`, Node, v2 callable)

- `deleteUser`: borra la cuenta de Auth de otro usuario; verifica server-side que quien llama sea `admin`.
- `buscarProceso`: búsqueda pública de `procesos` para `/consultas` (por `cedula` exacta de 10 dígitos o por `nombre` ≥3 caracteres); filtra en servidor para no exponer la colección completa.

## Módulos

### Documentos (`services/document/documento.service.ts`)
Genera `.docx` en el cliente con `docxtemplater` + `pizzip` desde `src/assets/**`. El mapa `templates` refleja las carpetas: `procOrdinario.docx`, `matriz.docx`, `iess/inicio-cancelacion/…-{individual,agrupados}-{natural,juridica}.docx`, `iess/rpv/{rpvNaturales,rpvJuridicos}.docx`, `iess/opi/opi-{indiv,agrup}-{natural,juridica}.docx`. Un tipo nuevo = archivo en `src/assets` + entrada en `templates`. Lo usan `demandas-bp`, `matriz-doc-isffa` y `gestionProcesos`.

### Agenda (`services/areaActivities`, `components/agenda-area`)
`AreaActivitiesService` resuelve el slug del área y filtra por área + rango de fechas respetando el modelo de roles. `AgendaAreaComponent` (vistas semana/día/mes, ~860 líneas) es el componente con más fan-in.

### IESS — cobranza coactiva (`pages/iess-*`, `services/{coactivados,titulosCredito,gestionesCoactivado,correosIess,tramitesIess,iessNavegacion}`)
- **Modelo**: un *coactivado* (RUC/cédula) tiene N *títulos de crédito* y N *gestiones*. Cada coactivado pertenece a una **cartera** (abogado); lista fija en `SharedDataService.carterasIess`. Un título puede tener otra cartera que su coactivado (el IESS sorteó distinto) y se fija solo al crear.
- **Estados de título** (`titulos-credito.util.ts`): `categoriaEstado` → pendiente | abono | cancelado | convenio | anulado. "Cancelado en convenio" NO cuenta como pagado. `estadoManual` evita que una recarga de matriz pise lo marcado a mano.
- **Asignación de la cartera y anulados**: lo asignado al abogado INCLUYE los anulados (así coincide con la matriz física: títulos asignados, TC entregados/no entregados). `iess-cartera/:cartera` y el panel de carteras de la Bitácora muestran el capital asignado con los anulados dentro, aparte "De ellos, anulados" y "Capital a recuperar (sin anulados)", y un desplegable "Títulos anulados (N)" (cerrado por defecto) con quién y cuándo los marcó. Pendiente: la ficha individual del coactivado aún dice que los anulados "no cuentan en el capital".
- **Pagos**: abonos (`tipoCancelacion: 'abono'`) acumulan en `montoCancelado`/`pagos[]`; `pago_total` cierra el título y registra `honorario`. El cobro del honorario por el IESS (`honorarioCobrado`) es un evento aparte, solo admin. Lógica en `pagos-titulo.util.ts` / `pagos-titulos.util.ts`.
- **Importación masiva** (`importador-titulos.util.ts`, ~570 líneas): detecta formato de la matriz Excel, arma un `PlanCarga` (nuevos/duplicados/conflictos/inválidos/transiciones), migra notas del Excel como gestiones `migrado`. Plantillas de carga/exportación en `*.export.ts` (ExcelJS) y `plantilla-titulos.util.ts`.
- **Bitácora** (`iess-bitacora`, ~1300 líneas, el componente más grande): ficha del coactivado, gestiones, recordatorios (como `area_activities` del área `iess`), "Mis pendientes", "Sin gestión", "Convenios", registro de abonos/pagos.
- **Aviso pre-coactivo por correo**: `aviso-precoactivo.template.ts` arma el correo; `CorreosIessService` lo encola en `mail_iess`, espera la confirmación de la extensión (60 s) y solo si salió registra la gestión "Correo". El asunto está fijado en `firestore.rules`: si cambia en el template hay que cambiarlo allí también. Máx. 10 destinatarios.
- **Comprobantes de pago por solicitar** (`iess-comprobantes`, `services/comprobantes`, ruta `/iess/comprobantes`): el deudor pide que el IESS emita el comprobante para pagar (no confundir con `comprobantePago`, el nº del comprobante de un pago ya hecho). Al registrar una gestión en la Bitácora, el switch "Solicitar comprobante de pago al IESS" crea una solicitud `pendiente` en `solicitudes_comprobante` (título, sucursal tipeada a mano —sale de la liquidación—, tipo `pago` | `abono_totalidad` | `abono_monto` + monto, `gestionId`). La pantalla las acumula por cartera, la ve todo el área IESS; "Copiar bloques" arma el texto (`bloqueComprobante`, con etiqueta `ABONO TOTALIDAD`/`ABONO 250` en la primera línea) para pegarlo en UN correo por cartera, enviado a mano desde la cuenta de cada abogado; "Marcar como solicitados" pasa el lote a `solicitado` y queda como historial. Lógica pura en `comprobantes.util.ts`. Las reglas permiten corregir/quitar solo mientras está pendiente.
- **Navegación entre pantallas**: `IessNavegacionService` recuerda la cartera (localStorage `iess.cartera`) y cachea listas (sin gestión, convenios) por cartera; llama `olvidar(cartera)` si cambian.
- **Reportes/pantallas admin**: `iess-reportes` (gestión por integrante), `iess-titulos` (carga de matrices), `iess-recuperacion` (honorarios por cobrar), `iess-pagos` (carga masiva de pagos), `iess-notas-duplicadas`, `iess-cartera/:cartera`, `iess-convenios`. Navegación común: `components/iess-nav`.
- **Trámites** (`iess-tramites`, `tramites-iess.util.ts`): servicios a clientes (radiografía, anulaciones RUC/cónyuges/finiquito, otro) con etapas por tipo (`TIPOS_TRAMITE`), honorario cobrado en abonos y costos a terceros (SUT, contrato, acta…); utilidad = cobrado − costos. Marca seguimiento tras `DIAS_SIN_MOVIMIENTO` (15). Importación desde Excel en `importador-tramites.util.ts`.

### Alianza del Valle — cobranza extrajudicial (`pages/alianza-*`, `services/alianza`)
Módulo propio del cliente Cooperativa Alianza del Valle (reemplazó a Cooprogreso). **No comparte código ni colecciones con el IESS**: el IESS solo sirve de referencia.
- Área `alianza-del-valle` (`AREA_ALIANZA`); `alianzaGuard` deja pasar a admin, coordinador o quien tenga esa área.
- `/alianza/cobranza`: cartera activa, búsqueda (nombre, cédula, operación o codeudor) y ficha con deuda, crédito, contacto y teléfonos. `/alianza/carga` (solo admin): sube el Excel del corte.
- Excel de la cooperativa: título y totales arriba; la fila de encabezados se busca por nombre (`Operacion`, `identificacionTitular`…). Una fila por operación. No trae teléfonos.
- Colecciones: `alianza_operaciones/{operacion}` (ID = nº de operación, con ceros a la izquierda), `alianza_contactos/{cedula}` (teléfonos por persona, los agrega el equipo), `alianza_cargas` (auditoría inmutable).
- Carga por corte, como en el IESS: las nuevas se crean, las que ya están se actualizan, las que no vinieron quedan con `ausenteDesdeCorte` para revisar y un admin las **archiva** (no se borran). Una archivada que vuelve sigue archivada hasta reactivarla. Lógica pura en `operaciones.util.ts`.
- **Gestiones de llamada** (`alianza_gestiones`, `gestiones.util.ts` + `GestionesAlianzaService`, panel `alianza-gestion` en la ficha): catálogo `RESULTADOS` (contacto efectivo sí/no, si exige promesa o fecha de rellamada, y qué estado le pone al teléfono usado). Promesa de pago y "volver a llamar" crean recordatorios en `area_activities` del área con `operacionId` (regla de update propia, separada de la de IESS). La operación guarda `ultimaGestion` (el área solo puede tocar ese campo) para la columna, el filtro "Sin gestión" y el orden "sin llamar / más antiguas". Corregir (solo textos) o borrar: el autor dentro de 24 h, el admin siempre. "Mis pendientes" y "Mi día" (gestiones, contactos efectivos, promesas) por usuario.
- Condonación (fase siguiente): dos modelos que se envían a la analista legal de la cooperativa: pago único y acuerdo en cuotas. Se calcula sobre el saldo de capital, que hay que confirmar con la cooperativa antes de cada pago. Pendiente: cumplimiento de promesas, acuerdos y pagos, metas e informes.

### Roles de pago (`pages/payroll`, `services/payroll`)
Reglas laborales de Ecuador documentadas al inicio de `payroll.service.ts`: pasante $300 fijo sin IESS ni décimos; afiliado = SBU (o su remuneración propia si es mayor), IESS 9.45 %, décimo tercero (rem/12) y cuarto (SBU/12) desde el primer mes, fondos de reserva 8.33 % solo con 1 año de afiliación. Fórmulas únicas en `payroll-calculo.util.ts`. `RolPago` (mes/año, borrador|emitido) contiene `LineaRolPago[]`; el SBU anual vive en `sbuConfig`. PDF de recibos en `payroll-pdf.util.ts`.

### Permisos y vacaciones (`pages/permisos`, `services/solicitudesPermiso`)
Tipos en `TIPOS_SOLICITUD` (vacaciones, médico, con descuento de vacaciones, calamidad, maternidad 84 d, paternidad 10 d). Flujo: pendiente → aprobado/rechazado; los que exigen justificativo tienen `DIAS_PLAZO_JUSTIFICATIVO` (8) desde la aprobación, si vence pasa a `vencido_sin_justificativo` y descuenta del saldo (salvo maternidad/paternidad y pasantes). `vacaciones-saldo.util.ts`: 11 días descontables por año (solo laborables), acreditación automática de aniversarios desde `ACREDITADO_HASTA_INICIAL` (2026-09-30). El efecto sobre el saldo está en `efecto-saldo.util.ts`. Aprobaciones notifican por la cola `mail`.

### Concurso de disfraces (`pages/concurso-*`, `services/concurso`)
Temporal. `/votar` es público (jurado sin cuenta: un voto por nombre, el nombre es el ID del doc); `/concurso` es admin. Las fotos se guardan como texto base64 en Firestore (miniatura 640 px + completa 1600 px, con topes de caracteres por el límite de 1 MB). Se puede retirar junto con sus reglas, rutas y `'votar'` en `isStandaloneRoute`.

### Consultas públicas (`components/consultas`)
`/consultas` llama a la función `buscarProceso`; no lee Firestore directo.

## Tests

Specs existen para varios componentes/servicios generados por CLI (muchos probablemente sin mantener) y, con más peso, para los `*.util.ts` puros (`payroll-calculo`, `vacaciones-saldo`, `efecto-saldo`, `correos-iess`, `aviso-precoactivo.template`, `date-utils`). Prefiere probar lógica nueva como util puro.

## Notas

- La config de Firebase está inline en `app.config.ts` (la `apiKey` web de Firebase no es secreta; la seguridad está en las reglas).
- Sin alias de paths: imports relativos (`../../services/...`).
- Entorno actual: git, Node y Firebase CLI están instalados. El proyecto vive en un disco externo cuyas carpetas pertenecen a otro usuario de Windows, por eso git pide `git config --global --add safe.directory D:/ARCHIVOS_V/PROYECTOS/gestium-sli`. Si `npm` falla por la política de ejecución de PowerShell: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## Correos (Trigger Email): mantenimiento

- Cada instancia envía por SMTP de Gmail con una **contraseña de aplicación** guardada en Secret Manager: `mail` → `gestiumsli@gmail.com` (`ext-firestore-send-email-SMTP_PASSWORD`), `mail_iess` → `notificaciones.iess.gestium@gmail.com` (`ext-firestore-send-email-iess-SMTP_PASSWORD`).
- Si se cambia la contraseña de una de esas cuentas, Google revoca la contraseña de aplicación y los envíos fallan con `535 5.7.8 BadCredentials`. La app no lo muestra: los avisos de permisos se encolan dentro de `try/catch` (solo `console.error`) y el documento de `mail` se crea igual.
- Diagnóstico: `firebase functions:log --project gestium-intranet --only ext-firestore-send-email-processQueue` y el campo `delivery.state` del documento en `mail`/`mail_iess`.
- Arreglo: generar una contraseña de aplicación nueva, `firebase ext:configure <instancia>` (SMTP password → Secret Manager → "Set new value"; el resto con Enter) y `firebase deploy --only extensions --project gestium-intranet`. Eso sube la versión del secreto en `extensions/*.env` (`SMTP_PASSWORD=.../versions/N`) y cambia `etags` en `.firebaserc`: se commitean ambos. El `.env` no contiene la contraseña, solo la referencia.
- Un correo que falló no se reenvía solo: se reencola creando otro documento o borrando su campo `delivery`.
- **Firebase Extensions se apaga el 31/03/2027**: habrá que migrar las dos instancias a function kits.
