import { Injectable } from '@angular/core';
import {
  DocumentReference,
  Firestore,
  collection,
  count,
  doc,
  documentId,
  getAggregateFromServer,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  deleteField,
  runTransaction,
  query,
  sum,
  where,
  limit
} from '@angular/fire/firestore';
import { RegistersService } from '../registers/registers.service';
import { UsersService } from '../users/users.service';
import { GestionesCoactivadoService } from '../gestionesCoactivado/gestiones-coactivado.service';
import { COLECCION_GESTIONES } from '../gestionesCoactivado/gestiones-coactivado.service';
import { TitulosCreditoService } from '../titulosCredito/titulos-credito.service';
import { COLECCION_TITULOS } from '../titulosCredito/titulos-credito.service';
import { ESTADO_ANULADO, ESTADO_CONVENIO, TituloCredito } from '../titulosCredito/titulos-credito.util';
import { ConvenioPago, construirConvenios } from '../titulosCredito/convenios-pago.util';
import { borrarEnLotes } from '../firestore-utils/batch-delete';
import {
  COLECCION_COACTIVADOS,
  esCedulaValida,
  normalizarBusqueda,
  normalizarCedula,
  normalizarNombre,
  palabrasBusqueda
} from './coactivados.util';

// Firestore 'in' admite hasta 30 valores por consulta.
const TAM_CHUNK_IN = 30;

function chunks<T>(arr: T[], tam: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += tam) out.push(arr.slice(i, i + tam));
  return out;
}

// Las normalizaciones viven en coactivados.util (puras); se re-exportan acá
// para no tocar a quien ya las importa desde este servicio.
export { esCedulaValida, normalizarBusqueda, normalizarCedula };

// La cédula (o RUC) es el ID del documento: así un mismo coactivado no se
// puede registrar dos veces, aunque dos personas lo creen a la vez.
export interface Coactivado {
  cedula: string;
  nombre: string;
  nombreBusqueda: string; // MAYÚSCULAS sin tildes, para buscar por prefijo
  // Opcional: los coactivados creados antes de esta funcionalidad no lo
  // tienen todavía (se rellena con la migración).
  nombrePalabras?: string[]; // palabras sueltas del nombre, para buscar por una intermedia
  cartera: string;
  // El Excel del IESS no trae esto — se completa a mano cuando se conoce.
  representanteLegal?: string;
  // Cédula del representante legal: va aparte del nombre porque el nombre es lo
  // que sale en el "Estimado:" del aviso por correo.
  representanteCedula?: string;
  telefono?: string;
  correo?: string;
  creadoPor: { uid: string; nombre: string };
  fechaCreacion: Date | any;
}

export interface CoactivadoConEstado extends Coactivado {
  // Si ya tiene alguna gestión registrada (incluye las migradas del Excel).
  tieneGestion: boolean;
  // Si ya tiene al menos una gestión de tipo "Llamada" registrada en la app.
  // El correo masivo del primer acercamiento y las notas migradas del Excel
  // no cuentan: sirve para ver a quién todavía no se le ha llamado.
  tieneLlamada: boolean;
}

// Un título anulado de la cartera, con el nombre de su coactivado: así se
// pueden ver cuáles son (el panel solo los cuenta aparte).
export interface TituloAnulado {
  numero: string;
  coactivadoId: string;
  nombre: string;
  capital: number;
  entregado: boolean;
  guia?: string;
  // Quién y cuándo lo marcó como anulado a mano; sin esto, vino anulado de la matriz.
  marcadoPor?: string;
  fecha?: Date;
}

// Panel de carteras: para decidir por dónde seguir gestionando.
export interface ResumenCartera {
  cartera: string;
  coactivados: number;
  // La asignación completa de la cartera: titulos, entregados, no entregados
  // y capital INCLUYEN los anulados (siguen asignados al abogado y coinciden
  // con la matriz). Los anulados se muestran aparte como "de ellos", y
  // capitalARecuperar es el capital sin los anulados.
  titulos: number;
  titulosEntregados: number;
  titulosNoEntregados: number;
  capital: number;
  capitalARecuperar: number;
  titulosAnulados: number;
  capitalAnulado: number;
  anulados: TituloAnulado[];
  titulosConvenio: number;
  // Coactivados sin ninguna gestión registrada todavía (ni siquiera migrada).
  pendientes: Coactivado[];
  // Coactivados a los que todavía no se les ha registrado una llamada.
  sinLlamada: number;
  // Todos los coactivados de la cartera, pendientes primero — para revisar
  // el resto de casos y decidir por cuál seguir o empezar.
  todos: CoactivadoConEstado[];
}

