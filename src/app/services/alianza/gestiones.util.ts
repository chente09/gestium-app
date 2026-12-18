// Gestiones de cobranza (llamadas) de Alianza del Valle: catálogo de
// resultados, validación y reglas puras. Sin Angular ni Firestore.

import { EstadoTelefono, TelefonoContacto, fechaIso } from './operaciones.util';

export type ResultadoLlamada =
  | 'contactado_titular'
  | 'contactado_codeudor'
  | 'contactado_tercero'
  | 'promesa_pago'
  | 'ya_pago'
  | 'se_niega'
  | 'volver_llamar'
  | 'no_contesta'
  | 'apagado'
  | 'numero_equivocado'
  | 'fallecido';

export interface DefResultado {
  texto: string;
  color: string;
  // Contacto efectivo = se habló con el titular o el codeudor (meta del área).
  contactoEfectivo: boolean;
  // Datos obligatorios del resultado.
  requiere?: 'promesa' | 'rellamada';
  // Estado que toma el número usado (se actualiza solo al registrar).
  estadoTelefono?: EstadoTelefono;
}

export const RESULTADOS: Record<ResultadoLlamada, DefResultado> = {
  contactado_titular: { texto: 'Contactado titular', color: 'green', contactoEfectivo: true, estadoTelefono: 'valido' },
  contactado_codeudor: { texto: 'Contactado codeudor', color: 'cyan', contactoEfectivo: true, estadoTelefono: 'valido' },
  contactado_tercero: { texto: 'Contactado tercero', color: 'blue', contactoEfectivo: false, estadoTelefono: 'valido' },
  promesa_pago: { texto: 'Promesa de pago', color: 'gold', contactoEfectivo: true, requiere: 'promesa', estadoTelefono: 'valido' },
  ya_pago: { texto: 'Ya pagó', color: 'lime', contactoEfectivo: true, estadoTelefono: 'valido' },
  se_niega: { texto: 'Se niega a pagar', color: 'volcano', contactoEfectivo: true, estadoTelefono: 'valido' },
  volver_llamar: { texto: 'Volver a llamar', color: 'purple', contactoEfectivo: false, requiere: 'rellamada' },
  no_contesta: { texto: 'No contesta', color: 'default', contactoEfectivo: false },
  apagado: { texto: 'Apagado / fuera de servicio', color: 'orange', contactoEfectivo: false, estadoTelefono: 'apagado' },
  numero_equivocado: { texto: 'Número equivocado', color: 'red', contactoEfectivo: false, estadoTelefono: 'equivocado' },
  fallecido: { texto: 'Fallecido', color: 'magenta', contactoEfectivo: false }
};

export const LISTA_RESULTADOS = (Object.keys(RESULTADOS) as ResultadoLlamada[]).map(value => ({ value, ...RESULTADOS[value] }));

// Para el formulario: primero lo que pasa cuando contestan, luego cuando no.
export const GRUPOS_RESULTADO: { titulo: string; resultados: ResultadoLlamada[] }[] = [
  {
    titulo: 'Hubo contacto',
    resultados: ['contactado_titular', 'contactado_codeudor', 'contactado_tercero', 'promesa_pago', 'ya_pago', 'se_niega', 'volver_llamar']
  },
  { titulo: 'Sin contacto', resultados: ['no_contesta', 'apagado', 'numero_equivocado', 'fallecido'] }
];

export interface PromesaPago {
  fecha: string; // "yyyy-MM-dd"
  monto: number;
}

export interface GestionAlianza {
  id?: string;
  operacion: string;
  identificacion: string;
  nombre: string;
  resultado: ResultadoLlamada;
  telefono?: string;
  observacion: string;
  // Estado del caso completo (ej. NEGOCIACIÓN → ACUERDO DE PAGO); se
  // precarga con la última y se cambia solo si avanzó.
  observacionGeneral?: string;
  promesa?: PromesaPago;
  proximaLlamada?: string; // "yyyy-MM-dd"
  recordatorioIds?: string[];
  realizadoPor: { uid: string; nombre: string };
  fecha: Date;
  fechaDia: string; // "yyyy-MM-dd" local, para contar por día
  editadoPor?: { uid: string; nombre: string };
  fechaEdicion?: Date;
}

// Resumen que se guarda en la operación para la tabla y los filtros.
export interface UltimaGestion {
  resultado: ResultadoLlamada;
  fecha: Date;
  realizadoPor: string;
  observacionGeneral?: string;
  promesa?: PromesaPago;
}

export interface FormGestion {
  resultado: ResultadoLlamada | null;
  telefono?: string | null;
  observacion: string;
  observacionGeneral?: string;
  promesaFecha?: string | null;
  promesaMonto?: number | null;
  proximaLlamada?: string | null;
}

// La agenda del área solo muestra de lunes a viernes: los recordatorios no
// pueden caer en sábado ni domingo. `iso` = "yyyy-MM-dd" (fecha local).
export function esFinDeSemana(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number);
  const dia = new Date(y, m - 1, d).getDay();
  return dia === 0 || dia === 6;
}

// Fecha válida para un recordatorio: de hoy en adelante y en día hábil.
// Devuelve el motivo si no lo es.
export function errorFechaRecordatorio(iso: string, hoy: string, que: string): string | null {
  if (iso < hoy) return `${que} no puede ser en una fecha pasada.`;
  if (esFinDeSemana(iso)) return `${que} cae en fin de semana: elige de lunes a viernes.`;
  return null;
}

