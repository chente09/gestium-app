import {
  SolicitudComprobante,
  agruparPorCartera,
  bloqueComprobante,
  esDuplicada,
  etiquetaComprobante,
  normalizarSucursal,
  textoSolicitudes,
  validarSolicitud
} from './comprobantes.util';

function solicitud(extra: Partial<SolicitudComprobante> = {}): SolicitudComprobante {
  return {
    coactivadoId: '1710897529001',
    coactivadoNombre: 'Venturini Acosta Luis Fernando',
    cartera: 'Mayra Ordóñez',
    tituloNumero: '525685801',
    sucursal: '0002',
    tipo: 'pago',
    estado: 'pendiente',
    solicitadoPor: { uid: 'u1', nombre: 'Paula' },
    fechaSolicitud: new Date(2026, 10, 30, 9, 0),
    ...extra
  };
}

describe('comprobantes.util', () => {
  describe('bloqueComprobante', () => {
    it('arma el bloque del pago normal sin etiqueta', () => {
      expect(bloqueComprobante(solicitud())).toBe(
        'VENTURINI ACOSTA LUIS FERNANDO\nRUC N°:1710897529001\nTítulo de Crédito N°: 525685801\nSucursal Nº:0002'
      );
    });

    it('pone la etiqueta del abono en la primera línea', () => {
      const lineas = bloqueComprobante(solicitud({ tipo: 'abono_monto', monto: 250 })).split('\n');
      expect(lineas[0]).toBe('ABONO 250');
      expect(lineas[1]).toBe('VENTURINI ACOSTA LUIS FERNANDO');
      expect(lineas.length).toBe(5);
    });

    it('rellena la sucursal a 4 dígitos', () => {
      expect(bloqueComprobante(solicitud({ sucursal: '2' }))).toContain('Sucursal Nº:0002');
    });
  });

  describe('etiquetaComprobante', () => {
    it('cubre los tres casos', () => {
      expect(etiquetaComprobante('pago')).toBe('');
      expect(etiquetaComprobante('abono_totalidad')).toBe('ABONO TOTALIDAD');
      expect(etiquetaComprobante('abono_monto', 250)).toBe('ABONO 250');
    });

    it('muestra decimales solo si el monto los tiene', () => {
      expect(etiquetaComprobante('abono_monto', 250.5)).toBe('ABONO 250.50');
    });
  });

  describe('normalizarSucursal', () => {
    it('completa con ceros y respeta lo que ya tiene 4 dígitos', () => {
      expect(normalizarSucursal('2')).toBe('0002');
      expect(normalizarSucursal(' 12 ')).toBe('0012');
      expect(normalizarSucursal('0002')).toBe('0002');
    });
  });

  describe('validarSolicitud', () => {
    const base = { tituloNumero: '525685801', sucursal: '0002', tipo: 'pago' as const };

    it('acepta una solicitud completa', () => {
      expect(validarSolicitud(base)).toBeNull();
    });

    it('exige título y sucursal numérica', () => {
      expect(validarSolicitud({ ...base, tituloNumero: ' ' })).toBeTruthy();
      expect(validarSolicitud({ ...base, sucursal: 'A2' })).toBeTruthy();
      expect(validarSolicitud({ ...base, sucursal: '' })).toBeTruthy();
      expect(validarSolicitud({ ...base, sucursal: '12345' })).toBeTruthy();
    });

    it('exige monto positivo solo en el abono de un monto', () => {
      expect(validarSolicitud({ ...base, tipo: 'abono_monto', monto: null })).toBeTruthy();
      expect(validarSolicitud({ ...base, tipo: 'abono_monto', monto: 0 })).toBeTruthy();
      expect(validarSolicitud({ ...base, tipo: 'abono_monto', monto: 250 })).toBeNull();
      expect(validarSolicitud({ ...base, tipo: 'abono_totalidad' })).toBeNull();
    });
  });

  describe('textoSolicitudes', () => {
    it('separa los bloques con una línea en blanco y respeta el orden en que se pidieron', () => {
      const tarde = solicitud({ tituloNumero: '2', fechaSolicitud: new Date(2026, 10, 30, 15, 0) });
      const temprano = solicitud({ tituloNumero: '1', fechaSolicitud: new Date(2026, 10, 30, 8, 0) });
      const texto = textoSolicitudes([tarde, temprano]);
      expect(texto.indexOf('Título de Crédito N°: 1')).toBeLessThan(texto.indexOf('Título de Crédito N°: 2'));
      expect(texto).toContain('Sucursal Nº:0002\n\nVENTURINI');
    });
  });

  describe('agruparPorCartera', () => {
    it('agrupa en el orden de la lista y deja fuera las carteras vacías', () => {
      const grupos = agruparPorCartera(
        [solicitud({ cartera: 'B' }), solicitud({ cartera: 'A' }), solicitud({ cartera: 'B' })],
        ['A', 'B', 'C']
      );
      expect(grupos.map(g => g.cartera)).toEqual(['A', 'B']);
      expect(grupos[1].solicitudes.length).toBe(2);
    });

    it('manda al final una cartera que no está en la lista', () => {
      const grupos = agruparPorCartera([solicitud({ cartera: 'Z' }), solicitud({ cartera: 'A' })], ['A']);
      expect(grupos.map(g => g.cartera)).toEqual(['A', 'Z']);
    });
  });

  describe('esDuplicada', () => {
    const pendientes = [solicitud({ tipo: 'abono_monto', monto: 250 })];

    it('detecta la misma petición pendiente aunque la sucursal venga sin ceros', () => {
      expect(esDuplicada({ tituloNumero: '525685801', sucursal: '2', tipo: 'abono_monto', monto: 250 }, pendientes)).toBeTrue();
    });

    it('un monto o tipo distinto no es duplicado', () => {
      expect(esDuplicada({ tituloNumero: '525685801', sucursal: '0002', tipo: 'abono_monto', monto: 300 }, pendientes)).toBeFalse();
      expect(esDuplicada({ tituloNumero: '525685801', sucursal: '0002', tipo: 'pago' }, pendientes)).toBeFalse();
    });
  });
});
