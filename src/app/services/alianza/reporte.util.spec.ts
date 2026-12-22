import { GestionAlianza, ResultadoLlamada } from './gestiones.util';
import { construirReporte, diasEntre } from './reporte.util';

const gestion = (
  uid: string,
  fechaDia: string,
  resultado: ResultadoLlamada,
  operacion = '001',
  monto?: number
): GestionAlianza => ({
  operacion,
  identificacion: '1700000000',
  nombre: 'DEUDOR',
  resultado,
  observacion: 'x',
  ...(monto ? { promesa: { fecha: '2026-12-31', monto } } : {}),
  realizadoPor: { uid, nombre: `Persona ${uid}` },
  fecha: new Date(),
  fechaDia
});

describe('reporte de Alianza', () => {
  const equipo = [{ uid: 'a', nombre: 'Ana' }, { uid: 'b', nombre: 'Beto' }];
  // 2026-12-18 viernes, 19 sábado, 21 lunes, 22 martes
  const gestiones = [
    gestion('a', '2026-12-18', 'contactado_titular'),
    gestion('a', '2026-12-18', 'no_contesta'),
    gestion('a', '2026-12-21', 'promesa_pago', '002', 100.1),
    gestion('a', '2026-12-21', 'promesa_pago', '002', 50.2),
    gestion('z', '2026-12-19', 'se_niega', '003')
  ];
  const r = construirReporte(gestiones, equipo, '2026-12-18', '2026-12-31', '2026-12-22');

  it('suma contactos efectivos, promesas y operaciones distintas', () => {
    expect(r.totales.gestiones).toBe(5);
    expect(r.totales.contactosEfectivos).toBe(4);
    expect(r.totales.contactabilidad).toBe(80);
    expect(r.totales.promesas).toBe(2);
    expect(r.totales.montoPrometido).toBe(150.3);
    expect(r.totales.operacionesDistintas).toBe(3);
    expect(r.totales.porResultado.promesa_pago).toBe(2);
    expect(r.totales.porResultado.fallecido).toBe(0);
  });

  it('resume por persona, con quien no registró nada y quien no es del equipo', () => {
    expect(r.integrantes.map(i => i.uid)).toEqual(['a', 'z', 'b']);
    const [ana, , beto] = r.integrantes;
    expect(ana.gestiones).toBe(4);
    expect(ana.diasActivos).toBe(2);
    expect(ana.promedioPorDiaActivo).toBe(2);
    expect(ana.contactabilidad).toBe(75);
    expect(beto.gestiones).toBe(0);
    expect(beto.contactabilidad).toBe(0);
    expect(r.integrantesActivos).toBe(2);
  });

  it('lista días hábiles hasta hoy y el fin de semana solo si hubo gestiones', () => {
    expect(r.dias).toEqual(['2026-12-18', '2026-12-19', '2026-12-21', '2026-12-22']);
    expect(r.matriz['2026-12-21']['a']).toBe(2);
    expect(r.totalesPorDia['2026-12-19']).toBe(1);
    expect(r.totalesPorDia['2026-12-22']).toBe(0);
  });

  it('cuenta los días entre dos fechas', () => {
    expect(diasEntre('2026-12-01', '2026-12-31')).toBe(30);
  });
});
