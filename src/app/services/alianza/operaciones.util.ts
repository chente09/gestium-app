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

// Celular 09XXXXXXXX, fijo con código de provincia 0[2-7]XXXXXXX, o +593…
export function normalizarTelefono(valor: string): string | null {
  let t = (valor ?? '').replace(/[\s\-().]/g, '');
  if (t.startsWith('+593')) t = '0' + t.slice(4);
  else if (t.startsWith('593') && t.length >= 11) t = '0' + t.slice(3);
  if (/^09\d{8}$/.test(t) || /^0[2-7]\d{7}$/.test(t)) return t;
  return null;
}

export function agregarTelefono(lista: TelefonoContacto[], nuevo: TelefonoContacto): TelefonoContacto[] {
  if (lista.some(t => t.numero === nuevo.numero)) return lista;
  return [...lista, nuevo];
}