// Estadística de recuperación de cartera: cuántos títulos ya se cobraron
// (pago_total) o tienen abono, y cuánto dinero real representa.
export interface ResumenRecuperacion {
  cartera: string;
  titulosCancelados: number; // pago_total
  titulosConAbono: number;
  montoCancelado: number; // pago_total
  montoAbonado: number; // abono — lo pagado hasta ahora en títulos que siguen abiertos
  honorarios: number; // total registrado (cobrado + por cobrar) — solo pago_total
  honorariosCobrados: number; // el IESS ya le pagó a la oficina
  honorariosPorCobrar: number;
}

// Un título pagado por el cliente (pago total) cuyo honorario el IESS todavía
// no le ha pagado a la oficina.
export interface TituloHonorarioPorCobrar {
  numero: string;
  guia?: string;
  cartera?: string; // el abogado del título
  montoCancelado: number;
  honorario: number;
  fechaCancelacion?: Date;
  comprobante?: string;
}

// Los títulos pendientes de un coactivado juntos: así se arma la carpeta de
// una vez en vez de buscar título por título.
export interface GrupoHonorarioPorCobrar {
  cedula: string;
  nombre: string;
  titulos: TituloHonorarioPorCobrar[];
  totalMonto: number;
  totalHonorario: number;
}

// Coactivado con títulos cancelados (del Excel o a mano) a los que todavía
// no se les registró el monto/honorario real del pago.
export interface CoactivadoPendienteDeRegistro {
  cedula: string;
  nombre: string;
  titulosSinMonto: number;
}

// Cuántos títulos están cancelados en total (vengan del Excel o de
// "Registrar pago") — separado de ResumenRecuperacion, que solo cuenta lo
// que ya tiene monto/honorario reales. Este resumen sirve para encontrar
// los que faltan por completar.
export interface ResumenCancelados {
  cartera: string;
  totalCancelados: number;
  conMontoRegistrado: number;
  sinMontoRegistrado: number;
  capitalCancelado: number;
  pendientesDeRegistro: CoactivadoPendienteDeRegistro[];
}

@Injectable({
  providedIn: 'root'
})
export class CoactivadosService {
  private collectionName = COLECCION_COACTIVADOS;

  constructor(
    private firestore: Firestore,
    private registersService: RegistersService,
    private usersService: UsersService,
    private gestionesService: GestionesCoactivadoService,
    private titulosService: TitulosCreditoService
  ) { }

  async getByCedula(cedula: string): Promise<Coactivado | null> {
    const ref = doc(this.firestore, `${this.collectionName}/${cedula}`);
    const snap = await getDoc(ref);
    return snap.exists() ? (snap.data() as Coactivado) : null;
  }

  // Para el buscador principal: una guía puede agrupar títulos de varios
  // coactivados (todo un lote de un sorteo) — se devuelven todos los que
  // aparezcan, para que el que busca elija si hay más de uno.
  async getCoactivadosPorGuia(guia: string): Promise<Coactivado[]> {
    const refTit = collection(this.firestore, COLECCION_TITULOS);
    const snapTit = await getDocs(query(refTit, where('guia', '==', guia)));
    const rucs = [...new Set(snapTit.docs.map(d => (d.data() as TituloCredito).coactivadoId))];
    if (rucs.length === 0) return [];

    const refCoact = collection(this.firestore, this.collectionName);
    const snapsCoact = await Promise.all(
      chunks(rucs, TAM_CHUNK_IN).map(grupo => getDocs(query(refCoact, where(documentId(), 'in', grupo))))
    );
    return snapsCoact.flatMap(snap => snap.docs.map(d => d.data() as Coactivado));
  }

