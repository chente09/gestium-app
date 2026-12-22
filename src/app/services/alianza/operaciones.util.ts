// Cobranza extrajudicial de la Cooperativa Alianza del Valle: tipos y lógica
// pura (sin Angular ni Firestore) para poder probarla con datos reales.
//
// Módulo independiente del IESS: no comparte colecciones ni lógica con él.
// La cooperativa envía la cartera asignada en un Excel por fecha de corte
// ("CARTERA JUDICIAL – ASIGNACIÓN A GESTORES"), una fila por operación de
// crédito. El número de operación nunca se repite: es el ID del documento.

import type { UltimaGestion } from './gestiones.util';

export const AREA_ALIANZA = 'alianza-del-valle';

export type Celda = string | number | boolean | Date | null;

export type EstadoGestionOperacion = 'activa' | 'archivada';

export interface OperacionAlianza {
  operacion: string; // también es el ID del documento
  idCliente?: string;
  identificacion: string; // cédula del titular (10 dígitos)
  nombre: string;

  segmento?: string;
  subsegmento?: string;
  producto?: string;
  estadoCredito?: string; // CASTIGADA / VENCIDA / RESOLUCION
  condicion?: string; // NUEVA / RENOVADA / REFINANCIAMIENTO / RESTRUCTURACION
  plazo?: number;
  tasa?: number;
  montoDesembolsado?: number;
  garantiaHipotecaria?: number;

  // Fechas de calendario "yyyy-MM-dd".
  fechaLiquidacion?: string;
  fechaVencimiento?: string;
  fechaCastigo?: string;
  fechaUltimoPago?: string;
  fechaAplazamiento?: string;

  // Deuda al corte. La condonación se calcula sobre el saldo de capital, que
  // hay que verificar con la cooperativa antes de cada pago (cambia).
  saldoCapital: number;
  saldoInteres: number;
  interesMoraAtrasado: number;
  otrosRubrosAtrasados: number;
  totalAtrasado: number;
  diasMoraCapital: number;
  cuotasAtrasadas: number;

  codeudor?: { idCliente?: string; identificacion?: string; nombre?: string; email?: string; direccion?: string };
  emailTitular?: string;
  direccionTitular?: string;

  fechaCorte: string; // "yyyy-MM-dd" del corte del que viene la información
}

// Lo que se guarda en Firestore: la operación más el seguimiento de la oficina.
export interface OperacionGuardada extends OperacionAlianza {
  estadoGestion: EstadoGestionOperacion;
  nombreBusqueda: string;
  // Corte en el que la operación ya no vino en el archivo (para revisar si
  // hay que archivarla). Se borra si vuelve a venir.
  ausenteDesdeCorte?: string;
  cargaId?: string;
  archivadoPor?: { uid: string; nombre: string };
  fechaArchivo?: Date;
  motivoArchivo?: string;
  // Resumen de la gestión más reciente (lo escribe la bitácora).
  ultimaGestion?: UltimaGestion | null;
  // Juicio en la Función Judicial (si lo hay): lo registra el equipo, la carga
  // del corte no lo toca.
  procesoJudicial?: ProcesoJudicial | null;
}

// Número del proceso judicial (para consultarlo en el sistema de la Función
// Judicial) y una observación corta, por ejemplo la etapa en que está.
export interface ProcesoJudicial {
  numero: string;
  observacion?: string;
  actualizadoPor: { uid: string; nombre: string };
  fecha: Date | any;
}

export const MAX_OBSERVACION_PROCESO = 300;

// Sin espacios y en mayúsculas: se copia y pega en la consulta judicial.
export function limpiarNumeroProceso(valor: string | null | undefined): string {
  return (valor ?? '').replace(/\s+/g, '').toUpperCase();
}

// Los números de proceso varían (17230-2023-01234, 17230202301234, con letras
// al final…), por eso no se exige un formato único: solo que sea razonable.
// Devuelve el motivo si no sirve, o null si está bien.
export function errorNumeroProceso(valor: string | null | undefined): string | null {
  const n = limpiarNumeroProceso(valor);
  if (!n) return 'Escribe el número de proceso.';
  if (!/^[A-Z0-9-]+$/.test(n)) return 'Solo letras, números y guiones.';
  if (n.length < 8 || n.length > 25) return 'El número de proceso tiene entre 8 y 25 caracteres.';
  return null;
}

