import {
  Celda,
  armarProceso,
  errorNumeroProceso,
  limpiarNumeroProceso,
  ExistenteResumen,
  aFechaIso,
  anosMora,
  armarPlan,
  coincideBusqueda,
  leerCartera,
  normalizarIdentificacion,
  formatoTelefono,
  normalizarTelefono,
  validarTelefono,
  resumirCartera
} from './operaciones.util';

const ENCABEZADOS = [
  'idFecha', 'Operacion', 'Asignación2', 'idCliente', 'identificacionTitular', 'nombreTitular', 'segmentoCredito',
  'subsegmentoCredito', 'producto', 'plazo', 'tasa', 'montoDesembolsado', 'estado', 'condicion', 'calificacion',
  'codigoActividadEconomica', 'fechaLiquidacion', 'fechaVencimiento', 'fechaCastigo', 'fechaUltimoPago',
  'fechaAplazamiento', 'aplazamiento', 'saldoCapital', 'saldoInteres', 'diasMoraCapital', 'numeroCuotasCapitalAtrasado',
  'interesAtrasado', 'interesMoraAtrasado', 'otrosRubrosAtrasados', 'TotalAtrasado', 'graciaCapital',
  'GarantiaHipotecaria', 'GarantiaPersonal', 'idClienteCodeudor', 'identificacionCodeudor', 'nombreCodeudor',
  'emailTitular', 'direccionTitular', 'emailCodeudor', 'direccionCodeudor'
];

function fila(extra: Partial<Record<string, Celda>> = {}): Celda[] {
  const base: Record<string, Celda> = {
    idFecha: 20261130, Operacion: '0737548000001', 'Asignación2': 'GESTIUM', idCliente: 532771,
    identificacionTitular: '1718599952', nombreTitular: 'CUMBAJIN SANCHEZ  EDDY ROBERTO', segmentoCredito: 'MICROCREDITO',
    producto: 'MICROCREDITO REF/RES', plazo: 74, tasa: 19.25, montoDesembolsado: 90260.84, estado: 'CASTIGADA',
    condicion: 'REFINANCIAMIENTO', fechaVencimiento: new Date(Date.UTC(2025, 2, 28)), fechaCastigo: new Date(Date.UTC(2025, 2, 31)),
    saldoCapital: 85573.67, saldoInteres: 26992.47, diasMoraCapital: 782, numeroCuotasCapitalAtrasado: 10,
    interesMoraAtrasado: 30908.72, otrosRubrosAtrasados: 1830.6, TotalAtrasado: 145305.46, GarantiaHipotecaria: 0,
    idClienteCodeudor: 532772, identificacionCodeudor: '1720625696', nombreCodeudor: 'ESPINOZA SILVA VALERIA CORINA',
    emailTitular: 'eddy.c86@outlook.com', direccionTitular: 'BARRIO LA 41'
  };
  const datos = { ...base, ...extra };
  return ENCABEZADOS.map(h => (h in datos ? datos[h] ?? null : null));
}

const CABECERA: Celda[][] = [
  ['CARTERA JUDICIAL – ASIGNACIÓN A GESTORES'],
  ['Fecha de corte: 30/11/2026'],
  [],
  ['Total:', 573],
  ENCABEZADOS
];