  // Combina dos búsquedas: prefijo sobre nombreBusqueda (los nombres van
  // "APELLIDOS NOMBRES", así que esto encuentra por apellido) y coincidencia
  // por palabra completa sobre nombrePalabras (encuentra un nombre de pila en
  // medio, ej. "ANA" en "JIJON PINTO ANA LUISA"). Si se escriben varias
  // palabras, la primera arma la consulta y el resto se exige en el cliente
  // (Firestore no permite dos array-contains en una sola consulta).
  async buscarPorNombre(termino: string): Promise<Coactivado[]> {
    const palabras = palabrasBusqueda(termino);
    if (palabras.length === 0) return [];
    const t = palabras.join(' ');

    const ref = collection(this.firestore, this.collectionName);
    const [porPrefijo, porPalabra] = await Promise.all([
      getDocs(query(ref, where('nombreBusqueda', '>=', t), where('nombreBusqueda', '<=', t + ''), limit(20))),
      getDocs(query(ref, where('nombrePalabras', 'array-contains', palabras[0]), limit(20)))
    ]);

    const porCedula = new Map<string, Coactivado>();
    porPrefijo.docs.forEach(d => porCedula.set(d.id, d.data() as Coactivado));
    porPalabra.docs.forEach(d => {
      if (porCedula.has(d.id)) return;
      const c = d.data() as Coactivado;
      if (palabras.every(p => c.nombrePalabras?.includes(p) ?? c.nombreBusqueda.includes(p))) {
        porCedula.set(d.id, c);
      }
    });

    return [...porCedula.values()];
  }

  // Lanza Error('YA_EXISTE') si esa cédula ya está registrada.
  async crear(data: {
    cedula: string;
    nombre: string;
    cartera: string;
    representanteLegal?: string;
    representanteCedula?: string;
    telefono?: string;
    correo?: string;
  }): Promise<Coactivado> {
    const user = this.usersService.getCurrentUser();
    const register = this.registersService.getCurrentRegister();
    if (!user || !register) throw new Error('🔒 Usuario no autenticado');

    const cedula = normalizarCedula(data.cedula);
    const nombre = normalizarNombre(data.nombre);
    const coactivado: Coactivado = {
      cedula,
      nombre,
      nombreBusqueda: normalizarBusqueda(nombre),
      nombrePalabras: palabrasBusqueda(nombre),
      cartera: data.cartera,
      creadoPor: { uid: user.uid, nombre: register.displayName || user.email || 'Usuario' },
      fechaCreacion: new Date()
    };
    if (data.representanteLegal) coactivado.representanteLegal = data.representanteLegal;
    if (data.representanteCedula) coactivado.representanteCedula = normalizarCedula(data.representanteCedula);
    if (data.telefono) coactivado.telefono = data.telefono;
    if (data.correo) coactivado.correo = data.correo;

    const ref = doc(this.firestore, `${this.collectionName}/${cedula}`);
    await runTransaction(this.firestore, async tx => {
      const snap = await tx.get(ref);
      if (snap.exists()) throw new Error('YA_EXISTE');
      tx.set(ref, coactivado);
    });

    return coactivado;
  }

  // Nombre, cartera, representante legal, teléfono y correo son editables
  // (las reglas de Firestore lo exigen). Un campo de contacto vacío borra el
  // dato guardado (deleteField), no lo deja con texto vacío.
  async actualizar(
    actual: Coactivado,
    cambios: { nombre: string; cartera: string; representanteLegal?: string; representanteCedula?: string; telefono?: string; correo?: string }
  ): Promise<Coactivado> {
    const nombre = normalizarNombre(cambios.nombre);
    const patch: Record<string, any> = {
      nombre,
      nombreBusqueda: normalizarBusqueda(nombre),
      nombrePalabras: palabrasBusqueda(nombre),
      cartera: cambios.cartera
    };
    patch['representanteLegal'] = cambios.representanteLegal ? cambios.representanteLegal.trim() : deleteField();
    const representanteCedula = normalizarCedula(cambios.representanteCedula ?? '');
    patch['representanteCedula'] = representanteCedula ? representanteCedula : deleteField();
    patch['telefono'] = cambios.telefono ? cambios.telefono.trim() : deleteField();
    patch['correo'] = cambios.correo ? cambios.correo.trim() : deleteField();

    const ref = doc(this.firestore, `${this.collectionName}/${actual.cedula}`);
    await updateDoc(ref, patch);
    const { representanteLegal, representanteCedula: _cedulaAnterior, telefono, correo, ...resto } = actual;
    return {
      ...resto,
      nombre,
      nombreBusqueda: normalizarBusqueda(nombre),
      nombrePalabras: palabrasBusqueda(nombre),
      cartera: cambios.cartera,
      ...(cambios.representanteLegal ? { representanteLegal: cambios.representanteLegal.trim() } : {}),
      ...(representanteCedula ? { representanteCedula } : {}),
      ...(cambios.telefono ? { telefono: cambios.telefono.trim() } : {}),
      ...(cambios.correo ? { correo: cambios.correo.trim() } : {})
    };
  }

