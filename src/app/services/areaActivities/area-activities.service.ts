import { Injectable } from '@angular/core';
import { Firestore, addDoc, collection, collectionData, doc, updateDoc, deleteDoc, getDocs, query, where, orderBy } from '@angular/fire/firestore';
import { from, Observable, of, throwError } from 'rxjs';
import { map, catchError, switchMap } from 'rxjs/operators';
import { RegistersService } from '../registers/registers.service';
import { UsersService } from '../users/users.service';
import { borrarEnLotes } from '../firestore-utils/batch-delete';

export interface AreaActivity {
  id?: string;
  titulo: string;
  descripcion?: string;
  fechaLimite: Date | any;
  fechaCreacion: Date | any;
  estado: 'pendiente' | 'en_progreso' | 'completada' | 'pospuesta';
  area: string;
  responsable: string;
  responsableNombre: string;
  creadoPor: string;
  creadoPorNombre: string;
  prioridad: 'baja' | 'media' | 'alta';
  notas?: string;
  fechaCompletada?: Date | any;
  etiquetas?: string[];
  // Recordatorios creados desde la Bitácora de Gestiones del IESS: ligan la
  // actividad con su coactivado (cédula) y con la gestión que la originó.
  coactivadoId?: string;
  coactivadoNombre?: string;
  gestionId?: string;
  // Recordatorios de la cobranza de Alianza del Valle: ligan la actividad con
  // la operación de crédito (gestionId apunta a alianza_gestiones).
  operacionId?: string;
  operacionNombre?: string;
}

@Injectable({
  providedIn: 'root'
})
export class AreaActivitiesService {
  private collectionName = 'area_activities';

  constructor(
    private firestore: Firestore,
    private registersService: RegistersService,
    private usersService: UsersService
  ) { }

  // ============================================
  // 🔒 VALIDACIONES DE SEGURIDAD
  // ============================================

  /**
   * 🔐 Valida que el usuario tenga permiso para acceder al área solicitada
   */
  private async validateAreaAccess(areaSlug: string): Promise<boolean> {
    const currentRegister = this.registersService.getCurrentRegister();
    
    if (!currentRegister) {
      throw new Error('🔒 Usuario no autenticado. Por favor, inicie sesión.');
    }

    if (!currentRegister.activo) {
      throw new Error('🔒 Usuario desactivado. Contacte al administrador.');
    }

    // ✅ Admin y coordinador pueden acceder a cualquier área
    if (this.registersService.hasFullAccess()) {
      return true; // Permitir
    }

    // ✅ Verificar que el usuario tenga área asignada
    if (!currentRegister.areaAsignada || currentRegister.areaAsignada === 'sin_asignar') {
      throw new Error('⛔ No tiene un área asignada. Contacte al administrador.');
    }

    // ✅ CAMBIO 2: Usar la función asíncrona que consulta la BD
    const userAreaSlug = await this.getAreaSlugByName(currentRegister.areaAsignada);

    // ✅ VALIDACIÓN CRÍTICA: Verificar que coincidan
    if (userAreaSlug !== areaSlug) {
      console.error('🚨 INTENTO DE ACCESO NO AUTORIZADO:');
      console.error('   Usuario:', currentRegister.email);
      console.error('   Área del usuario:', currentRegister.areaAsignada, '→', userAreaSlug);
      console.error('   Área solicitada:', areaSlug);
      
      throw new Error('🚫 ACCESO DENEGADO: No tiene permisos para ver actividades de esta área.');
    }

    return true; // ✅ Acceso permitido
  }



  /**
   * 🔐 Valida que el usuario pueda modificar una actividad
   */
  private async validateModificationPermission(activityId: string): Promise<boolean> {
    const currentRegister = this.registersService.getCurrentRegister();
    const user = this.usersService.getCurrentUser();
    
    if (!currentRegister || !user) {
      throw new Error('🔒 Usuario no autenticado');
    }

    // ✅ Admin y coordinador pueden modificar todo
    if (this.registersService.hasFullAccess()) {
      return true;
    }

    // ✅ Para otros usuarios, se valida en el servidor
    // Firebase Security Rules validará que sea el creador
    return true;
  }

