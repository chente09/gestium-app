import { Injectable } from '@angular/core';
import { Firestore, UpdateData, addDoc, collection, collectionData, deleteDoc, deleteField, doc, getDocs, query, updateDoc, where, writeBatch } from '@angular/fire/firestore';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

import { RegistersService } from '../registers/registers.service';
import { UsersService } from '../users/users.service';
import {
  EntradaSolicitud,
  SolicitudComprobante,
  esDuplicada,
  normalizarSucursal,
  validarSolicitud
} from './comprobantes.util';

export const COLECCION_COMPROBANTES = 'solicitudes_comprobante';

// Firestore devuelve Timestamps; la app trabaja con Date.
function aSolicitud(id: string, data: any): SolicitudComprobante {
  const aFecha = (v: any) => (v?.toDate ? v.toDate() : v);
  return { ...data, id, fechaSolicitud: aFecha(data.fechaSolicitud), fechaEnvio: aFecha(data.fechaEnvio) } as SolicitudComprobante;
}

// Cola de solicitudes de comprobante de pago al IESS. Las ve y las arma todo
// el área IESS; el correo lo manda a mano cada abogado desde su cuenta.
@Injectable({
  providedIn: 'root'
})
export class ComprobantesService {
  private collectionName = COLECCION_COMPROBANTES;

  constructor(
    private firestore: Firestore,
    private registersService: RegistersService,
    private usersService: UsersService
  ) { }

  private quien(): { uid: string; nombre: string } {
    const user = this.usersService.getCurrentUser();
    const register = this.registersService.getCurrentRegister();
    if (!user || !register) throw new Error('🔒 Usuario no autenticado');
    return { uid: user.uid, nombre: register.displayName || user.email || 'Usuario' };
  }

  // En tiempo real: si alguien del área agrega una solicitud mientras otro
  // arma el correo, la ve aparecer sola. Un solo where (sin orderBy) para no
  // necesitar índice compuesto; se ordena acá.
  getPendientes(): Observable<SolicitudComprobante[]> {
    const q = query(collection(this.firestore, this.collectionName), where('estado', '==', 'pendiente'));
    return (collectionData(q, { idField: 'id' }) as Observable<any[]>).pipe(
      map(lista => lista.map(s => aSolicitud(s.id, s)).sort((a, b) => a.fechaSolicitud.getTime() - b.fechaSolicitud.getTime()))
    );
  }

  // Historial de una cartera, bajo demanda (no en tiempo real): las ya
  // pedidas al IESS, la más reciente primero.
  async getSolicitadas(cartera: string): Promise<SolicitudComprobante[]> {
    const q = query(
      collection(this.firestore, this.collectionName),
      where('estado', '==', 'solicitado'),
      where('cartera', '==', cartera)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map(d => aSolicitud(d.id, d.data()))
      .sort((a, b) => (b.fechaEnvio?.getTime() ?? 0) - (a.fechaEnvio?.getTime() ?? 0));
  }

  // `pendientes` son las que ya hay en la cola: si la misma petición ya está,
  // no se crea otra y se devuelve null.
  async crear(
    datos: EntradaSolicitud & {
      coactivadoId: string;
      coactivadoNombre: string;
      cartera: string;
      gestionId?: string;
    },
    pendientes: SolicitudComprobante[]
  ): Promise<string | null> {
    const error = validarSolicitud(datos);
    if (error) throw new Error(error);
    if (esDuplicada(datos, pendientes)) return null;

    const solicitud: Omit<SolicitudComprobante, 'id'> = {
      coactivadoId: datos.coactivadoId,
      coactivadoNombre: datos.coactivadoNombre.trim(),
      cartera: datos.cartera,
      tituloNumero: datos.tituloNumero.trim(),
      sucursal: normalizarSucursal(datos.sucursal),
      tipo: datos.tipo,
      estado: 'pendiente',
      solicitadoPor: this.quien(),
      fechaSolicitud: new Date()
    };
    if (datos.tipo === 'abono_monto') solicitud.monto = Number(datos.monto);
    if (datos.gestionId) solicitud.gestionId = datos.gestionId;

    const docRef = await addDoc(collection(this.firestore, this.collectionName), solicitud);
    return docRef.id;
  }

  // Solo mientras sigue pendiente (las reglas de Firestore lo exigen).
  async corregir(id: string, cambios: EntradaSolicitud): Promise<void> {
    const error = validarSolicitud(cambios);
    if (error) throw new Error(error);

    const campos: UpdateData<SolicitudComprobante> = {
      sucursal: normalizarSucursal(cambios.sucursal),
      tipo: cambios.tipo,
      monto: cambios.tipo === 'abono_monto' ? Number(cambios.monto) : deleteField()
    };
    await updateDoc(doc(this.firestore, `${this.collectionName}/${id}`), campos);
  }

  async quitar(id: string): Promise<void> {
    await deleteDoc(doc(this.firestore, `${this.collectionName}/${id}`));
  }

  // Marca el lote como ya pedido al IESS: deja de salir en la cola. Un solo
  // batch (máx. 500 operaciones): una cartera no se acerca a ese tope en un día.
  async marcarSolicitadas(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const enviadoPor = this.quien();
    const fechaEnvio = new Date();
    const lote = writeBatch(this.firestore);
    for (const id of ids) {
      lote.update(doc(this.firestore, `${this.collectionName}/${id}`), { estado: 'solicitado', enviadoPor, fechaEnvio });
    }
    await lote.commit();
  }
}