  // Corrige el RUC equivocado de UN título puntual (error de digitación en
  // el Excel original, no algo que el importador deba adivinar). Si el RUC
  // correcto ya existe como coactivado, el título se cuelga de él; si no,
  // se crea uno nuevo con la razón social dada, en la misma cartera donde
  // ya estaba el título. Solo admin — las reglas de Firestore lo exigen.
  async corregirRucTitulo(
    numero: string,
    rucCorregido: string,
    razonSiEsNuevo?: string
  ): Promise<{ coactivadoCreado: boolean }> {
    const user = this.usersService.getCurrentUser();
    const register = this.registersService.getCurrentRegister();
    if (!user || !register) throw new Error('🔒 Usuario no autenticado');
    const realizadoPor = { uid: user.uid, nombre: register.displayName || user.email || 'Usuario' };

    const ruc = normalizarCedula(rucCorregido);
    if (!esCedulaValida(ruc)) throw new Error('RUC_INVALIDO');

    const tituloRef = doc(this.firestore, `${COLECCION_TITULOS}/${numero}`);
    const coactivadoRef = doc(this.firestore, `${this.collectionName}/${ruc}`);

    let coactivadoCreado = false;
    await runTransaction(this.firestore, async tx => {
      const tituloSnap = await tx.get(tituloRef);
      if (!tituloSnap.exists()) throw new Error('TITULO_NO_EXISTE');

      const coactivadoSnap = await tx.get(coactivadoRef);
      if (!coactivadoSnap.exists()) {
        if (!razonSiEsNuevo) throw new Error('FALTA_RAZON_SOCIAL');
        const nombre = normalizarNombre(razonSiEsNuevo);
        const cartera = (tituloSnap.data() as { cartera?: string }).cartera ?? '';
        tx.set(coactivadoRef, {
          cedula: ruc,
          nombre,
          nombreBusqueda: normalizarBusqueda(nombre),
          nombrePalabras: palabrasBusqueda(nombre),
          cartera,
          creadoPor: realizadoPor,
          fechaCreacion: new Date()
        });
        coactivadoCreado = true;
      }

      tx.update(tituloRef, { coactivadoId: ruc });
    });

    return { coactivadoCreado };
  }

  // Solo admin (las reglas de Firestore lo exigen). Primero borra lo que
  // cuelga del coactivado (gestiones, recordatorios y títulos de crédito) y
  // por último el coactivado: si algo falla a la mitad, la ficha sigue ahí y
  // se puede reintentar sin dejar registros huérfanos.
  async eliminar(cedula: string): Promise<void> {
    await this.gestionesService.eliminarPorCoactivado(cedula);
    await this.titulosService.eliminarPorCoactivado(cedula);
    await deleteDoc(doc(this.firestore, `${this.collectionName}/${cedula}`));
  }

  // ============================================
  // 🗑️ Vaciar una cartera completa (solo admin — lo exigen las reglas):
  // para empezar de cero con una carga de prueba, sin tocar otras carteras
  // ni el historial de importaciones (es auditoría permanente, no se borra).
  // ============================================
  private async cedulasDeCartera(cartera: string): Promise<string[]> {
    const ref = collection(this.firestore, this.collectionName);
    const snap = await getDocs(query(ref, where('cartera', '==', cartera)));
    return snap.docs.map(d => d.id);
  }

  // Los chunks se consultan en paralelo (no uno por uno) — con carteras de
  // varios cientos de coactivados, hacerlo secuencial se siente lento.
  private async refsPorCoactivados(coleccion: string, cedulas: string[]): Promise<DocumentReference[]> {
    const ref = collection(this.firestore, coleccion);
    const snaps = await Promise.all(
      chunks(cedulas, TAM_CHUNK_IN).map(grupo => getDocs(query(ref, where('coactivadoId', 'in', grupo))))
    );
    return snaps.flatMap(snap => snap.docs.map(d => d.ref));
  }

  // Los títulos se buscan por su propia cartera, no por el RUC del
  // coactivado: el mismo RUC puede tener títulos en dos carteras distintas
  // (el IESS sortea el mismo caso a dos abogados por error) — cada título ya
  // guarda a cuál pertenece.
  private async refsTitulosPorCartera(cartera: string): Promise<DocumentReference[]> {
    const ref = collection(this.firestore, COLECCION_TITULOS);
    const snap = await getDocs(query(ref, where('cartera', '==', cartera)));
    return snap.docs.map(d => d.ref);
  }