  // ============================================
  // ➕ CREAR ACTIVIDAD (con validación)
  // ============================================
  // `areaSlugOverride`: para actividades que deben quedar en un área concreta
  // sin importar el área de quien las crea (ej. recordatorios del IESS
  // creados por un admin de otra área). Las reglas de Firestore siguen
  // exigiendo que sea admin/coordinador o de esa misma área.
  async createActivity(
    activityData: Omit<AreaActivity, 'id' | 'fechaCreacion' | 'creadoPor' | 'creadoPorNombre' | 'area'>,
    areaSlugOverride?: string
  ): Promise<string> {
    const user = this.usersService.getCurrentUser();
    if (!user) throw new Error('🔒 Usuario no autenticado');

    const currentRegister = this.registersService.getCurrentRegister();
    if (!currentRegister) throw new Error('🔒 Usuario sin registro');

    let areaSlug = areaSlugOverride;
    if (!areaSlug) {
      const userArea = currentRegister.areaAsignada;
      if (!userArea || userArea === 'sin_asignar') {
        throw new Error('⛔ Usuario sin área asignada');
      }
      areaSlug = await this.getAreaSlugByName(userArea);
    }

    const newActivity: Omit<AreaActivity, 'id'> = {
      ...activityData,
      area: areaSlug,
      fechaCreacion: new Date(),
      creadoPor: user.uid,
      creadoPorNombre: currentRegister.displayName || user.email || 'Usuario'
    };

    try {
      const activitiesRef = collection(this.firestore, this.collectionName);
      const docRef = await addDoc(activitiesRef, newActivity);
      return docRef.id;
    } catch (error: any) {
      console.error('❌ Error creando actividad:', error);
      
      if (error.code === 'permission-denied') {
        throw new Error('🚫 No tiene permisos para crear actividades');
      }
      
      throw error;
    }
  }

  // ============================================
  // 🔧 CONVERTIR NOMBRE A SLUG
  // ============================================
  private async getAreaSlugByName(identifier: string): Promise<string> {
    try {
      const area = await this.registersService.findAreaByIdentifier(identifier);
      return area?.slug || identifier.toLowerCase();
    } catch (error) {
      console.error('Error obteniendo slug del área:', error);
      return identifier.toLowerCase();
    }
  }

  // ============================================
  // 📋 OBTENER ACTIVIDADES (con validación)
  // ============================================
  
  /**
   * 📅 Obtener actividades por área y rango de fechas
   * ⚠️ INCLUYE VALIDACIÓN DE PERMISOS
   */
  getActivitiesByAreaAndDateRange(area: string, startDate: Date, endDate: Date): Observable<AreaActivity[]> {
    
    // ✅ REFACTORIZACIÓN:
    // 1. Convertimos la promesa de validación (que ahora es async) en un Observable
    return from(this.validateAreaAccess(area)).pipe(
      switchMap(hasAccess => {
        // 2. Si la validación (promesa) se resuelve, 'hasAccess' será true
        if (hasAccess) {
          // 3. Ejecutamos la consulta a Firestore (esto es tu código original)
          const activitiesRef = collection(this.firestore, this.collectionName);
          const q = query(
            activitiesRef,
            where('area', '==', area),
            where('fechaLimite', '>=', startDate),
            where('fechaLimite', '<=', endDate),
            orderBy('fechaLimite', 'asc')
          );

          return collectionData(q, { idField: 'id' }).pipe(
            map(activities => activities as AreaActivity[]),
          );
        }
        // Si no tiene acceso (aunque la validación lanzará error antes)
        return of([]); 
      }),
      catchError(error => {
        // 4. Si 'validateAreaAccess' lanza un error (ej. ACCESO DENEGADO),
        // este 'catchError' lo capturará y lo enviará al componente.
        console.error('🚫 Acceso denegado o error:', error.message);
        return throwError(() => error);
      })
    );
  }