describe('operaciones.util (Alianza del Valle)', () => {
  describe('leerCartera', () => {
    it('encuentra los encabezados bajo el título y lee la operación completa', () => {
      const r = leerCartera([...CABECERA, fila()]);
      expect(r.avisos).toEqual([]);
      expect(r.fechaCorte).toBe('2026-11-30');
      expect(r.operaciones.length).toBe(1);
      const op = r.operaciones[0];
      expect(op.operacion).toBe('0737548000001');
      expect(op.nombre).toBe('CUMBAJIN SANCHEZ EDDY ROBERTO');
      expect(op.totalAtrasado).toBe(145305.46);
      expect(op.fechaVencimiento).toBe('2025-03-28');
      expect(op.codeudor?.nombre).toBe('ESPINOZA SILVA VALERIA CORINA');
      expect(op.codeudor?.idCliente).toBe('532772');
      expect(op.fechaCorte).toBe('2026-11-30');
    });

    it('sin codeudor no crea el objeto vacío', () => {
      const r = leerCartera([...CABECERA, fila({ idClienteCodeudor: null, identificacionCodeudor: null, nombreCodeudor: null })]);
      expect(r.operaciones[0].codeudor).toBeUndefined();
    });

    it('marca filas inválidas y operaciones repetidas', () => {
      const r = leerCartera([
        ...CABECERA,
        fila(),
        fila(),
        fila({ Operacion: null }),
        fila({ Operacion: '1', identificacionTitular: 'ABC' })
      ]);
      expect(r.operaciones.length).toBe(1);
      expect(r.duplicadas).toEqual(['0737548000001']);
      expect(r.invalidas.map(i => i.fila)).toEqual([8, 9]);
    });

    it('recupera el cero inicial de la cédula y avisa si la operación vino como número', () => {
      const r = leerCartera([...CABECERA, fila({ Operacion: 206602000, identificacionTitular: 501726673 })]);
      expect(r.operaciones[0].identificacion).toBe('0501726673');
      expect(r.avisos.some(a => a.includes('como número'))).toBeTrue();
    });

    it('avisa cuando la fila viene corrida una columna (falta Asignación2)', () => {
      const ok = fila();
      const corrida = [...ok.slice(0, 2), ...ok.slice(3), null];
      const r = leerCartera([...CABECERA, corrida]);
      expect(r.operaciones.length).toBe(0);
      expect(r.invalidas[0].motivo).toContain('corrida');
    });

    it('rechaza un archivo sin encabezados', () => {
      expect(leerCartera([['hola'], ['mundo']]).avisos.length).toBe(1);
    });
  });

  describe('armarPlan', () => {
    const existente = (extra: Partial<ExistenteResumen> = {}): ExistenteResumen => ({
      operacion: '0737548000001', estadoGestion: 'activa', fechaCorte: '2026-10-31', totalAtrasado: 1,
      nombre: 'X', identificacion: '1718599952', ...extra
    });
    const op = leerCartera([...CABECERA, fila()]).operaciones[0];

    it('separa nuevas, actualizadas y ausentes', () => {
      const plan = armarPlan([op], [existente(), existente({ operacion: 'OTRA' })]);
      expect(plan.nuevas.length).toBe(0);
      expect(plan.actualizadas.length).toBe(1);
      expect(plan.ausentes.map(a => a.operacion)).toEqual(['OTRA']);
    });

    it('una archivada que vuelve no se reactiva sola', () => {
      const plan = armarPlan([op], [existente({ estadoGestion: 'archivada' })]);
      expect(plan.archivadasQueVolvieron.length).toBe(1);
      expect(plan.actualizadas.length).toBe(0);
    });

    it('un corte más viejo no pisa al que ya está', () => {
      const plan = armarPlan([op], [existente({ fechaCorte: '2026-12-31' })]);
      expect(plan.corteAnterior.length).toBe(1);
      expect(plan.actualizadas.length).toBe(0);
    });

    it('una archivada que no viene no cuenta como ausente', () => {
      const plan = armarPlan([], [existente({ estadoGestion: 'archivada' })]);
      expect(plan.ausentes.length).toBe(0);
    });
  });

  describe('auxiliares', () => {
    it('aFechaIso acepta los formatos del archivo', () => {
      expect(aFechaIso(20261130)).toBe('2026-11-30');
      expect(aFechaIso('28/8/2026')).toBe('2026-08-28');
      expect(aFechaIso('2025-07-29')).toBe('2025-07-29');
      expect(aFechaIso(null)).toBeUndefined();
    });

    it('normalizarIdentificacion completa el cero', () => {
      expect(normalizarIdentificacion(501726673)).toBe('0501726673');
    });

    it('anosMora cuenta años completos', () => {
      expect(anosMora(1064)).toBe(2);
      expect(anosMora(1095)).toBe(3);
      expect(anosMora(160)).toBe(0);
    });

    it('normalizarTelefono acepta celulares, fijos y +593', () => {
      expect(normalizarTelefono('099 501 6658')).toBe('0995016658');
      expect(normalizarTelefono('+593995016658')).toBe('0995016658');
      expect(normalizarTelefono('022345678')).toBe('022345678');
      expect(normalizarTelefono('12345')).toBeNull();
    });

    it('validarTelefono: Ecuador completa el 0 y explica el error', () => {
      expect(validarTelefono('995016658').numero).toBe('0995016658');
      expect(validarTelefono('593995016658').numero).toBe('0995016658');
      expect(validarTelefono('09999993537532').error).toContain('10 dígitos');
      expect(validarTelefono('0223456').error).toContain('9 dígitos');
      expect(validarTelefono('abc').error).toContain('números');
      expect(validarTelefono('').error).toBeTruthy();
    });

    it('validarTelefono: extranjeros en formato internacional', () => {
      expect(validarTelefono('300 123 4567', '57').numero).toBe('+573001234567');
      expect(validarTelefono('30012345', '57').error).toContain('10 dígitos');
      expect(validarTelefono('612345678', 'otro', '+33').numero).toBe('+33612345678');
      expect(validarTelefono('612345678', 'otro', '').error).toContain('código');
      expect(validarTelefono('+573001234567').numero).toBe('+573001234567');
      expect(validarTelefono('+593995016658').numero).toBe('0995016658');
    });

    it('formatoTelefono separa el código de país', () => {
      expect(formatoTelefono('+573001234567')).toBe('+57 3001234567');
      expect(formatoTelefono('0995016658')).toBe('0995016658');
    });

    it('coincideBusqueda por nombre en cualquier orden, cédula, operación o codeudor', () => {
      const op = {
        nombreBusqueda: 'CUMBAJIN SANCHEZ EDDY ROBERTO', identificacion: '1718599952', operacion: '0737548000001',
        codeudor: { identificacion: '1720625696', nombre: 'ESPINOZA SILVA VALERIA CORINA' }
      };
      expect(coincideBusqueda(op, 'eddy cumbajín')).toBeTrue();
      expect(coincideBusqueda(op, '1718599952')).toBeTrue();
      expect(coincideBusqueda(op, '0737548')).toBeTrue();
      expect(coincideBusqueda(op, '1720625696')).toBeTrue();
      expect(coincideBusqueda(op, 'valeria')).toBeTrue();
      expect(coincideBusqueda(op, 'pedro')).toBeFalse();
    });

    it('resumirCartera suma y cuenta por estado', () => {
      const r = resumirCartera([
        { totalAtrasado: 10.1, saldoCapital: 5, estadoCredito: 'CASTIGADA' },
        { totalAtrasado: 20.2, saldoCapital: 5, estadoCredito: 'VENCIDA' },
        { totalAtrasado: 0, saldoCapital: 1, estadoCredito: 'CASTIGADA' }
      ]);
      expect(r.totalAtrasado).toBe(30.3);
      expect(r.porEstado['CASTIGADA']).toBe(2);
    });
  });
});