  async contarCartera(cartera: string): Promise<{ coactivados: number; titulos: number; gestiones: number }> {
    const cedulas = await this.cedulasDeCartera(cartera);
    const [refsTitulos, refsGestiones] = await Promise.all([
      this.refsTitulosPorCartera(cartera),
      cedulas.length ? this.refsPorCoactivados(COLECCION_GESTIONES, cedulas) : Promise.resolve([])
    ]);
    return { coactivados: cedulas.length, titulos: refsTitulos.length, gestiones: refsGestiones.length };
  }

  async eliminarCartera(cartera: string): Promise<{ coactivados: number; titulos: number; gestiones: number }> {
    const cedulas = await this.cedulasDeCartera(cartera);
    const [refsTitulos, refsGestiones] = await Promise.all([
      this.refsTitulosPorCartera(cartera),
      cedulas.length ? this.refsPorCoactivados(COLECCION_GESTIONES, cedulas) : Promise.resolve([])
    ]);

    // Gestiones y títulos primero (cuelgan del coactivado); los coactivados
    // al final — si algo falla a la mitad, no quedan huérfanos sin dueño.
    await borrarEnLotes(this.firestore, refsGestiones);
    await borrarEnLotes(this.firestore, refsTitulos);
    if (cedulas.length) {
      await borrarEnLotes(this.firestore, cedulas.map(c => doc(this.firestore, `${this.collectionName}/${c}`)));
    }

    return { coactivados: cedulas.length, titulos: refsTitulos.length, gestiones: refsGestiones.length };
  }

  // ============================================
  // 📊 Panel de carteras: para decidir por dónde seguir gestionando. Usa
  // consultas agregadas (count/sum) para el capital — así no hay que
  // descargar cada título completo solo para sumarlo.
  // ============================================
  private async totalesTitulosPorCartera(cartera: string): Promise<{
    titulos: number; capital: number; entregados: number; anulados: number; capitalAnulado: number; convenio: number;
    listaAnulados: TituloCredito[];
  }> {
    const ref = collection(this.firestore, COLECCION_TITULOS);
    const deCartera = where('cartera', '==', cartera);
    // Los anulados se leen completos (son muy pocos): una suma de capital
    // filtrada por estado exigiría un índice compuesto nuevo.
    const [agg, aggEntregados, snapAnulados, aggConvenio] = await Promise.all([
      getAggregateFromServer(query(ref, deCartera), { titulos: count(), capital: sum('capital') }),
      getAggregateFromServer(query(ref, deCartera, where('estadoEntrega', '==', 'entregado')), { entregados: count() }),
      getDocs(query(ref, deCartera, where('estadoIess', '==', ESTADO_ANULADO))),
      getAggregateFromServer(query(ref, deCartera, where('estadoIess', '==', ESTADO_CONVENIO)), { convenio: count() })
    ]);

    let anulados = 0, capitalAnulado = 0;
    const listaAnulados: TituloCredito[] = [];
    snapAnulados.forEach(d => {
      const t = d.data() as TituloCredito;
      listaAnulados.push(t);
      anulados++;
      capitalAnulado += t.capital;
    });
    capitalAnulado = Math.round(capitalAnulado * 100) / 100;

    return {
      titulos: agg.data().titulos,
      capital: Math.round(agg.data().capital * 100) / 100,
      entregados: aggEntregados.data().entregados,
      anulados,
      capitalAnulado,
      convenio: aggConvenio.data().convenio,
      listaAnulados
    };
  }

  // Firestore devuelve Timestamps; la app trabaja con Date.
  private comoFecha(valor: any): Date | undefined {
    const fecha = valor?.toDate ? valor.toDate() : valor;
    return fecha instanceof Date && !isNaN(fecha.getTime()) ? fecha : undefined;
  }

