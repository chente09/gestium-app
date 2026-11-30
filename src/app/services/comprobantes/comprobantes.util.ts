// Solicitudes de comprobante de pago al IESS: tipos y utilidades puras (sin
// Angular ni Firestore) para poder probarlas.
//
// El deudor pide a su abogado que se emita el comprobante para pagar. Esas
// peticiones llegan a distintas horas del día, así que se van acumulando como
// `pendiente` y se piden al IESS en un solo correo por cartera (el correo sale
// del abogado que lo solicita, por eso no se mezclan carteras).

export type TipoComprobante = 'pago' | 'abono_totalidad' | 'abono_monto';
export type EstadoSolicitud = 'pendiente' | 'solicitado';

export const TIPOS_COMPROBANTE: Record<TipoComprobante, string> = {
  pago: 'Pago del título',
  abono_totalidad: 'Abono por totalidad',
  abono_monto: 'Abono de un monto'
};

export interface SolicitudComprobante {
  id?: string;
  coactivadoId: string; // RUC/cédula normalizado
  coactivadoNombre: string;
  // Cartera del coactivado AL MOMENTO de la solicitud (un correo por cartera).
  cartera: string;
  tituloNumero: string;
  // Sale de la liquidación y cambia según el deudor: se tipea a mano.
  sucursal: string;
  tipo: TipoComprobante;
  monto?: number; // solo en 'abono_monto'
  gestionId?: string;
  estado: EstadoSolicitud;
  solicitadoPor: { uid: string; nombre: string };
  fechaSolicitud: Date;
  // Quién marcó el lote como pedido al IESS, y cuándo.
  enviadoPor?: { uid: string; nombre: string };
  fechaEnvio?: Date;
}

export interface EntradaSolicitud {
  tituloNumero: string;
  sucursal: string;
  tipo: TipoComprobante;
  monto?: number | null;
}

// La sucursal se escribe con 4 dígitos ("0002"); quien teclea "2" quiere decir lo mismo.
export function normalizarSucursal(valor: string): string {
  const digitos = (valor ?? '').trim();
  return /^\d{1,4}$/.test(digitos) ? digitos.padStart(4, '0') : digitos;
}

// Devuelve el motivo por el que la solicitud no es válida, o null si lo es.
export function validarSolicitud(e: EntradaSolicitud): string | null {
  if (!e.tituloNumero?.trim()) return 'Elige el título de crédito.';
  if (!/^\d{1,4}$/.test((e.sucursal ?? '').trim())) return 'La sucursal debe ser un número de hasta 4 dígitos.';
  if (e.tipo === 'abono_monto' && !(Number(e.monto) > 0)) return 'Indica el monto del abono.';
  return null;
}

// 250 → "250"; 250.5 → "250.50" (sin separador de miles: va tal cual al correo).
export function formatoMontoAbono(monto: number): string {
  return Number.isInteger(monto) ? String(monto) : monto.toFixed(2);
}

// Primera línea del bloque: vacía en el pago normal.
export function etiquetaComprobante(tipo: TipoComprobante, monto?: number | null): string {
  if (tipo === 'abono_totalidad') return 'ABONO TOTALIDAD';
  if (tipo === 'abono_monto') return `ABONO ${formatoMontoAbono(Number(monto))}`;
  return '';
}

export function bloqueComprobante(s: Pick<SolicitudComprobante, 'coactivadoNombre' | 'coactivadoId' | 'tituloNumero' | 'sucursal' | 'tipo' | 'monto'>): string {
  const etiqueta = etiquetaComprobante(s.tipo, s.monto);
  return [
    ...(etiqueta ? [etiqueta] : []),
    s.coactivadoNombre.trim().toUpperCase(),
    `RUC N°:${s.coactivadoId}`,
    `Título de Crédito N°: ${s.tituloNumero}`,
    `Sucursal Nº:${normalizarSucursal(s.sucursal)}`
  ].join('\n');
}

// Todos los bloques de una cartera, separados por una línea en blanco, en el
// orden en que se pidieron.
export function textoSolicitudes(solicitudes: SolicitudComprobante[]): string {
  return [...solicitudes]
    .sort((a, b) => a.fechaSolicitud.getTime() - b.fechaSolicitud.getTime())
    .map(bloqueComprobante)
    .join('\n\n');
}

export interface GrupoCartera {
  cartera: string;
  solicitudes: SolicitudComprobante[];
}

// Un grupo por cartera, en el orden de `ordenCarteras`; las carteras sin
// solicitudes no aparecen. Una cartera que no esté en la lista va al final.
export function agruparPorCartera(solicitudes: SolicitudComprobante[], ordenCarteras: string[]): GrupoCartera[] {
  const porCartera = new Map<string, SolicitudComprobante[]>();
  for (const s of solicitudes) {
    const lista = porCartera.get(s.cartera) ?? [];
    lista.push(s);
    porCartera.set(s.cartera, lista);
  }
  const conocidas = ordenCarteras.filter(c => porCartera.has(c));
  const otras = [...porCartera.keys()].filter(c => !ordenCarteras.includes(c)).sort();
  return [...conocidas, ...otras].map(cartera => ({ cartera, solicitudes: porCartera.get(cartera)! }));
}

// Misma petición dos veces (mismo título, tipo, monto y sucursal) mientras
// siga pendiente: evita pedirle dos veces el mismo comprobante al IESS.
export function claveSolicitud(s: Pick<SolicitudComprobante, 'tituloNumero' | 'sucursal' | 'tipo' | 'monto'>): string {
  const monto = s.tipo === 'abono_monto' ? formatoMontoAbono(Number(s.monto)) : '';
  return [s.tituloNumero.trim(), normalizarSucursal(s.sucursal), s.tipo, monto].join('|');
}

export function esDuplicada(nueva: EntradaSolicitud, pendientes: SolicitudComprobante[]): boolean {
  const clave = claveSolicitud({ ...nueva, monto: nueva.monto ?? undefined });
  return pendientes.some(p => claveSolicitud(p) === clave);
}