export function armarProceso(
  numero: string,
  observacion: string | null | undefined,
  quien: { uid: string; nombre: string },
  ahora: Date = new Date()
): ProcesoJudicial {
  const proceso: ProcesoJudicial = { numero: limpiarNumeroProceso(numero), actualizadoPor: quien, fecha: ahora };
  const obs = (observacion ?? '').trim().slice(0, MAX_OBSERVACION_PROCESO);
  if (obs) proceso.observacion = obs;
  return proceso;
}

// ============================================
// Lectura del Excel
// ============================================

// Columna del Excel → campo. La fila de encabezados se busca por nombre (el
// archivo trae título, fecha de corte y totales encima).
const COLUMNAS = {
  idFecha: 'idfecha',
  operacion: 'operacion',
  idCliente: 'idcliente',
  identificacion: 'identificaciontitular',
  nombre: 'nombretitular',
  segmento: 'segmentocredito',
  subsegmento: 'subsegmentocredito',
  producto: 'producto',
  plazo: 'plazo',
  tasa: 'tasa',
  montoDesembolsado: 'montodesembolsado',
  estadoCredito: 'estado',
  condicion: 'condicion',
  fechaLiquidacion: 'fechaliquidacion',
  fechaVencimiento: 'fechavencimiento',
  fechaCastigo: 'fechacastigo',
  fechaUltimoPago: 'fechaultimopago',
  fechaAplazamiento: 'fechaaplazamiento',
  saldoCapital: 'saldocapital',
  saldoInteres: 'saldointeres',
  diasMoraCapital: 'diasmoracapital',
  cuotasAtrasadas: 'numerocuotascapitalatrasado',
  interesMoraAtrasado: 'interesmoraatrasado',
  otrosRubrosAtrasados: 'otrosrubrosatrasados',
  totalAtrasado: 'totalatrasado',
  garantiaHipotecaria: 'garantiahipotecaria',
  codeudorIdCliente: 'idclientecodeudor',
  codeudorIdentificacion: 'identificacioncodeudor',
  codeudorNombre: 'nombrecodeudor',
  emailTitular: 'emailtitular',
  direccionTitular: 'direcciontitular',
  emailCodeudor: 'emailcodeudor',
  direccionCodeudor: 'direccioncodeudor'
} as const;

type Campo = keyof typeof COLUMNAS;
const OBLIGATORIAS: Campo[] = ['operacion', 'identificacion', 'nombre', 'saldoCapital', 'totalAtrasado'];

export function normalizarEncabezado(texto: unknown): string {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function texto(v: Celda | undefined): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return fechaIso(v);
  return String(v).replace(/\s+/g, ' ').trim();
}

function numero(v: Celda | undefined): number {
  if (typeof v === 'number') return v;
  const t = texto(v).replace(/[$\s]/g, '');
  if (!t) return 0;
  // "1.234,56" (coma decimal) o "1,234.56" / "1234.56".
  const normal = /,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = Number(normal);
  return Number.isFinite(n) ? n : 0;
}