  // Cédulas que ya tienen al menos una gestión (incluye las migradas del
  // Excel: también cuentan como contacto/historial ya documentado).
  // Con los mismos documentos se sabe también quién ya tiene una llamada: no
  // cuesta lecturas extra.
  private async estadoDeGestiones(cedulas: string[]): Promise<{ conGestion: Set<string>; conLlamada: Set<string> }> {
    const ref = collection(this.firestore, COLECCION_GESTIONES);
    const snaps = await Promise.all(
      chunks(cedulas, TAM_CHUNK_IN).map(grupo => getDocs(query(ref, where('coactivadoId', 'in', grupo))))
    );
    const conGestion = new Set<string>();
    const conLlamada = new Set<string>();
    snaps.forEach(snap => snap.forEach(d => {
      const g = d.data() as { coactivadoId: string; tipo?: string };
      conGestion.add(g.coactivadoId);
      if (g.tipo === 'llamada') conLlamada.add(g.coactivadoId);
    }));
    return { conGestion, conLlamada };
  }

  async getResumenCartera(cartera: string): Promise<ResumenCartera> {
    const ref = collection(this.firestore, this.collectionName);
    const snap = await getDocs(query(ref, where('cartera', '==', cartera)));
    const coactivados = snap.docs.map(d => d.data() as Coactivado);
    if (coactivados.length === 0) {
      return {
        cartera, coactivados: 0, titulos: 0, titulosEntregados: 0, titulosNoEntregados: 0, capital: 0, capitalARecuperar: 0,
        titulosAnulados: 0, capitalAnulado: 0, anulados: [], titulosConvenio: 0, pendientes: [], sinLlamada: 0, todos: []
      };
    }

    const cedulas = coactivados.map(c => c.cedula);
    const [totales, { conGestion, conLlamada }] = await Promise.all([
      this.totalesTitulosPorCartera(cartera),
      this.estadoDeGestiones(cedulas)
    ]);

    // Pendientes primero, y alfabético dentro de cada grupo — así "ver todos"
    // también sirve para elegir por dónde arrancar.
    const todos = coactivados
      .map(c => ({ ...c, tieneGestion: conGestion.has(c.cedula), tieneLlamada: conLlamada.has(c.cedula) }))
      .sort((a, b) => Number(a.tieneGestion) - Number(b.tieneGestion) || a.nombre.localeCompare(b.nombre));

    const pendientes = todos.filter(c => !c.tieneGestion);
    const sinLlamada = todos.filter(c => !c.tieneLlamada).length;

    return {
      cartera,
      coactivados: coactivados.length,
      titulos: totales.titulos,
      titulosEntregados: totales.entregados,
      titulosNoEntregados: totales.titulos - totales.entregados,
      capital: totales.capital,
      capitalARecuperar: Math.round((totales.capital - totales.capitalAnulado) * 100) / 100,
      titulosAnulados: totales.anulados,
      anulados: totales.listaAnulados
        .map(t => ({
          numero: t.numero,
          coactivadoId: t.coactivadoId,
          nombre: coactivados.find(c => c.cedula === t.coactivadoId)?.nombre ?? t.coactivadoId,
          capital: t.capital,
          entregado: t.estadoEntrega === 'entregado',
          guia: t.guia,
          marcadoPor: t.estadoManual ? t.estadoModificadoPor?.nombre : undefined,
          fecha: t.estadoManual ? this.comoFecha(t.fechaEstadoModificado) : undefined
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre) || a.numero.localeCompare(b.numero)),
      capitalAnulado: totales.capitalAnulado,
      titulosConvenio: totales.convenio,
      pendientes,
      sinLlamada,
      todos
    };
  }

  // ============================================
  // 💰 Estadística de recuperación: cuánto se ha cobrado por cartera. Los
  // pago_total se leen completos (son pocos frente al total de títulos) y
  // se suman en el cliente — así no hace falta un índice de agregación por
  // cada campo (monto y honorario).
  // ============================================
  async getResumenRecuperacion(cartera: string): Promise<ResumenRecuperacion> {
    const ref = collection(this.firestore, COLECCION_TITULOS);
    const [snapPagoTotal, snapAbono] = await Promise.all([
      getDocs(query(ref, where('cartera', '==', cartera), where('tipoCancelacion', '==', 'pago_total'))),
      getDocs(query(ref, where('cartera', '==', cartera), where('tipoCancelacion', '==', 'abono')))
    ]);

    let titulosCancelados = 0, montoCancelado = 0, honorarios = 0, honorariosCobrados = 0;
    snapPagoTotal.forEach(d => {
      const data = d.data() as TituloCredito;
      titulosCancelados++;
      montoCancelado += data.montoCancelado ?? 0;
      honorarios += data.honorario ?? 0;
      if (data.honorarioCobrado) honorariosCobrados += data.honorario ?? 0;
    });

    let montoAbonado = 0;
    snapAbono.forEach(d => { montoAbonado += (d.data() as TituloCredito).montoCancelado ?? 0; });
    const titulosConAbono = snapAbono.size;

    return {
      cartera, titulosCancelados, titulosConAbono, montoCancelado, montoAbonado, honorarios,
      honorariosCobrados,
      honorariosPorCobrar: Math.round((honorarios - honorariosCobrados) * 100) / 100
    };
  }

  // ============================================
  // 🧾 TC con honorario por cobrar: los pago_total cuyo honorario aún no se
  // marcó como cobrado — la misma definición de "por cobrar" del resumen de
  // recuperación. Se consulta bajo demanda (no al abrir la página): puede ser
  // un millar de títulos.
  // ============================================
  async getHonorariosPorCobrar(cartera?: string): Promise<GrupoHonorarioPorCobrar[]> {
    const ref = collection(this.firestore, COLECCION_TITULOS);
    const snap = await getDocs(
      cartera
        ? query(ref, where('cartera', '==', cartera), where('tipoCancelacion', '==', 'pago_total'))
        : query(ref, where('tipoCancelacion', '==', 'pago_total'))
    );

    const pendientes = snap.docs
      .map(d => ({ id: d.id, ...(d.data() as TituloCredito) }))
      .filter(t => !t.honorarioCobrado);
    if (pendientes.length === 0) return [];

    const cedulas = [...new Set(pendientes.map(t => t.coactivadoId))];
    const refCoact = collection(this.firestore, this.collectionName);
    const snapsCoact = await Promise.all(
      chunks(cedulas, TAM_CHUNK_IN).map(grupo => getDocs(query(refCoact, where(documentId(), 'in', grupo))))
    );
    const nombres = new Map<string, string>();
    snapsCoact.forEach(s => s.forEach(d => nombres.set(d.id, (d.data() as Coactivado).nombre)));

    const redondear = (n: number) => Math.round(n * 100) / 100;
    const grupos = new Map<string, GrupoHonorarioPorCobrar>();
    for (const t of pendientes) {
      const grupo = grupos.get(t.coactivadoId) ?? {
        cedula: t.coactivadoId, nombre: nombres.get(t.coactivadoId) ?? t.coactivadoId,
        titulos: [], totalMonto: 0, totalHonorario: 0
      };
      const fecha = (t.fechaCancelacion as any)?.toDate ? (t.fechaCancelacion as any).toDate() : t.fechaCancelacion;
      grupo.titulos.push({
        numero: t.numero ?? t.id,
        guia: t.guia,
        cartera: t.cartera,
        montoCancelado: t.montoCancelado ?? 0,
        honorario: t.honorario ?? 0,
        fechaCancelacion: fecha,
        comprobante: t.comprobantePago
      });
      grupo.totalMonto = redondear(grupo.totalMonto + (t.montoCancelado ?? 0));
      grupo.totalHonorario = redondear(grupo.totalHonorario + (t.honorario ?? 0));
      grupos.set(t.coactivadoId, grupo);
    }

    return [...grupos.values()]
      .map(g => ({ ...g, titulos: g.titulos.sort((a, b) => a.numero.localeCompare(b.numero)) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }

  // ============================================
  // 🚩 Cancelados en conjunto: incluye los que trae el Excel (solo tienen
  // estadoIess='CANCELADO', sin monto real) además de los registrados a
  // mano — para poder ubicarlos y completarles el monto/honorario.
  //
  // NOTA: busca por igualdad exacta estadoIess=='CANCELADO'. Hoy es
  // correcto porque es el único valor que se genera (de la observación del
  // Excel o de "Registrar pago"). Si en el futuro se importa una matriz de
  // seguimiento con su propia columna de ESTADO IESS (texto libre del
  // IESS, ej. "CANCELADO TRAMITE DE COACTIVA"), este filtro no la va a
  // encontrar — habría que normalizar ese campo al importar.
  // ============================================
  async getResumenCancelados(cartera: string): Promise<ResumenCancelados> {
    const refTit = collection(this.firestore, COLECCION_TITULOS);
    const snap = await getDocs(query(refTit, where('cartera', '==', cartera), where('estadoIess', '==', 'CANCELADO')));

    let totalCancelados = 0, conMontoRegistrado = 0, capitalCancelado = 0;
    const sinMontoPorCoactivado = new Map<string, number>();

    snap.forEach(d => {
      const t = d.data() as TituloCredito;
      totalCancelados++;
      capitalCancelado += t.capital;
      if (t.tipoCancelacion === 'pago_total') {
        conMontoRegistrado++;
      } else {
        sinMontoPorCoactivado.set(t.coactivadoId, (sinMontoPorCoactivado.get(t.coactivadoId) ?? 0) + 1);
      }
    });

    if (totalCancelados === 0) {
      return { cartera, totalCancelados: 0, conMontoRegistrado: 0, sinMontoRegistrado: 0, capitalCancelado: 0, pendientesDeRegistro: [] };
    }

    // Nombres de los pendientes: se piden solo esas cédulas puntuales (no
    // "todos los coactivados de la cartera") porque el RUC puede vivir en
    // el coactivado de otra cartera si quedó compartido entre dos abogados.
    const refCoact = collection(this.firestore, this.collectionName);
    const snapsCoact = await Promise.all(
      chunks([...sinMontoPorCoactivado.keys()], TAM_CHUNK_IN).map(grupo =>
        getDocs(query(refCoact, where(documentId(), 'in', grupo)))
      )
    );
    const porCedula = new Map<string, Coactivado>();
    snapsCoact.forEach(s => s.forEach(d => porCedula.set(d.id, d.data() as Coactivado)));

    const pendientesDeRegistro = [...sinMontoPorCoactivado.entries()]
      .map(([cedula, titulosSinMonto]) => ({ cedula, nombre: porCedula.get(cedula)?.nombre ?? cedula, titulosSinMonto }))
      .sort((a, b) => b.titulosSinMonto - a.titulosSinMonto);

    return {
      cartera,
      totalCancelados,
      conMontoRegistrado,
      sinMontoRegistrado: totalCancelados - conMontoRegistrado,
      capitalCancelado: Math.round(capitalCancelado * 100) / 100,
      pendientesDeRegistro
    };
  }

  // ============================================
  // 📤 Exportar base completa: todos los coactivados (o los de una sola
  // cartera), para armar el Excel en el mismo formato de las matrices
  // originales del IESS.
  // ============================================
  // Reporte de convenios de pago (ver convenios-pago.util.ts): lee los
  // títulos del abogado (o todos) una sola vez, bajo demanda, y busca el
  // nombre solo de las razones sociales que resultaron en pago parcial.
  async getConveniosDePago(cartera?: string): Promise<ConvenioPago[]> {
    const ref = collection(this.firestore, COLECCION_TITULOS);
    const snap = await getDocs(cartera ? query(ref, where('cartera', '==', cartera)) : ref);
    const convenios = construirConvenios(snap.docs.map(d => d.data() as TituloCredito));
    if (convenios.length === 0) return [];

    const cedulas = [...new Set(convenios.map(c => c.cedula))];
    const refCoact = collection(this.firestore, this.collectionName);
    const snapsCoact = await Promise.all(
      chunks(cedulas, TAM_CHUNK_IN).map(grupo => getDocs(query(refCoact, where(documentId(), 'in', grupo))))
    );
    const nombres = new Map<string, string>();
    snapsCoact.forEach(s => s.forEach(d => nombres.set(d.id, (d.data() as Coactivado).nombre)));

    convenios.forEach(c => { c.nombre = nombres.get(c.cedula) ?? c.cedula; });
    return convenios.sort((a, b) => a.cartera.localeCompare(b.cartera) || a.nombre.localeCompare(b.nombre));
  }

  // Los coactivados de la cartera que todavía no tienen ninguna gestión
  // (tampoco migrada del Excel), en orden alfabético. Si ya se leyó la lista
  // de la cartera se puede pasar para no volver a leerla.
  async getSinGestion(cartera: string, coactivados?: Coactivado[]): Promise<Coactivado[]> {
    const lista = coactivados ?? await this.getTodosLosCoactivados(cartera);
    if (lista.length === 0) return [];
    const { conGestion } = await this.estadoDeGestiones(lista.map(c => c.cedula));
    return lista
      .filter(c => !conGestion.has(c.cedula))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }

  async getTodosLosCoactivados(cartera?: string): Promise<Coactivado[]> {
    const ref = collection(this.firestore, this.collectionName);
    const snap = await getDocs(cartera ? query(ref, where('cartera', '==', cartera)) : ref);
    return snap.docs.map(d => d.data() as Coactivado);
  }
}
