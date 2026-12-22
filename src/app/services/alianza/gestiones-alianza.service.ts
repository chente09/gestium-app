import { Injectable } from '@angular/core';
import {
  Firestore,
  addDoc,
  collection,
  collectionData,
  deleteDoc,
  doc,
  getDocs,
  query,
  updateDoc,
  where
} from '@angular/fire/firestore';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

import { AreaActivitiesService, AreaActivity } from '../areaActivities/area-activities.service';
import { AlianzaService, COLECCION_OPERACIONES } from './alianza.service';
import { AREA_ALIANZA, TelefonoContacto, fechaCorta, fechaIso, moneda } from './operaciones.util';
import {
  GestionAlianza,
  RESULTADOS,
  masReciente,
  telefonosTrasGestion,
  ultimaGestionDe
} from './gestiones.util';

export const COLECCION_GESTIONES = 'alianza_gestiones';

const aFecha = (v: any) => (v?.toDate ? v.toDate() : v);

// Mediodía: un desfase de zona horaria no mueve el recordatorio de día.
function mediodia(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

// Gestiones de llamada de Alianza del Valle y sus recordatorios en la agenda
// del área. Solo I/O: las reglas están en gestiones.util.ts.
@Injectable({
  providedIn: 'root'
})
export class GestionesAlianzaService {
  constructor(
    private firestore: Firestore,
    private alianzaService: AlianzaService,
    private areaActivitiesService: AreaActivitiesService
  ) { }

  // Historial de la operación en tiempo real (más reciente primero).
  getGestiones(operacion: string): Observable<GestionAlianza[]> {
    const q = query(collection(this.firestore, COLECCION_GESTIONES), where('operacion', '==', operacion));
    return (collectionData(q, { idField: 'id' }) as Observable<any[]>).pipe(
      map(lista => lista
        .map(g => ({ ...g, fecha: aFecha(g.fecha), fechaEdicion: aFecha(g.fechaEdicion) }) as GestionAlianza)
        .sort((a, b) => b.fecha.getTime() - a.fecha.getTime()))
    );
  }

  // Gestiones de una persona en un día (contador del operador).
  getMisGestionesDelDia(uid: string, dia: string): Observable<GestionAlianza[]> {
    const q = query(
      collection(this.firestore, COLECCION_GESTIONES),
      where('realizadoPor.uid', '==', uid),
      where('fechaDia', '==', dia)
    );
    return (collectionData(q, { idField: 'id' }) as Observable<any[]>).pipe(
      map(lista => lista.map(g => ({ ...g, fecha: aFecha(g.fecha) }) as GestionAlianza))
    );
  }

  // Todas las gestiones de un período, en vivo (reporte). Una gestión = una
  // lectura: la pantalla limita el largo del rango.
  getGestionesPorRango(desde: string, hasta: string): Observable<GestionAlianza[]> {
    const q = query(
      collection(this.firestore, COLECCION_GESTIONES),
      where('fechaDia', '>=', desde),
      where('fechaDia', '<=', hasta)
    );
    return (collectionData(q, { idField: 'id' }) as Observable<any[]>).pipe(
      map(lista => lista.map(g => ({ ...g, fecha: aFecha(g.fecha) }) as GestionAlianza))
    );
  }

  // Guarda la gestión, crea sus recordatorios, marca el teléfono usado y
  // deja el resumen en la operación. Lo único que no puede fallar es la
  // gestión: lo demás se avisa en `avisos` sin perderla.
  async registrar(
    g: Omit<GestionAlianza, 'id'>,
    telefonosDelNumero: { identificacion: string; nombre: string; telefonos: TelefonoContacto[] } | null
  ): Promise<{ id: string; avisos: string[] }> {
    const ref = await addDoc(collection(this.firestore, COLECCION_GESTIONES), g);
    const avisos: string[] = [];

    const recordatorioIds: string[] = [];
    const crear = async (iso: string, titulo: string, descripcion: string) => {
      try {
        recordatorioIds.push(await this.areaActivitiesService.createActivity({
          titulo: titulo.slice(0, 100),
          descripcion: descripcion.slice(0, 500),
          fechaLimite: mediodia(iso),
          estado: 'pendiente',
          prioridad: 'media',
          responsable: g.realizadoPor.uid,
          responsableNombre: g.realizadoPor.nombre,
          etiquetas: ['alianza'],
          operacionId: g.operacion,
          operacionNombre: g.nombre,
          gestionId: ref.id
        }, AREA_ALIANZA));
      } catch (e) {
        console.error('Error creando recordatorio:', e);
        avisos.push(`No se pudo crear el recordatorio del ${fechaCorta(iso)}.`);
      }
    };
    if (g.promesa) {
      await crear(g.promesa.fecha, `Promesa de pago: ${g.nombre}`,
        `Verificar el pago prometido de ${moneda(g.promesa.monto)} · Operación ${g.operacion}`);
    }
    if (g.proximaLlamada) {
      await crear(g.proximaLlamada, `Llamar: ${g.nombre}`, `${RESULTADOS[g.resultado].texto}: ${g.observacion}`);
    }
    if (recordatorioIds.length) {
      try { await updateDoc(ref, { recordatorioIds }); } catch (e) { console.error(e); }
    }

    if (telefonosDelNumero) {
      const nuevos = telefonosTrasGestion(telefonosDelNumero.telefonos, g.telefono, g.resultado);
      if (nuevos) {
        try {
          await this.alianzaService.guardarTelefonos(telefonosDelNumero.identificacion, telefonosDelNumero.nombre, nuevos);
        } catch (e) {
          console.error('Error actualizando el teléfono:', e);
          avisos.push('No se pudo actualizar el estado del teléfono.');
        }
      }
    }

    try {
      await updateDoc(doc(this.firestore, `${COLECCION_OPERACIONES}/${g.operacion}`), { ultimaGestion: ultimaGestionDe(g) });
    } catch (e) {
      console.error('Error guardando la última gestión en la operación:', e);
      avisos.push('La gestión se guardó, pero no se actualizó el resumen de la operación.');
    }
    return { id: ref.id, avisos };
  }

  // Corrección de texto (mismo día para el autor; admin siempre).
  async corregir(id: string, cambios: { observacion: string; observacionGeneral: string }, operacion: string): Promise<void> {
    const editadoPor = this.alianzaService.quien();
    await updateDoc(doc(this.firestore, `${COLECCION_GESTIONES}/${id}`), {
      observacion: cambios.observacion.trim(),
      observacionGeneral: cambios.observacionGeneral.trim(),
      editadoPor,
      fechaEdicion: new Date()
    });
    await this.recalcularUltima(operacion);
  }

  // Borra la gestión y sus recordatorios abiertos, y recalcula el resumen.
  async eliminar(g: GestionAlianza): Promise<void> {
    for (const id of g.recordatorioIds ?? []) {
      try { await this.areaActivitiesService.deleteActivity(id); } catch (e) { console.error('Error borrando recordatorio:', e); }
    }
    await deleteDoc(doc(this.firestore, `${COLECCION_GESTIONES}/${g.id}`));
    await this.recalcularUltima(g.operacion);
  }

  private async recalcularUltima(operacion: string): Promise<void> {
    const snap = await getDocs(query(collection(this.firestore, COLECCION_GESTIONES), where('operacion', '==', operacion)));
    const ultima = masReciente(snap.docs.map(d => ({ ...(d.data() as GestionAlianza), fecha: aFecha(d.data()['fecha']) })));
    await updateDoc(doc(this.firestore, `${COLECCION_OPERACIONES}/${operacion}`), {
      ultimaGestion: ultima ? ultimaGestionDe(ultima) : null
    });
  }

  // ----- Recordatorios (agenda del área alianza-del-valle)
  getRecordatoriosDeOperacion(operacion: string): Observable<AreaActivity[]> {
    const q = query(
      collection(this.firestore, 'area_activities'),
      where('area', '==', AREA_ALIANZA),
      where('operacionId', '==', operacion)
    );
    return (collectionData(q, { idField: 'id' }) as Observable<any[]>).pipe(
      map(lista => lista
        .map(a => ({ ...a, fechaLimite: aFecha(a.fechaLimite) }) as AreaActivity)
        .filter(a => a.estado !== 'completada')
        .sort((a, b) => a.fechaLimite.getTime() - b.fechaLimite.getTime()))
    );
  }

  getMisPendientes(uid: string): Observable<AreaActivity[]> {
    return this.areaActivitiesService.getPendientesDeResponsable(AREA_ALIANZA, uid).pipe(
      map(lista => lista.filter(a => !!a.operacionId).sort((a, b) => a.fechaLimite.getTime() - b.fechaLimite.getTime()))
    );
  }

  async completarRecordatorio(id: string): Promise<void> {
    await updateDoc(doc(this.firestore, `area_activities/${id}`), { estado: 'completada', fechaCompletada: new Date() });
  }

  async reprogramarRecordatorio(id: string, iso: string): Promise<void> {
    await updateDoc(doc(this.firestore, `area_activities/${id}`), { fechaLimite: mediodia(iso) });
  }

  hoy(): string {
    return fechaIso(new Date());
  }
}
