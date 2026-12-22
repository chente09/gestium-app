import { formatDate } from '@angular/common';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { saveAs } from 'file-saver';

import { GestionAlianza, LISTA_RESULTADOS, RESULTADOS } from '../../services/alianza/gestiones.util';
import { fechaCorta, moneda } from '../../services/alianza/operaciones.util';
import { CifrasGestion, ReporteAlianza } from '../../services/alianza/reporte.util';

const COLUMNAS = ['Gestiones', 'Contactos efectivos', 'Contactabilidad %', 'Promesas', 'Monto prometido', 'Operaciones distintas', 'Dias activos', 'Prom./dia'];

function fila(c: CifrasGestion): number[] {
  return [c.gestiones, c.contactosEfectivos, c.contactabilidad, c.promesas, c.montoPrometido, c.operacionesDistintas, c.diasActivos, c.promedioPorDiaActivo];
}

function textoPeriodo(r: ReporteAlianza): string {
  return r.desde === r.hasta ? fechaCorta(r.desde) : `${fechaCorta(r.desde)} a ${fechaCorta(r.hasta)}`;
}

function nombreArchivo(r: ReporteAlianza, extension: string): string {
  const periodo = r.desde === r.hasta ? r.desde : `${r.desde} a ${r.hasta}`;
  return `Informe de gestion Alianza del Valle ${periodo}.${extension}`;
}

export function exportarPdf(reporte: ReporteAlianza, generadoPor: string): void {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  pdf.setFontSize(14);
  pdf.text('Informe de gestion - Alianza del Valle', 14, 15);
  pdf.setFontSize(9);
  pdf.text(`Periodo: ${textoPeriodo(reporte)}`, 14, 21);
  pdf.text(`Generado por ${generadoPor} el ${formatDate(new Date(), 'dd/MM/yyyy HH:mm', 'en-US')}`, 14, 26);

  const estilo = {
    theme: 'striped' as const,
    styles: { fontSize: 8 },
    headStyles: { fillColor: [0, 21, 41] as [number, number, number] }
  };
  const seccion = (titulo: string): number => {
    let y: number = ((pdf as any).lastAutoTable?.finalY ?? 26) + 9;
    if (y > pdf.internal.pageSize.getHeight() - 30) {
      pdf.addPage();
      y = 15;
    }
    pdf.setFontSize(10);
    pdf.text(titulo, 14, y);
    return y + 3;
  };
  const dinero = (c: CifrasGestion) => fila(c).map((v, i) => (i === 4 ? moneda(v) : v));

  autoTable(pdf, {
    ...estilo,
    startY: seccion('Resumen por persona'),
    head: [['Persona', ...COLUMNAS]],
    body: [
      ...reporte.integrantes.map(p => [p.nombre, ...dinero(p)]),
      // Los días activos y el promedio del equipo no son suma de los de arriba.
      ['Total', ...dinero(reporte.totales)]
    ]
  });

  autoTable(pdf, {
    ...estilo,
    startY: seccion('Gestiones por resultado'),
    head: [['Resultado', ...reporte.integrantes.map(p => p.nombre), 'Total']],
    body: LISTA_RESULTADOS
      .filter(r => reporte.totales.porResultado[r.value] > 0)
      .map(r => [r.texto, ...reporte.integrantes.map(p => p.porResultado[r.value]), reporte.totales.porResultado[r.value]])
  });

  autoTable(pdf, {
    ...estilo,
    startY: seccion('Gestiones por dia'),
    head: [['Fecha', ...reporte.integrantes.map(p => p.nombre), 'Total']],
    body: reporte.dias.map(dia => [
      fechaCorta(dia),
      ...reporte.integrantes.map(p => reporte.matriz[dia][p.uid] || '-'),
      reporte.totalesPorDia[dia]
    ])
  });

  pdf.save(nombreArchivo(reporte, 'pdf'));
}

export async function exportarExcel(reporte: ReporteAlianza, gestiones: GestionAlianza[], generadoPor: string): Promise<void> {
  // exceljs pesa bastante: se carga recién al exportar.
  const modulo: any = await import('exceljs');
  const Workbook = modulo.Workbook ?? modulo.default?.Workbook;
  const libro = new Workbook();
  libro.creator = generadoPor;
  libro.created = new Date();

  const encabezado = (hoja: any) => {
    const f = hoja.getRow(1);
    f.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    f.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF001529' } };
    hoja.views = [{ state: 'frozen', ySplit: 1 }];
  };

  const personas = libro.addWorksheet('Por persona');
  personas.addRow(['Persona', ...COLUMNAS, ...LISTA_RESULTADOS.map(r => r.texto)]);
  for (const p of reporte.integrantes) {
    personas.addRow([p.nombre, ...fila(p), ...LISTA_RESULTADOS.map(r => p.porResultado[r.value])]);
  }
  personas.addRow(['Total', ...fila(reporte.totales), ...LISTA_RESULTADOS.map(r => reporte.totales.porResultado[r.value])]).font = { bold: true };
  personas.getColumn(1).width = 30;
  personas.getColumn(6).numFmt = '"$"#,##0.00';
  encabezado(personas);

  const porDia = libro.addWorksheet('Por día');
  porDia.addRow(['Fecha', ...reporte.integrantes.map(p => p.nombre), 'Total']);
  for (const dia of reporte.dias) {
    porDia.addRow([fechaCorta(dia), ...reporte.integrantes.map(p => reporte.matriz[dia][p.uid]), reporte.totalesPorDia[dia]]);
  }
  porDia.getColumn(1).width = 14;
  encabezado(porDia);

  const detalle = libro.addWorksheet('Detalle');
  detalle.columns = [
    { header: 'Fecha', width: 12 },
    { header: 'Hora', width: 8 },
    { header: 'Persona', width: 28 },
    { header: 'Operación', width: 16 },
    { header: 'Cédula', width: 14 },
    { header: 'Deudor', width: 34 },
    { header: 'Resultado', width: 24 },
    { header: 'Teléfono', width: 16 },
    { header: 'Observación', width: 60 },
    { header: 'Observación general', width: 24 },
    { header: 'Fecha promesa', width: 14 },
    { header: 'Monto prometido', width: 16, style: { numFmt: '"$"#,##0.00' } }
  ];
  for (const g of [...gestiones].sort((a, b) => a.fecha.getTime() - b.fecha.getTime())) {
    const f = detalle.addRow([
      fechaCorta(g.fechaDia),
      formatDate(g.fecha, 'HH:mm', 'en-US'),
      g.realizadoPor.nombre,
      g.operacion,
      g.identificacion,
      g.nombre,
      RESULTADOS[g.resultado]?.texto ?? g.resultado,
      g.telefono ?? '',
      g.observacion,
      g.observacionGeneral ?? '',
      g.promesa ? fechaCorta(g.promesa.fecha) : '',
      g.promesa?.monto ?? ''
    ]);
    f.getCell(9).alignment = { wrapText: true, vertical: 'top' };
  }
  encabezado(detalle);

  const buffer = await libro.xlsx.writeBuffer();
  saveAs(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    nombreArchivo(reporte, 'xlsx')
  );
}