// Fecha local "yyyy-MM-dd" (toISOString corre el día por la zona horaria).
export function fechaIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Acepta Date, "yyyy-MM-dd", "dd/MM/yyyy" y el número AAAAMMDD de idFecha.
export function aFechaIso(v: Celda | undefined): string | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  if (v instanceof Date) {
    // exceljs entrega las fechas en UTC a medianoche: se leen en UTC.
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getUTCFullYear()}-${p(v.getUTCMonth() + 1)}-${p(v.getUTCDate())}`;
  }
  const t = texto(v);
  let m = t.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

// Excel se come el cero inicial de la cédula (0501… → 501…).
export function normalizarIdentificacion(v: Celda | undefined): string {
  let t = texto(v).replace(/\D/g, '');
  if (t.length === 9 || t.length === 12) t = '0' + t;
  return t;
}

// El número de operación conserva sus ceros: si llega como número, se pierde
// el cero inicial y no se puede recuperar (por eso se avisa).
function operacionDe(v: Celda | undefined): string {
  return texto(v).replace(/\s/g, '');
}

export function normalizarBusqueda(t: string): string {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

export interface FilaInvalida {
  fila: number; // número de fila en el Excel (1-based)
  motivo: string;
}

export interface LecturaCartera {
  operaciones: OperacionAlianza[];
  invalidas: FilaInvalida[];
  duplicadas: string[]; // números de operación repetidos en el archivo
  fechaCorte?: string;
  avisos: string[];
}

// Busca la fila de encabezados y lee todas las operaciones de la hoja.
export function leerCartera(filas: Celda[][]): LecturaCartera {
  const iEnc = filas.findIndex(f => {
    const nombres = f.map(normalizarEncabezado);
    return nombres.includes('operacion') && nombres.includes('identificaciontitular');
  });
  if (iEnc < 0) {
    return { operaciones: [], invalidas: [], duplicadas: [], avisos: ['No se encontró la fila de encabezados (Operacion, identificacionTitular...).'] };
  }

  const encabezados = filas[iEnc].map(normalizarEncabezado);
  const col = {} as Record<Campo, number>;
  for (const [campo, nombre] of Object.entries(COLUMNAS) as [Campo, string][]) col[campo] = encabezados.indexOf(nombre);

  const faltantes = OBLIGATORIAS.filter(c => col[c] < 0).map(c => COLUMNAS[c]);
  if (faltantes.length) {
    return { operaciones: [], invalidas: [], duplicadas: [], avisos: [`Faltan columnas obligatorias: ${faltantes.join(', ')}.`] };
  }

  const operaciones: OperacionAlianza[] = [];
  const invalidas: FilaInvalida[] = [];
  const vistas = new Set<string>();
  const duplicadas: string[] = [];
  const cortes = new Set<string>();
  let operacionesNumericas = 0;

  for (let i = iEnc + 1; i < filas.length; i++) {
    const f = filas[i];
    const v = (c: Campo) => (col[c] >= 0 ? f[col[c]] : undefined);
    if (f.every(x => texto(x) === '')) continue;

    const operacion = operacionDe(v('operacion'));
    const identificacion = normalizarIdentificacion(v('identificacion'));
    const nombre = texto(v('nombre'));
    const nroFila = i + 1;

    if (!operacion) { invalidas.push({ fila: nroFila, motivo: 'Sin número de operación' }); continue; }
    if (!/^\d{10}$/.test(identificacion) && !/^\d{13}$/.test(identificacion)) {
      // Caso visto en el archivo de la cooperativa: falta una celda (p. ej.
      // Asignación2) y el resto de la fila se corre a la izquierda — la cédula
      // cae en idCliente y el nombre en identificacionTitular. No se adivina:
      // se avisa para corregir el Excel, porque toda la fila está desalineada.
      const enIdCliente = normalizarIdentificacion(v('idCliente'));
      const corrida = /^\d{10}$/.test(enIdCliente) && /[A-Za-zÁÉÍÓÚÑ]/.test(texto(v('identificacion')));
      invalidas.push({
        fila: nroFila,
        motivo: corrida
          ? `Fila corrida una columna a la izquierda (${texto(v('identificacion'))}): falta una celda antes de idCliente, probablemente "Asignación2". Inserta la celda en el Excel y vuelve a leerlo.`
          : `Identificación inválida (${texto(v('identificacion')) || 'vacía'})`
      });
      continue;
    }
    if (!nombre) { invalidas.push({ fila: nroFila, motivo: 'Sin nombre del titular' }); continue; }
    if (vistas.has(operacion)) { duplicadas.push(operacion); continue; }
    vistas.add(operacion);
    if (typeof v('operacion') === 'number') operacionesNumericas++;

    const corte = aFechaIso(v('idFecha'));
    if (corte) cortes.add(corte);

    const op: OperacionAlianza = {
      operacion,
      identificacion,
      nombre,
      saldoCapital: numero(v('saldoCapital')),
      saldoInteres: numero(v('saldoInteres')),
      interesMoraAtrasado: numero(v('interesMoraAtrasado')),
      otrosRubrosAtrasados: numero(v('otrosRubrosAtrasados')),
      totalAtrasado: numero(v('totalAtrasado')),
      diasMoraCapital: numero(v('diasMoraCapital')),
      cuotasAtrasadas: numero(v('cuotasAtrasadas')),
      fechaCorte: corte ?? ''
    };

    const opcTexto: [keyof OperacionAlianza, Campo][] = [
      ['idCliente', 'idCliente'], ['segmento', 'segmento'], ['subsegmento', 'subsegmento'], ['producto', 'producto'],
      ['estadoCredito', 'estadoCredito'], ['condicion', 'condicion'], ['emailTitular', 'emailTitular'], ['direccionTitular', 'direccionTitular']
    ];
    for (const [campo, c] of opcTexto) {
      const t = texto(v(c));
      if (t) (op as any)[campo] = t;
    }
    const opcNumero: [keyof OperacionAlianza, Campo][] = [
      ['plazo', 'plazo'], ['tasa', 'tasa'], ['montoDesembolsado', 'montoDesembolsado'], ['garantiaHipotecaria', 'garantiaHipotecaria']
    ];
    for (const [campo, c] of opcNumero) {
      if (texto(v(c))) (op as any)[campo] = numero(v(c));
    }
    const opcFecha: [keyof OperacionAlianza, Campo][] = [
      ['fechaLiquidacion', 'fechaLiquidacion'], ['fechaVencimiento', 'fechaVencimiento'], ['fechaCastigo', 'fechaCastigo'],
      ['fechaUltimoPago', 'fechaUltimoPago'], ['fechaAplazamiento', 'fechaAplazamiento']
    ];
    for (const [campo, c] of opcFecha) {
      const fecha = aFechaIso(v(c));
      if (fecha) (op as any)[campo] = fecha;
    }

    const codeudor = {
      idCliente: texto(v('codeudorIdCliente')) || undefined,
      identificacion: normalizarIdentificacion(v('codeudorIdentificacion')) || undefined,
      nombre: texto(v('codeudorNombre')) || undefined,
      email: texto(v('emailCodeudor')) || undefined,
      direccion: texto(v('direccionCodeudor')) || undefined
    };
    const limpio = Object.fromEntries(Object.entries(codeudor).filter(([, x]) => x !== undefined));
    if (Object.keys(limpio).length) op.codeudor = limpio;

    operaciones.push(op);
  }

  const avisos: string[] = [];
  const fechaCorte = cortes.size === 1 ? [...cortes][0] : undefined;
  if (cortes.size > 1) avisos.push(`El archivo mezcla ${cortes.size} fechas de corte: ${[...cortes].sort().join(', ')}.`);
  if (cortes.size === 0) avisos.push('El archivo no trae la fecha de corte (idFecha): elígela antes de cargar.');
  if (operacionesNumericas) {
    avisos.push(`${operacionesNumericas} número(s) de operación vienen como número en el Excel: si tenían ceros a la izquierda se perdieron. Conviene que la columna venga como texto.`);
  }
  for (const op of operaciones) if (!op.fechaCorte && fechaCorte) op.fechaCorte = fechaCorte;

  return { operaciones, invalidas, duplicadas, fechaCorte, avisos };
}

// ============================================
// Plan de carga
// ============================================

export interface ExistenteResumen {
  operacion: string;
  estadoGestion: EstadoGestionOperacion;
  fechaCorte: string;
  totalAtrasado: number;
  ausenteDesdeCorte?: string;
  nombre: string;
  identificacion: string;
}

export interface Actualizacion {
  nueva: OperacionAlianza;
  anterior: ExistenteResumen;
}

export interface PlanCarga {
  nuevas: OperacionAlianza[];
  actualizadas: Actualizacion[];
  // Archivadas que volvieron a venir: se actualiza su deuda pero siguen
  // archivadas hasta que alguien las reactive (se archivaron por algo).
  archivadasQueVolvieron: Actualizacion[];
  // Activas que no vinieron en este corte: se marcan para revisar.
  ausentes: ExistenteResumen[];
  // Un corte más viejo que el que ya tiene la operación no la pisa.
  corteAnterior: Actualizacion[];
}

export function armarPlan(lectura: OperacionAlianza[], existentes: ExistenteResumen[]): PlanCarga {
  const porOperacion = new Map(existentes.map(e => [e.operacion, e]));
  const enArchivo = new Set(lectura.map(o => o.operacion));
  const plan: PlanCarga = { nuevas: [], actualizadas: [], archivadasQueVolvieron: [], ausentes: [], corteAnterior: [] };

  for (const nueva of lectura) {
    const anterior = porOperacion.get(nueva.operacion);
    if (!anterior) { plan.nuevas.push(nueva); continue; }
    if (nueva.fechaCorte && anterior.fechaCorte && nueva.fechaCorte < anterior.fechaCorte) {
      plan.corteAnterior.push({ nueva, anterior });
      continue;
    }
    if (anterior.estadoGestion === 'archivada') plan.archivadasQueVolvieron.push({ nueva, anterior });
    else plan.actualizadas.push({ nueva, anterior });
  }

  plan.ausentes = existentes.filter(e => e.estadoGestion === 'activa' && !enArchivo.has(e.operacion));
  return plan;
}

// Lo que se escribe al cargar una operación (nueva o actualizada). Los datos
// de la oficina (estadoGestion, archivo) solo se fijan al crearla.
export function datosOperacion(op: OperacionAlianza, cargaId: string): Omit<OperacionGuardada, 'estadoGestion'> {
  return { ...op, nombreBusqueda: normalizarBusqueda(op.nombre), cargaId };
}

// ============================================
// Resumen y búsqueda (pantalla de cobranza)
// ============================================

export interface ResumenCartera {
  operaciones: number;
  totalAtrasado: number;
  saldoCapital: number;
  porEstado: Record<string, number>;
}

export function resumirCartera(ops: Pick<OperacionAlianza, 'totalAtrasado' | 'saldoCapital' | 'estadoCredito'>[]): ResumenCartera {
  const r: ResumenCartera = { operaciones: ops.length, totalAtrasado: 0, saldoCapital: 0, porEstado: {} };
  for (const o of ops) {
    r.totalAtrasado += o.totalAtrasado || 0;
    r.saldoCapital += o.saldoCapital || 0;
    const e = o.estadoCredito || 'SIN ESTADO';
    r.porEstado[e] = (r.porEstado[e] ?? 0) + 1;
  }
  r.totalAtrasado = Math.round(r.totalAtrasado * 100) / 100;
  r.saldoCapital = Math.round(r.saldoCapital * 100) / 100;
  return r;
}

// Coincide por nombre (todas las palabras, en cualquier orden), cédula del
// titular o del codeudor, o número de operación.
export function coincideBusqueda(op: Pick<OperacionGuardada, 'nombreBusqueda' | 'identificacion' | 'operacion' | 'codeudor'>, consulta: string): boolean {
  const q = normalizarBusqueda(consulta);
  if (!q) return true;
  const digitos = q.replace(/\D/g, '');
  if (digitos.length >= 4 && digitos.length === q.replace(/\s/g, '').length) {
    return op.identificacion.includes(digitos) || op.operacion.includes(digitos) || !!op.codeudor?.identificacion?.includes(digitos);
  }
  const nombreCodeudor = normalizarBusqueda(op.codeudor?.nombre ?? '');
  return q.split(' ').every(p => op.nombreBusqueda.includes(p) || nombreCodeudor.includes(p));
}

// $1.234,56 (formato de Ecuador).
export function moneda(valor: number | null | undefined): string {
  return '$' + (valor ?? 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// "2026-11-30" → "30/11/2026".
export function fechaCorta(iso: string | null | undefined): string {
  const m = (iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

// Años completos de mora de capital (la tabla de condonación de la
// cooperativa va por años).
export function anosMora(diasMora: number): number {
  return Math.floor((diasMora || 0) / 365);
}

// ============================================
// Teléfonos (no vienen en el Excel: se agregan a mano)
// ============================================

export type EstadoTelefono = 'sin_verificar' | 'valido' | 'equivocado' | 'apagado';

export const ESTADOS_TELEFONO: Record<EstadoTelefono, { texto: string; color: string }> = {
  sin_verificar: { texto: 'Sin verificar', color: 'default' },
  valido: { texto: 'Válido', color: 'green' },
  equivocado: { texto: 'Equivocado', color: 'red' },
  apagado: { texto: 'Apagado / fuera de servicio', color: 'orange' }
};

export interface TelefonoContacto {
  numero: string;
  estado: EstadoTelefono;
  nota?: string;
  agregadoPor: { uid: string; nombre: string };
  fecha: Date;
}

// Doc por persona (titular o codeudor): un mismo socio puede tener más de una
// operación y los teléfonos son de la persona, no de la operación.
export interface ContactoAlianza {
  identificacion: string;
  nombre: string;
  telefonos: TelefonoContacto[];
  actualizadoPor: { uid: string; nombre: string };
  fechaActualizacion: Date;
}

// Países para el selector del teléfono. Ecuador primero (casi todos los
// socios); `digitos` = largo del número nacional sin el código de país.
export interface PaisTelefono {
  codigo: string; // sin "+"
  nombre: string;
  digitos: [number, number];
}

export const CODIGO_ECUADOR = '593';
export const CODIGO_OTRO = 'otro';

export const PAISES_TELEFONO: PaisTelefono[] = [
  { codigo: '593', nombre: 'Ecuador', digitos: [9, 10] },
  { codigo: '57', nombre: 'Colombia', digitos: [10, 10] },
  { codigo: '51', nombre: 'Perú', digitos: [9, 9] },
  { codigo: '58', nombre: 'Venezuela', digitos: [10, 10] },
  { codigo: '1', nombre: 'EE.UU. / Canadá', digitos: [10, 10] },
  { codigo: '34', nombre: 'España', digitos: [9, 9] },
  { codigo: '39', nombre: 'Italia', digitos: [9, 11] },
  { codigo: '56', nombre: 'Chile', digitos: [9, 9] },
  { codigo: '54', nombre: 'Argentina', digitos: [10, 11] },
  { codigo: '52', nombre: 'México', digitos: [10, 10] }
];

export type ResultadoTelefono = { numero: string; error?: undefined } | { numero?: undefined; error: string };

const limpiarTelefono = (v: string) => (v ?? '').replace(/[\s\-().]/g, '');

// Ecuador: celular 09XXXXXXXX o fijo con código de provincia 0[2-7]XXXXXXX
// (se guarda en formato local, con el 0). Si se escribe sin el 0 o con
// +593 / 593 delante, se completa. Otro país: se guarda como +<código><número>.
// `codigoOtro` es el código escrito a mano cuando el país es "Otro".
export function validarTelefono(valor: string, codigoPais: string = CODIGO_ECUADOR, codigoOtro = ''): ResultadoTelefono {
  let t = limpiarTelefono(valor);
  if (!t) return { error: 'Escribe el número.' };

  // Número completo con "+" delante: manda el código que trae.
  if (t.startsWith('+')) {
    const digitos = t.slice(1);
    if (!/^\d+$/.test(digitos)) return { error: 'Solo números después del +.' };
    if (digitos.startsWith(CODIGO_ECUADOR)) return validarTelefono(digitos.slice(3), CODIGO_ECUADOR);
    if (digitos.length < 8 || digitos.length > 15) return { error: 'Un número internacional tiene entre 8 y 15 dígitos con el código de país.' };
    return { numero: '+' + digitos };
  }
  if (!/^\d+$/.test(t)) return { error: 'Solo se aceptan números.' };

  if (codigoPais === CODIGO_ECUADOR) {
    if (t.startsWith(CODIGO_ECUADOR) && t.length >= 11) t = t.slice(3);
    if (!t.startsWith('0')) t = '0' + t;
    if (/^09\d{8}$/.test(t) || /^0[2-7]\d{7}$/.test(t)) return { numero: t };
    if (t.startsWith('09')) return { error: `El celular tiene 10 dígitos (09 + 8). Tiene ${t.length}.` };
    if (/^0[2-7]/.test(t)) return { error: `El fijo tiene 9 dígitos (código de provincia + 7). Tiene ${t.length}.` };
    return { error: 'En Ecuador empieza con 09 (celular) o con el código de provincia 02–07 (fijo).' };
  }

  const pais = PAISES_TELEFONO.find(p => p.codigo === codigoPais);
  const codigo = pais ? pais.codigo : limpiarTelefono(codigoOtro).replace(/^\+/, '');
  if (!/^\d{1,4}$/.test(codigo)) return { error: 'Escribe el código del país (1 a 4 dígitos, ej. 57).' };
  t = t.replace(/^0+/, '');
  const [min, max] = pais ? pais.digitos : [6, 15 - codigo.length];
  if (t.length < min || t.length > max) {
    return { error: min === max ? `Para ${pais!.nombre} son ${min} dígitos. Tiene ${t.length}.` : `Debe tener entre ${min} y ${max} dígitos. Tiene ${t.length}.` };
  }
  return { numero: '+' + codigo + t };
}

// Atajo para quien solo necesita el número válido (o null).
export function normalizarTelefono(valor: string, codigoPais: string = CODIGO_ECUADOR, codigoOtro = ''): string | null {
  return validarTelefono(valor, codigoPais, codigoOtro).numero ?? null;
}

// Para mostrar: los internacionales separan el código ("+57 3001234567").
export function formatoTelefono(numero: string): string {
  if (!numero.startsWith('+')) return numero;
  const pais = PAISES_TELEFONO.filter(p => numero.startsWith('+' + p.codigo)).sort((a, b) => b.codigo.length - a.codigo.length)[0];
  return pais ? `+${pais.codigo} ${numero.slice(pais.codigo.length + 1)}` : numero;
}

export function agregarTelefono(lista: TelefonoContacto[], nuevo: TelefonoContacto): TelefonoContacto[] {
  if (lista.some(t => t.numero === nuevo.numero)) return lista;
  return [...lista, nuevo];
}
