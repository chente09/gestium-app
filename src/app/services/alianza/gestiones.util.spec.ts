import {
  FormGestion,
  armarGestion,
  esFinDeSemana,
  puedeModificar,
  resumirDia,
  telefonosTrasGestion,
  ultimaObservacionGeneral,
  validarGestion
} from './gestiones.util';
import { TelefonoContacto } from './operaciones.util';

const HOY = '2026-12-10';
const base = (extra: Partial<FormGestion> = {}): FormGestion => ({ resultado: 'no_contesta', observacion: 'Timbra', ...extra });
const op = { operacion: '0721455000', identificacion: '1726722489', nombre: 'FARINANGO TOAPANTA BRYAN ESTALIN' };
const quien = { uid: 'u1', nombre: 'Ana' };

describe('gestiones.util (Alianza del Valle)', () => {
  describe('validarGestion', () => {
    it('exige resultado y observación', () => {
      expect(validarGestion({ resultado: null, observacion: '' }, HOY).length).toBe(1);
      expect(validarGestion(base({ observacion: ' ' }), HOY).length).toBe(1);
      expect(validarGestion(base(), HOY)).toEqual([]);
    });

    it('la promesa pide fecha futura y monto', () => {
      expect(validarGestion(base({ resultado: 'promesa_pago' }), HOY).length).toBe(2);
      expect(validarGestion(base({ resultado: 'promesa_pago', promesaFecha: '2026-12-01', promesaMonto: 50 }), HOY).length).toBe(1);
      expect(validarGestion(base({ resultado: 'promesa_pago', promesaFecha: HOY, promesaMonto: 50 }), HOY)).toEqual([]);
    });

    it('no acepta recordatorios en fin de semana', () => {
      // 2026-12-12 es sábado y 2026-12-13 domingo; 2026-12-14 lunes.
      expect(esFinDeSemana('2026-12-12')).toBeTrue();
      expect(esFinDeSemana('2026-12-13')).toBeTrue();
      expect(esFinDeSemana('2026-12-14')).toBeFalse();
      expect(validarGestion(base({ resultado: 'volver_llamar', proximaLlamada: '2026-12-12' }), HOY)[0]).toContain('fin de semana');
      expect(validarGestion(base({ resultado: 'promesa_pago', promesaFecha: '2026-12-13', promesaMonto: 10 }), HOY)[0]).toContain('fin de semana');
    });

    it('volver a llamar pide la fecha', () => {
      expect(validarGestion(base({ resultado: 'volver_llamar' }), HOY).length).toBe(1);
      expect(validarGestion(base({ resultado: 'volver_llamar', proximaLlamada: '2026-12-11' }), HOY)).toEqual([]);
    });
  });

  describe('armarGestion', () => {
    it('no deja campos vacíos y redondea el monto', () => {
      const g = armarGestion(base({ resultado: 'promesa_pago', promesaFecha: '2026-12-15', promesaMonto: 100.456, telefono: null }), op, quien, new Date(2026, 11, 10, 9));
      expect(g.promesa).toEqual({ fecha: '2026-12-15', monto: 100.46 });
      expect('telefono' in g).toBeFalse();
      expect('observacionGeneral' in g).toBeFalse();
      expect(g.fechaDia).toBe('2026-12-10');
    });

    it('una promesa solo se guarda si el resultado es promesa', () => {
      const g = armarGestion(base({ promesaFecha: '2026-12-15', promesaMonto: 10 }), op, quien, new Date());
      expect(g.promesa).toBeUndefined();
    });
  });

  it('ultimaObservacionGeneral toma la más reciente no vacía', () => {
    expect(ultimaObservacionGeneral([
      { fecha: new Date(2026, 0, 1), observacionGeneral: 'NEGOCIACIÓN' },
      { fecha: new Date(2026, 0, 3), observacionGeneral: '' },
      { fecha: new Date(2026, 0, 2), observacionGeneral: 'ACUERDO' }
    ])).toBe('ACUERDO');
    expect(ultimaObservacionGeneral([])).toBe('');
  });

  it('telefonosTrasGestion marca el número según el resultado', () => {
    const tels: TelefonoContacto[] = [
      { numero: '0991111111', estado: 'sin_verificar', agregadoPor: quien, fecha: new Date() },
      { numero: '0992222222', estado: 'valido', agregadoPor: quien, fecha: new Date() }
    ];
    expect(telefonosTrasGestion(tels, '0991111111', 'numero_equivocado')![0].estado).toBe('equivocado');
    expect(telefonosTrasGestion(tels, '0992222222', 'contactado_titular')).toBeNull();
    expect(telefonosTrasGestion(tels, '0991111111', 'no_contesta')).toBeNull();
    expect(telefonosTrasGestion(tels, null, 'apagado')).toBeNull();
  });

  it('puedeModificar: lo propio del día o admin', () => {
    const g = { realizadoPor: quien, fechaDia: HOY };
    expect(puedeModificar(g, 'u1', false, HOY)).toBeTrue();
    expect(puedeModificar(g, 'u1', false, '2026-12-11')).toBeFalse();
    expect(puedeModificar(g, 'u2', false, HOY)).toBeFalse();
    expect(puedeModificar(g, 'u2', true, '2027-01-01')).toBeTrue();
  });

  it('resumirDia cuenta contactos efectivos y promesas', () => {
    const r = resumirDia([
      { resultado: 'contactado_titular' },
      { resultado: 'no_contesta' },
      { resultado: 'promesa_pago', promesa: { fecha: HOY, monto: 20.1 } },
      { resultado: 'contactado_tercero' }
    ]);
    expect(r).toEqual({ gestiones: 4, contactosEfectivos: 2, promesas: 1, montoPrometido: 20.1 });
  });
});
