// Reporte de gestión de Alianza del Valle: agregación por persona, día y
// resultado. Funciones puras (sin Angular ni Firestore). Los días se cuentan
// con `fechaDia`, que es la fecha LOCAL en que se registró la gestión.

import { GestionAlianza, LISTA_RESULTADOS, RESULTADOS, ResultadoLlamada } from './gestiones.util';
import { fechaIso } from './operaciones.util';

export interface IntegranteReporte {
  uid: string;
  nombre: string;
}

// Las mismas cifras sirven para el total del período y para cada persona.
export interface CifrasGestion {
  gestiones: number;
  contactosEfectivos: number;
  contactabilidad: number; // % de gestiones con contacto efectivo
  promesas: number;
  montoPrometido: number;
  operacionesDistintas: number;
  diasActivos: number;
  promedioPorDiaActivo: number;
  porResultado: Record<ResultadoLlamada, number>;
}

export interface ResumenIntegrante extends IntegranteReporte, CifrasGestion { }

export interface ReporteAlianza {
  desde: string; // "yyyy-MM-dd"
  hasta: string;
  dias: string[];
  integrantes: ResumenIntegrante[]; // de más a menos gestiones
  matriz: Record<string, Record<string, number>>; // día → uid → cantidad
  totalesPorDia: Record<string, number>;
  totales: CifrasGestion;
  integrantesActivos: number;
}

function aFechaLocal(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((aFechaLocal(hasta).getTime() - aFechaLocal(desde).getTime()) / 86_400_000);
}

// Lunes a viernes siempre; sábado y domingo solo si hubo gestiones. Sin días
// futuros.
function diasDelPeriodo(desde: string, hasta: string, conDatos: Set<string>, hoy: string): string[] {
  const limite = hasta < hoy ? hasta : hoy;
  const dias: string[] = [];
  for (let d = aFechaLocal(desde); fechaIso(d) <= limite; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const iso = fechaIso(d);
    const finDeSemana = d.getDay() === 0 || d.getDay() === 6;
    if (!finDeSemana || conDatos.has(iso)) dias.push(iso);
  }
  return dias;
}

function cifras(gestiones: GestionAlianza[]): CifrasGestion {
  const porResultado = Object.fromEntries(LISTA_RESULTADOS.map(r => [r.value, 0])) as Record<ResultadoLlamada, number>;
  const operaciones = new Set<string>();
  const dias = new Set<string>();
  let contactos = 0;
  let promesas = 0;
  let centavos = 0;

  for (const g of gestiones) {
    if (g.resultado in porResultado) porResultado[g.resultado] += 1;
    if (RESULTADOS[g.resultado]?.contactoEfectivo) contactos += 1;
    if (g.promesa) {
      promesas += 1;
      centavos += Math.round(g.promesa.monto * 100);
    }
    operaciones.add(g.operacion);
    dias.add(g.fechaDia);
  }

  const total = gestiones.length;
  return {
    gestiones: total,
    contactosEfectivos: contactos,
    contactabilidad: total ? Math.round((contactos / total) * 100) : 0,
    promesas,
    montoPrometido: centavos / 100,
    operacionesDistintas: operaciones.size,
    diasActivos: dias.size,
    promedioPorDiaActivo: dias.size ? Math.round((total / dias.size) * 10) / 10 : 0,
    porResultado
  };
}

export function construirReporte(
  gestiones: GestionAlianza[],
  integrantesBase: IntegranteReporte[],
  desde: string,
  hasta: string,
  hoy: string
): ReporteAlianza {
  // Todo el equipo del área (así se ve quién no registró nada) más quien haya
  // registrado sin pertenecer a ella (un admin, un coordinador).
  const personas = new Map(integrantesBase.map(i => [i.uid, i.nombre]));
  const porPersona = new Map<string, GestionAlianza[]>();
  for (const g of gestiones) {
    const uid = g.realizadoPor.uid;
    if (!personas.has(uid)) personas.set(uid, g.realizadoPor.nombre);
    const lista = porPersona.get(uid) ?? [];
    lista.push(g);
    porPersona.set(uid, lista);
  }

  const integrantes: ResumenIntegrante[] = [...personas]
    .map(([uid, nombre]) => ({ uid, nombre, ...cifras(porPersona.get(uid) ?? []) }))
    .sort((a, b) => b.gestiones - a.gestiones || a.nombre.localeCompare(b.nombre));

  const dias = diasDelPeriodo(desde, hasta, new Set(gestiones.map(g => g.fechaDia)), hoy);
  const matriz: ReporteAlianza['matriz'] = {};
  const totalesPorDia: Record<string, number> = {};
  for (const dia of dias) {
    matriz[dia] = Object.fromEntries(integrantes.map(i => [i.uid, 0]));
    totalesPorDia[dia] = 0;
  }
  for (const g of gestiones) {
    if (!matriz[g.fechaDia]) continue;
    matriz[g.fechaDia][g.realizadoPor.uid] += 1;
    totalesPorDia[g.fechaDia] += 1;
  }

  return {
    desde,
    hasta,
    dias,
    integrantes,
    matriz,
    totalesPorDia,
    totales: cifras(gestiones),
    integrantesActivos: integrantes.filter(i => i.gestiones > 0).length
  };
}