  /**
   * 🌐 Actividades de TODAS las áreas en un rango de fechas. Solo
   * admin/coordinador (las reglas de Firestore solo les dejan leer otras
   * áreas a ellos). Un solo campo filtrado: no requiere índice compuesto.
   */
  getAllActivitiesByDateRange(startDate: Date, endDate: Date): Observable<AreaActivity[]> {
    if (!this.registersService.hasFullAccess()) {
      return throwError(() => new Error('🚫 Solo admin o coordinador ven todas las áreas'));
    }
    const q = query(
      collection(this.firestore, this.collectionName),
      where('fechaLimite', '>=', startDate),
      where('fechaLimite', '<=', endDate),
      orderBy('fechaLimite', 'asc')
    );
    return collectionData(q, { idField: 'id' }).pipe(map(activities => activities as AreaActivity[]));
  }

  /**
   * 📋 Obtener actividades del área del usuario actual
   */
  getCurrentUserAreaActivities(): Observable<AreaActivity[]> {
    return new Observable(observer => {
      const currentRegister = this.registersService.getCurrentRegister();

      if (!currentRegister || currentRegister.areaAsignada === 'sin_asignar') {
        observer.next([]);
        return;
      }

      this.getAreaSlugByName(currentRegister.areaAsignada).then(areaSlug => {
        try {
          // 🔒 Validar acceso antes de consultar
          this.validateAreaAccess(areaSlug);
          
          const activitiesRef = collection(this.firestore, this.collectionName);
          const q = query(
            activitiesRef,
            where('area', '==', areaSlug),
            orderBy('fechaLimite', 'asc')
          );

          const activities$ = collectionData(q, { idField: 'id' }) as Observable<AreaActivity[]>;
          activities$.subscribe(
            activities => observer.next(activities),
            error => {
              console.error('❌ Error:', error);
              observer.next([]);
            }
          );
        } catch (error: any) {
          console.error('🚫 Validación fallida:', error.message);
          observer.next([]);
        }
      });
    });
  }

  /**
   * 📅 Obtener actividades de la semana actual (con validación)
   */
  getCurrentWeekActivities(): Observable<AreaActivity[]> {
    return new Observable(observer => {
      const currentRegister = this.registersService.getCurrentRegister();

      if (!currentRegister || currentRegister.areaAsignada === 'sin_asignar') {
        observer.next([]);
        return;
      }

      const now = new Date();
      const startOfWeek = new Date(now.setDate(now.getDate() - now.getDay()));
      const endOfWeek = new Date(now.setDate(now.getDate() - now.getDay() + 6));

      startOfWeek.setHours(0, 0, 0, 0);
      endOfWeek.setHours(23, 59, 59, 999);

      this.getAreaSlugByName(currentRegister.areaAsignada).then(areaSlug => {
        const activities$ = this.getActivitiesByAreaAndDateRange(
          areaSlug,
          startOfWeek,
          endOfWeek
        );
        activities$.subscribe(
          activities => observer.next(activities),
          error => {
            console.error('❌ Error:', error);
            observer.next([]);
          }
        );
      });
    });
  }

  // ============================================
  // ✏️ ACTUALIZAR ACTIVIDAD (con validación)
  // ============================================
  async updateActivity(activityId: string, updates: Partial<AreaActivity>): Promise<void> {
    try {
      await this.validateModificationPermission(activityId);
      
      const docRef = doc(this.firestore, `${this.collectionName}/${activityId}`);

      if (updates.estado === 'completada' && !updates.fechaCompletada) {
        updates.fechaCompletada = new Date();
      }

      await updateDoc(docRef, updates);
      
    } catch (error: any) {
      console.error('❌ Error actualizando actividad:', error);
      
      if (error.code === 'permission-denied') {
        throw new Error('🚫 No tiene permisos para actualizar esta actividad');
      }
      
      throw error;
    }
  }

