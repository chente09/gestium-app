// Lee el Excel de la cartera de Alianza del Valle en el navegador y devuelve
// las filas de la primera hoja visible para `leerCartera`.

import { Celda } from './operaciones.util';

function valorCelda(v: unknown): Celda {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const obj = v as any;
    if (obj.result !== undefined) return valorCelda(obj.result);
    if (obj.richText) return obj.richText.map((t: any) => t.text).join('');
    if (obj.text !== undefined) return obj.text;
    if (obj.error !== undefined) return null;
    return String(v);
  }
  return v as Celda;
}

export async function leerFilasExcel(archivo: File): Promise<Celda[][]> {
  // exceljs pesa bastante: se carga recién al importar.
  const modulo: any = await import('exceljs');
  const Workbook = modulo.Workbook ?? modulo.default?.Workbook;
  const libro = new Workbook();
  await libro.xlsx.load(await archivo.arrayBuffer());

  const hoja = libro.worksheets.find((h: any) => h.state === 'visible') ?? libro.worksheets[0];
  if (!hoja) return [];

  // El índice del arreglo es el número de fila del Excel menos 1, así los
  // avisos de filas inválidas citan la fila real.
  const filas: Celda[][] = [];
  hoja.eachRow({ includeEmpty: false }, (row: any) => {
    filas[row.number - 1] = (row.values as unknown[]).slice(1).map(valorCelda);
  });
  for (let i = 0; i < filas.length; i++) if (!filas[i]) filas[i] = [];
  return filas;
}
