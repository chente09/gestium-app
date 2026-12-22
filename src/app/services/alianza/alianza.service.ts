import { Injectable } from '@angular/core';
import { Firestore, addDoc, collection, deleteField, doc, docData, getDoc, getDocs, setDoc, updateDoc } from '@angular/fire/firestore';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

import { RegistersService } from '../registers/registers.service';
import { UsersService } from '../users/users.service';
import { EscrituraLote, escribirEnLotes } from '../firestore-utils/batch-delete';
import {
  ContactoAlianza,
  ExistenteResumen,
  OperacionGuardada,
  PlanCarga,
  ProcesoJudicial,
  TelefonoContacto,
  armarProceso,
  datosOperacion,
  errorNumeroProceso
} from './operaciones.util';

export const COLECCION_OPERACIONES = 'alianza_operaciones';
export const COLECCION_CONTACTOS = 'alianza_contactos';
export const COLECCION_CARGAS = 'alianza_cargas';

export interface CargaAlianza {
  id?: string;
  fechaCorte: string;
  archivo: string;
  nuevas: number;
  actualizadas: number;
  archivadasQueVolvieron: number;
  ausentes: number;
  invalidas: number;
  totalAtrasado: number;
  cargadoPor: { uid: string; nombre: string };
  fecha: Date;
}

const aFecha = (v: any) => (v?.toDate ? v.toDate() : v);

// Cobranza de Alianza del Valle: solo I/O de Firestore. Toda la lógica está
// en operaciones.util.ts. Independiente del módulo IESS.
@Injectable({
  providedIn: 'root'
})
export class AlianzaService {
  constructor(
    private firestore: Firestore,
    private registersService: RegistersService,
    private usersService: UsersService
  ) { }

  quien(): { uid: string; nombre: string } {
    const user = this.usersService.getCurrentUser();
    const register = this.registersService.getCurrentRegister();
    if (!user || !register) throw new Error('🔒 Usuario no autenticado');
    return { uid: user.uid, nombre: register.displayName || user.email || 'Usuario' };
  }

  // La cartera completa (cientos de operaciones): se lee una vez al abrir la
  // pantalla y se filtra en el cliente; tiene su propio "Actualizar".
  async getOperaciones(): Promise<OperacionGuardada[]> {
    const snap = await getDocs(collection(this.firestore, COLECCION_OPERACIONES));
    return snap.docs.map(d => this.leerOperacion(d.data()));
  }

  // Una sola operación (tras registrar una gestión, sin releer la cartera).
  async getOperacion(operacion: string): Promise<OperacionGuardada | null> {
    const snap = await getDoc(doc(this.firestore, `${COLECCION_OPERACIONES}/${operacion}`));
    return snap.exists() ? this.leerOperacion(snap.data()) : null;
  }

  private leerOperacion(data: any): OperacionGuardada {
    const o = data as OperacionGuardada;
    return {
      ...o,
      fechaArchivo: aFecha(o.fechaArchivo),
      ultimaGestion: o.ultimaGestion ? { ...o.ultimaGestion, fecha: aFecha(o.ultimaGestion.fecha) } : null,
      procesoJudicial: o.procesoJudicial ? { ...o.procesoJudicial, fecha: aFecha(o.procesoJudicial.fecha) } : null
    };
  }

  // Proceso judicial de la operación (el número que se consulta en la Función
  // Judicial). Cualquiera del área puede registrarlo o corregirlo; queda quién
  // y cuándo. La carga del corte no toca este campo.
  async guardarProceso(operacion: string, numero: string, observacion?: string): Promise<ProcesoJudicial> {
    const error = errorNumeroProceso(numero);
    if (error) throw new Error(error);
    const proceso = armarProceso(numero, observacion, this.quien());
    await updateDoc(doc(this.firestore, `${COLECCION_OPERACIONES}/${operacion}`), { procesoJudicial: proceso });
    return proceso;
  }

  async quitarProceso(operacion: string): Promise<void> {
    await updateDoc(doc(this.firestore, `${COLECCION_OPERACIONES}/${operacion}`), { procesoJudicial: deleteField() });
  }

  existentesDe(ops: OperacionGuardada[]): ExistenteResumen[] {
    return ops.map(o => ({
      operacion: o.operacion,
      estadoGestion: o.estadoGestion,
      fechaCorte: o.fechaCorte,
      totalAtrasado: o.totalAtrasado,
      ausenteDesdeCorte: o.ausenteDesdeCorte,
      nombre: o.nombre,
      identificacion: o.identificacion
    }));
  }