  // ============================================
  // 🗑️ ELIMINAR ACTIVIDAD (con validación)
  // ============================================
  async deleteActivity(activityId: string): Promise<void> {
    try {
      await this.validateModificationPermission(activityId);
      
      const docRef = doc(this.firestore, `${this.collectionName}/${activityId}`);
      await deleteDoc(docRef);
      
    } catch (error: any) {
      console.error('❌ Error eliminando actividad:', error);
      
      if (error.code === 'permission-denied') {
        throw new Error('🚫 No tiene permisos para eliminar esta actividad. Solo el creador puede eliminarla.');
      }
      
      throw error;
    }
  }

  // ============================================
  // 📅 MÉTODOS AUXILIARES (sin cambios)
  // ============================================
  
  // Actividades del área ligadas a un coactivado (recordatorios de la
  // Bitácora de Gestiones). Solo igualdades (sin orderBy ni rangos) → no
  // requiere índice compuesto; se ordena en el cliente. El where de `area`
  // es obligatorio: sin él las reglas de Firestore rechazan la consulta.
  getActivitiesByCoactivado(area: string, coactivadoId: string): Observable<AreaActivity[]> {
    const ref = collection(this.firestore, this.collectionName);
    const q = query(ref, where('area', '==', area), where('coactivadoId', '==', coactivadoId));

    return (collectionData(q, { idField: 'id' }) as Observable<AreaActivity[]>).pipe(
      map(lista =>
        lista
          .map(a => ({ ...a, fechaLimite: a.fechaLimite?.toDate ? a.fechaLimite.toDate() : a.fechaLimite }))
          .sort((a, b) => new Date(a.fechaLimite).getTime() - new Date(b.fechaLimite).getTime())
      )
    );
  }

  // Actividades abiertas del área asignadas a una persona (en tiempo real):
  // alimenta "Mis pendientes" de la Bitácora. Solo igualdades (el `in` de
  // estado deja fuera las completadas, que con el tiempo son la mayoría y se
  // leerían todas en cada visita) → sin índice compuesto. El where de `area`
  // es obligatorio por las reglas de Firestore. Se ordena en el cliente.
  getPendientesDeResponsable(area: string, uid: string): Observable<AreaActivity[]> {
    const ref = collection(this.firestore, this.collectionName);
    const q = query(
      ref,
      where('area', '==', area),
      where('responsable', '==', uid),
      where('estado', 'in', ['pendiente', 'en_progreso', 'pospuesta'])
    );

    return (collectionData(q, { idField: 'id' }) as Observable<AreaActivity[]>).pipe(
      map(lista => lista.map(a => ({ ...a, fechaLimite: a.fechaLimite?.toDate ? a.fechaLimite.toDate() : a.fechaLimite })))
    );
  }

  // Igual que el anterior pero para TODA el área, sin filtrar por persona: lo usa el admin para
  // no perder de vista los recordatorios de quien ya no está en el equipo (las
  // reglas dejan al admin leer toda el área).
  getPendientesDeArea(area: string): Observable<AreaActivity[]> {
    const ref = collection(this.firestore, this.collectionName);
    const q = query(ref, where('area', '==', area), where('estado', 'in', ['pendiente', 'en_progreso', 'pospuesta']));

    return (collectionData(q, { idField: 'id' }) as Observable<AreaActivity[]>).pipe(
      map(lista => lista.map(a => ({ ...a, fechaLimite: a.fechaLimite?.toDate ? a.fechaLimite.toDate() : a.fechaLimite })))
    );
  }