// Devuelve los errores (vacío = se puede guardar). `hoy` = "yyyy-MM-dd".
export function validarGestion(f: FormGestion, hoy: string): string[] {
  const errores: string[] = [];
  if (!f.resultado || !RESULTADOS[f.resultado]) {
    errores.push('Elige el resultado de la llamada.');
    return errores;
  }
  const def = RESULTADOS[f.resultado];
  if (!f.observacion?.trim()) errores.push('Escribe una observación de la gestión.');
  if (def.requiere === 'promesa') {
    if (!f.promesaFecha) errores.push('Indica la fecha de la promesa de pago.');
    else {
      const e = errorFechaRecordatorio(f.promesaFecha, hoy, 'La fecha de la promesa');
      if (e) errores.push(e);
    }
    if (!f.promesaMonto || f.promesaMonto <= 0) errores.push('Indica el monto prometido.');
  }
  if (def.requiere === 'rellamada' && !f.proximaLlamada) errores.push('Indica cuándo volver a llamar.');
  if (f.proximaLlamada) {
    const e = errorFechaRecordatorio(f.proximaLlamada, hoy, 'La próxima llamada');
    if (e) errores.push(e);
  }
  return errores;
}

// Arma la gestión a guardar desde el formulario ya validado (sin campos vacíos:
// Firestore no acepta undefined).
export function armarGestion(
  f: FormGestion,
  op: { operacion: string; identificacion: string; nombre: string },
  realizadoPor: { uid: string; nombre: string },
  ahora: Date
): Omit<GestionAlianza, 'id'> {
  const g: Omit<GestionAlianza, 'id'> = {
    operacion: op.operacion,
    identificacion: op.identificacion,
    nombre: op.nombre,
    resultado: f.resultado!,
    observacion: f.observacion.trim(),
    realizadoPor,
    fecha: ahora,
    fechaDia: fechaIso(ahora)
  };
  if (f.telefono) g.telefono = f.telefono;
  if (f.observacionGeneral?.trim()) g.observacionGeneral = f.observacionGeneral.trim();
  if (RESULTADOS[g.resultado].requiere === 'promesa' && f.promesaFecha && f.promesaMonto) {
    g.promesa = { fecha: f.promesaFecha, monto: Math.round(f.promesaMonto * 100) / 100 };
  }
  if (f.proximaLlamada) g.proximaLlamada = f.proximaLlamada;
  return g;
}

export function ultimaGestionDe(g: Omit<GestionAlianza, 'id'>): UltimaGestion {
  const u: UltimaGestion = { resultado: g.resultado, fecha: g.fecha, realizadoPor: g.realizadoPor.nombre };
  if (g.observacionGeneral) u.observacionGeneral = g.observacionGeneral;
  if (g.promesa) u.promesa = g.promesa;
  return u;
}

// La más reciente de una lista (o null si no hay).
export function masReciente<T extends { fecha: Date }>(lista: T[]): T | null {
  return lista.reduce<T | null>((max, g) => (!max || g.fecha.getTime() > max.fecha.getTime() ? g : max), null);
}

// Última observación general no vacía: con eso se precarga el formulario.
export function ultimaObservacionGeneral(gestiones: Pick<GestionAlianza, 'fecha' | 'observacionGeneral'>[]): string {
  const con = gestiones.filter(g => g.observacionGeneral?.trim());
  return masReciente(con)?.observacionGeneral ?? '';
}

// El número usado toma el estado que indica el resultado. Devuelve null si
// no hay nada que cambiar (para no escribir de gusto).
export function telefonosTrasGestion(
  telefonos: TelefonoContacto[],
  numero: string | null | undefined,
  resultado: ResultadoLlamada
): TelefonoContacto[] | null {
  const estado = RESULTADOS[resultado].estadoTelefono;
  if (!numero || !estado) return null;
  const actual = telefonos.find(t => t.numero === numero);
  if (!actual || actual.estado === estado) return null;
  return telefonos.map(t => (t.numero === numero ? { ...t, estado } : t));
}

// Cada quien corrige o borra lo suyo el mismo día; el admin, todo.
export function puedeModificar(
  g: Pick<GestionAlianza, 'realizadoPor' | 'fechaDia'>,
  uid: string,
  esAdmin: boolean,
  hoy: string
): boolean {
  return esAdmin || (g.realizadoPor.uid === uid && g.fechaDia === hoy);
}

// Recordatorios abiertos que ya tocan (vencidos o de hoy). `fin` = fin de hoy.
export function tocaHoy(fechaLimite: Date, finDeHoy: Date): boolean {
  return fechaLimite.getTime() <= finDeHoy.getTime();
}

export interface ResumenDia {
  gestiones: number;
  contactosEfectivos: number;
  promesas: number;
  montoPrometido: number;
}

export function resumirDia(gestiones: Pick<GestionAlianza, 'resultado' | 'promesa'>[]): ResumenDia {
  const r: ResumenDia = { gestiones: gestiones.length, contactosEfectivos: 0, promesas: 0, montoPrometido: 0 };
  for (const g of gestiones) {
    if (RESULTADOS[g.resultado]?.contactoEfectivo) r.contactosEfectivos++;
    if (g.promesa) { r.promesas++; r.montoPrometido += g.promesa.monto; }
  }
  r.montoPrometido = Math.round(r.montoPrometido * 100) / 100;
  return r;
}