  // Aplica el plan en lotes y deja constancia de la carga. Solo admin (las
  // reglas de Firestore lo exigen).
  async aplicarCarga(plan: PlanCarga, meta: { fechaCorte: string; archivo: string; invalidas: number }): Promise<string> {
    const cargadoPor = this.quien();
    const cargaRef = doc(collection(this.firestore, COLECCION_CARGAS));
    const ref = (op: string) => doc(this.firestore, `${COLECCION_OPERACIONES}/${op}`);

    const escrituras: EscrituraLote[] = [
      ...plan.nuevas.map(op => ({
        ref: ref(op.operacion),
        data: { ...datosOperacion({ ...op, fechaCorte: op.fechaCorte || meta.fechaCorte }, cargaRef.id), estadoGestion: 'activa' },
        tipo: 'set' as const
      })),
      ...[...plan.actualizadas, ...plan.archivadasQueVolvieron].map(a => ({
        ref: ref(a.nueva.operacion),
        // estadoGestion no se toca: una archivada que vuelve sigue archivada.
        data: { ...datosOperacion({ ...a.nueva, fechaCorte: a.nueva.fechaCorte || meta.fechaCorte }, cargaRef.id), ausenteDesdeCorte: deleteField() },
        tipo: 'update' as const
      })),
      ...plan.ausentes
        .filter(a => !a.ausenteDesdeCorte)
        .map(a => ({ ref: ref(a.operacion), data: { ausenteDesdeCorte: meta.fechaCorte }, tipo: 'update' as const }))
    ];

    await escribirEnLotes(this.firestore, escrituras);

    const totalAtrasado = [...plan.nuevas, ...plan.actualizadas.map(a => a.nueva), ...plan.archivadasQueVolvieron.map(a => a.nueva)]
      .reduce((s, o) => s + (o.totalAtrasado || 0), 0);
    const carga: Omit<CargaAlianza, 'id'> = {
      fechaCorte: meta.fechaCorte,
      archivo: meta.archivo,
      nuevas: plan.nuevas.length,
      actualizadas: plan.actualizadas.length,
      archivadasQueVolvieron: plan.archivadasQueVolvieron.length,
      ausentes: plan.ausentes.length,
      invalidas: meta.invalidas,
      totalAtrasado: Math.round(totalAtrasado * 100) / 100,
      cargadoPor,
      fecha: new Date()
    };
    await setDoc(cargaRef, carga);
    return cargaRef.id;
  }

  async getCargas(): Promise<CargaAlianza[]> {
    const snap = await getDocs(collection(this.firestore, COLECCION_CARGAS));
    return snap.docs
      .map(d => ({ ...(d.data() as CargaAlianza), id: d.id, fecha: aFecha(d.data()['fecha']) }))
      .sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
  }

  // Archivar = la cooperativa la retiró o pidió no gestionarla. No se borra:
  // conserva su historial. Solo admin.
  async archivar(operaciones: string[], motivo: string): Promise<void> {
    const archivadoPor = this.quien();
    const fechaArchivo = new Date();
    await escribirEnLotes(this.firestore, operaciones.map(op => ({
      ref: doc(this.firestore, `${COLECCION_OPERACIONES}/${op}`),
      data: { estadoGestion: 'archivada', archivadoPor, fechaArchivo, motivoArchivo: motivo.trim() || 'Sin motivo' },
      tipo: 'update' as const
    })));
  }

  async reactivar(operacion: string): Promise<void> {
    await updateDoc(doc(this.firestore, `${COLECCION_OPERACIONES}/${operacion}`), {
      estadoGestion: 'activa',
      archivadoPor: deleteField(),
      fechaArchivo: deleteField(),
      motivoArchivo: deleteField()
    });
  }

  // ----- Teléfonos (por persona, en tiempo real)
  getContacto(identificacion: string): Observable<ContactoAlianza | null> {
    return docData(doc(this.firestore, `${COLECCION_CONTACTOS}/${identificacion}`)).pipe(
      map((d: any) => d
        ? { ...d, fechaActualizacion: aFecha(d.fechaActualizacion), telefonos: (d.telefonos ?? []).map((t: any) => ({ ...t, fecha: aFecha(t.fecha) })) }
        : null)
    );
  }

  async guardarTelefonos(identificacion: string, nombre: string, telefonos: TelefonoContacto[]): Promise<void> {
    const contacto: ContactoAlianza = {
      identificacion,
      nombre,
      telefonos: telefonos.map(t => {
        const limpio: TelefonoContacto = { numero: t.numero, estado: t.estado, agregadoPor: t.agregadoPor, fecha: t.fecha };
        if (t.nota?.trim()) limpio.nota = t.nota.trim();
        return limpio;
      }),
      actualizadoPor: this.quien(),
      fechaActualizacion: new Date()
    };
    await setDoc(doc(this.firestore, `${COLECCION_CONTACTOS}/${identificacion}`), contacto);
  }
}