  // Borra TODAS las actividades ligadas a un coactivado (abiertas y ya
  // completadas). Solo tiene sentido al eliminar el coactivado — las reglas
  // de Firestore ya limitan el delete a su creador o admin/coordinador.
  async deleteActivitiesByCoactivado(area: string, coactivadoId: string): Promise<void> {
    const ref = collection(this.firestore, this.collectionName);
    const snap = await getDocs(query(ref, where('area', '==', area), where('coactivadoId', '==', coactivadoId)));
    await borrarEnLotes(this.firestore, snap.docs.map(d => d.ref));
  }

  // Borra las actividades creadas a partir de UNA gestión (su recordatorio).
  async deleteActivitiesByGestion(area: string, gestionId: string): Promise<void> {
    const ref = collection(this.firestore, this.collectionName);
    const snap = await getDocs(query(ref, where('area', '==', area), where('gestionId', '==', gestionId)));
    await borrarEnLotes(this.firestore, snap.docs.map(d => d.ref));
  }

  async postponeActivity(activityId: string, newDate: Date): Promise<void> {
    await this.updateActivity(activityId, {
      fechaLimite: newDate,
      estado: 'pospuesta'
    });
  }

  async completeActivity(activityId: string, notas?: string): Promise<void> {
    const updates: Partial<AreaActivity> = {
      estado: 'completada',
      fechaCompletada: new Date()
    };

    if (notas) {
      updates.notas = notas;
    }

    await this.updateActivity(activityId, updates);
  }

  async changeActivityStatus(activityId: string, newStatus: AreaActivity['estado']): Promise<void> {
    await this.updateActivity(activityId, { estado: newStatus });
  }

  async assignResponsible(activityId: string, responsableUid: string, responsableNombre: string): Promise<void> {
    await this.updateActivity(activityId, {
      responsable: responsableUid,
      responsableNombre: responsableNombre
    });
  }

  async getAreaStatistics(area: string): Promise<{
    total: number;
    pendientes: number;
    enProgreso: number;
    completadas: number;
    pospuestas: number;
  }> {
    return {
      total: 0,
      pendientes: 0,
      enProgreso: 0,
      completadas: 0,
      pospuestas: 0
    };
  }

  getActivitiesByTag(tag: string): Observable<AreaActivity[]> {
    return new Observable(observer => {
      const currentRegister = this.registersService.getCurrentRegister();

      if (!currentRegister || currentRegister.areaAsignada === 'sin_asignar') {
        observer.next([]);
        return;
      }

      this.getAreaSlugByName(currentRegister.areaAsignada).then(areaSlug => {
        try {
          this.validateAreaAccess(areaSlug);
          
          const activitiesRef = collection(this.firestore, this.collectionName);
          const q = query(
            activitiesRef,
            where('area', '==', areaSlug),
            where('etiquetas', 'array-contains', tag)
          );

          const activities$ = collectionData(q, { idField: 'id' }) as Observable<AreaActivity[]>;
          activities$.subscribe(activities => observer.next(activities));
        } catch (error: any) {
          console.error('🚫 Acceso denegado:', error.message);
          observer.next([]);
        }
      });
    });
  }

  getActivitiesByPriority(priority: 'baja' | 'media' | 'alta'): Observable<AreaActivity[]> {
    return new Observable(observer => {
      const currentRegister = this.registersService.getCurrentRegister();

      if (!currentRegister || currentRegister.areaAsignada === 'sin_asignar') {
        observer.next([]);
        return;
      }

      this.getAreaSlugByName(currentRegister.areaAsignada).then(areaSlug => {
        try {
          this.validateAreaAccess(areaSlug);
          
          const activitiesRef = collection(this.firestore, this.collectionName);
          const q = query(
            activitiesRef,
            where('area', '==', areaSlug),
            where('prioridad', '==', priority),
            orderBy('fechaLimite', 'asc')
          );

          const activities$ = collectionData(q, { idField: 'id' }) as Observable<AreaActivity[]>;
          activities$.subscribe(activities => observer.next(activities));
        } catch (error: any) {
          console.error('🚫 Acceso denegado:', error.message);
          observer.next([]);
        }
      });
    });
  }
}