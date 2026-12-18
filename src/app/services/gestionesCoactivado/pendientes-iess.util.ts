import type { AreaActivity } from '../areaActivities/area-activities.service';

// Pendientes de una persona en la bitácora (sin Angular ni Firestore): sus
// recordatorios abiertos, UNA entrada por coactivado. Un mismo coactivado
// puede tener dos recordatorios pero es un solo caso que revisar: la entrada
// lleva la fecha más próxima y cuántos tiene.

export interface PendienteCaso {
  coactivadoId: string;
  coactivadoNombre: string;
  fechaLimite: Date; // la más próxima de sus recordatorios abiertos
  descripcion: string; // lo que hay que hacer, del recordatorio más próximo
  cantidad: number;
  actividadIds: string[];
  // Dueño del recordatorio más próximo; solo se muestra cuando un admin mira
  // los pendientes de otras personas.
  responsableUid?: string;
  responsableNombre?: string;
}

// Qué pendientes ve un admin: los suyos, los de todos o los de una persona
// (su uid). Quien ya no está en el equipo conserva sus recordatorios abiertos,
// y esta vista es la forma de que nadie los pierda de vista.
export const VER_YO = 'yo';
export const VER_TODOS = 'todos';

export function filtrarPorResponsable(actividades: AreaActivity[], ver: string, miUid: string | null): AreaActivity[] {
  if (ver === VER_TODOS) return actividades;
  const uid = ver === VER_YO ? miUid : ver;
  return actividades.filter(a => a.responsable === uid);
}

export interface OpcionResponsable {
  uid: string;
  nombre: string;
  casos: number; // coactivados con algo atrasado o de hoy
}

// Las personas (distintas de mí) con recordatorios abiertos, de más a menos
// casos. `actividades` ya vienen filtradas a atrasadas y de hoy.
export function opcionesResponsables(actividades: AreaActivity[], miUid: string | null): OpcionResponsable[] {
  const porPersona = new Map<string, { nombre: string; casos: Set<string> }>();
  for (const a of actividades) {
    if (!a.responsable || a.responsable === miUid || !a.coactivadoId) continue;
    const p = porPersona.get(a.responsable) ?? { nombre: a.responsableNombre || a.responsable, casos: new Set<string>() };
    p.casos.add(a.coactivadoId);
    porPersona.set(a.responsable, p);
  }
  return [...porPersona.entries()]
    .map(([uid, p]) => ({ uid, nombre: p.nombre, casos: p.casos.size }))
    .sort((a, b) => b.casos - a.casos || a.nombre.localeCompare(b.nombre));
}

const ESTADOS_ABIERTOS: AreaActivity['estado'][] = ['pendiente', 'en_progreso', 'pospuesta'];

function aFecha(valor: any): Date {
  return valor?.toDate ? valor.toDate() : new Date(valor);
}

// "Mis pendientes" es lo que toca HOY: lo atrasado y lo de hoy. Un
// recordatorio puesto para mañana aparece mañana, no antes — si no, la lista
// se llenaría de cosas que todavía no hay que hacer.
export function esVencidaODeHoy(fechaLimite: any, hoy: Date = new Date()): boolean {
  const finDeHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate(), 23, 59, 59, 999);
  return aFecha(fechaLimite) <= finDeHoy;
}

export function soloVencidasYDeHoy(actividades: AreaActivity[], hoy: Date = new Date()): AreaActivity[] {
  return actividades.filter(a => esVencidaODeHoy(a.fechaLimite, hoy));
}

// Milisegundos hasta la próxima medianoche: a esa hora la lista de hoy cambia
// sola, sin esperar a que Firestore mande otra actualización.
export function msHastaMedianoche(ahora: Date = new Date()): number {
  const medianoche = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1, 0, 0, 0, 0);
  return medianoche.getTime() - ahora.getTime();
}

// A qué caso pasar al completar un recordatorio de "Mis pendientes": el que
// queda en su lugar, o el anterior si era el último. undefined = no cambiar de
// caso (la completada no es de mi lista, o ese coactivado todavía tiene otro
// recordatorio abierto); null = ya no queda ninguno. `actividades` son las
// abiertas ANTES de completar.
export function siguientePendienteTras(
  completada: { id?: string; coactivadoId?: string },
  actividades: AreaActivity[]
): PendienteCaso | null | undefined {
  const actuales = agruparPendientesPorCoactivado(actividades);
  const i = actuales.findIndex(p => p.coactivadoId === completada.coactivadoId);
  if (i < 0) return undefined;

  const restantes = agruparPendientesPorCoactivado(actividades.filter(a => a.id !== completada.id));
  if (restantes.some(p => p.coactivadoId === completada.coactivadoId)) return undefined;
  return restantes[i] ?? restantes[i - 1] ?? null;
}

// Ordenados por fecha: los vencidos quedan primero, que es por donde hay que
// empezar. A igual fecha, por nombre, para que el orden sea estable.
export function agruparPendientesPorCoactivado(actividades: AreaActivity[]): PendienteCaso[] {
  const porCoactivado = new Map<string, PendienteCaso>();

  for (const a of actividades) {
    if (!a.coactivadoId || !ESTADOS_ABIERTOS.includes(a.estado)) continue;

    const fecha = aFecha(a.fechaLimite);
    const caso = porCoactivado.get(a.coactivadoId);

    if (!caso) {
      porCoactivado.set(a.coactivadoId, {
        coactivadoId: a.coactivadoId,
        coactivadoNombre: a.coactivadoNombre ?? a.coactivadoId,
        fechaLimite: fecha,
        descripcion: a.descripcion ?? '',
        cantidad: 1,
        actividadIds: a.id ? [a.id] : [],
        responsableUid: a.responsable,
        responsableNombre: a.responsableNombre
      });
      continue;
    }

    caso.cantidad++;
    if (a.id) caso.actividadIds.push(a.id);
    if (fecha < caso.fechaLimite) {
      caso.fechaLimite = fecha;
      caso.descripcion = a.descripcion ?? '';
      caso.responsableUid = a.responsable;
      caso.responsableNombre = a.responsableNombre;
    }
  }

  return [...porCoactivado.values()].sort((a, b) =>
    a.fechaLimite.getTime() - b.fechaLimite.getTime() || a.coactivadoNombre.localeCompare(b.coactivadoNombre)
  );
}