describe('proceso judicial', () => {
  const quien = { uid: 'u1', nombre: 'Vicente' };

  it('limpia espacios y pasa a mayúsculas', () => {
    expect(limpiarNumeroProceso(' 17230-2023 -01234g ')).toBe('17230-2023-01234G');
    expect(limpiarNumeroProceso(null)).toBe('');
  });

  it('acepta los formatos habituales', () => {
    expect(errorNumeroProceso('17230-2023-01234')).toBeNull();
    expect(errorNumeroProceso('17230202301234')).toBeNull();
    expect(errorNumeroProceso('17230-2023-01234G')).toBeNull();
  });

  it('rechaza vacío, muy corto o con caracteres raros', () => {
    expect(errorNumeroProceso('')).toBeTruthy();
    expect(errorNumeroProceso('   ')).toBeTruthy();
    expect(errorNumeroProceso('123')).toBeTruthy();
    expect(errorNumeroProceso('17230/2023/01234')).toBeTruthy();
    expect(errorNumeroProceso('1'.repeat(30))).toBeTruthy();
  });

  it('armarProceso sella quién y cuándo, y guarda la observación recortada', () => {
    const ahora = new Date(2026, 11, 22, 10);
    const p = armarProceso('17230 2023 01234', '  Citación pendiente  ', quien, ahora);
    expect(p.numero).toBe('172302023' + '01234');
    expect(p.observacion).toBe('Citación pendiente');
    expect(p.actualizadoPor).toEqual(quien);
    expect(p.fecha).toBe(ahora);
  });

  it('sin observación no guarda el campo; una larga se recorta', () => {
    expect('observacion' in armarProceso('17230202301234', '  ', quien)).toBeFalse();
    expect(armarProceso('17230202301234', 'x'.repeat(500), quien).observacion!.length).toBe(300);
  });
});
