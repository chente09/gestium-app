import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';

import { NzCardModule } from 'ng-zorro-antd/card';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzRadioModule } from 'ng-zorro-antd/radio';
import { NzDatePickerModule } from 'ng-zorro-antd/date-picker';
import { NzStatisticModule } from 'ng-zorro-antd/statistic';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzMessageService } from 'ng-zorro-antd/message';
import { NzBreadCrumbModule } from 'ng-zorro-antd/breadcrumb';

import { RegistersService } from '../../services/registers/registers.service';
import { GestionesAlianzaService } from '../../services/alianza/gestiones-alianza.service';
import { GestionAlianza, LISTA_RESULTADOS } from '../../services/alianza/gestiones.util';
import { AREA_ALIANZA, fechaCorta, fechaIso, moneda } from '../../services/alianza/operaciones.util';
import {
  IntegranteReporte,
  ReporteAlianza,
  construirReporte,
  diasEntre
} from '../../services/alianza/reporte.util';
import { exportarExcel as generarExcel, exportarPdf as generarPdf } from './reporte-alianza.export';

type Periodo = 'hoy' | 'ayer' | 'semana' | 'mes' | 'personalizado';

// Tope de días de un rango libre: acota las lecturas de Firestore de una
// sola consulta (una gestión = una lectura).
const MAX_DIAS_RANGO = 92;

@Component({
  selector: 'app-alianza-reportes',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    NzCardModule,
    NzButtonModule,
    NzIconModule,
    NzTagModule,
    NzTableModule,
    NzRadioModule,
    NzDatePickerModule,
    NzStatisticModule,
    NzEmptyModule,
    NzBreadCrumbModule
  ],
  templateUrl: './alianza-reportes.component.html',
  styleUrl: './alianza-reportes.component.css'
})
export class AlianzaReportesComponent implements OnInit, OnDestroy {
  readonly moneda = moneda;
  readonly fechaCorta = fechaCorta;

  periodo: Periodo = 'hoy';
  rango: Date[] = [];

  cargando = false;
  exportando: 'pdf' | 'excel' | null = null;
  reporte: ReporteAlianza | null = null;
  // Solo los resultados que aparecen en el período (columnas y etiquetas).
  resultados = LISTA_RESULTADOS;

  private gestiones: GestionAlianza[] = [];
  private integrantesBase: IntegranteReporte[] = [];
  private consulta?: Subscription;

  constructor(
    private gestionesService: GestionesAlianzaService,
    private registersService: RegistersService,
    private message: NzMessageService
  ) { }

  async ngOnInit(): Promise<void> {
    await this.cargarIntegrantes();
    this.cargar();
  }

  // El equipo activo del área: así el reporte también muestra a quien no
  // registró nada en el período.
  private async cargarIntegrantes(): Promise<void> {
    const usuarios = (await this.registersService.getUsersByArea(AREA_ALIANZA)).filter(u => u.activo);
    this.integrantesBase = usuarios.map(u => ({ uid: u.uid, nombre: u.displayName || u.nickname || u.email }));
  }

  ngOnDestroy(): void {
    this.consulta?.unsubscribe();
  }

  cambiarPeriodo(periodo: Periodo): void {
    this.periodo = periodo;
    if (periodo !== 'personalizado' || this.rango.length === 2) {
      this.cargar();
    } else {
      this.consulta?.unsubscribe();
      this.cargando = false;
      this.reporte = null;
    }
  }

  alCambiarRango(rango: Date[]): void {
    this.rango = rango;
    if (rango.length === 2) this.cargar();
  }

  readonly fechaFutura = (fecha: Date): boolean => fecha > new Date();

  private rangoDelPeriodo(): [string, string] | null {
    const hoy = new Date();
    const dia = (delta: number) => fechaIso(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + delta));

    switch (this.periodo) {
      case 'hoy':
        return [dia(0), dia(0)];
      case 'ayer':
        return [dia(-1), dia(-1)];
      case 'semana': {
        const lunes = -((hoy.getDay() + 6) % 7);
        return [dia(lunes), dia(lunes + 6)];
      }
      case 'mes':
        return [
          fechaIso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)),
          fechaIso(new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0))
        ];
      default:
        return this.rango.length === 2 ? [fechaIso(this.rango[0]), fechaIso(this.rango[1])] : null;
    }
  }

  // Queda escuchando: cada gestión que registra el equipo actualiza las cifras
  // sola. `Actualizar` vuelve a suscribirse (p. ej. si cambió el día).
  cargar(): void {
    const rango = this.rangoDelPeriodo();
    if (!rango) return;

    const [desde, hasta] = rango;
    if (diasEntre(desde, hasta) >= MAX_DIAS_RANGO) {
      this.message.warning(`El rango máximo es de ${MAX_DIAS_RANGO} días.`);
      return;
    }

    this.consulta?.unsubscribe();
    this.cargando = true;
    this.consulta = this.gestionesService.getGestionesPorRango(desde, hasta).subscribe({
      next: gestiones => {
        this.gestiones = gestiones;
        this.reporte = construirReporte(gestiones, this.integrantesBase, desde, hasta, fechaIso(new Date()));
        this.resultados = LISTA_RESULTADOS.filter(r => this.reporte!.totales.porResultado[r.value] > 0);
        this.cargando = false;
      },
      error: error => {
        console.error('Error cargando el reporte de Alianza:', error);
        this.message.error('No se pudo cargar el reporte.');
        this.cargando = false;
      }
    });
  }

  private get generadoPor(): string {
    const register = this.registersService.getCurrentRegister();
    return register?.displayName || register?.email || 'Usuario';
  }

  exportarPdf(): void {
    if (!this.reporte) return;

    this.exportando = 'pdf';
    try {
      generarPdf(this.reporte, this.generadoPor);
    } catch (error) {
      console.error('Error generando el PDF:', error);
      this.message.error('No se pudo generar el PDF.');
    } finally {
      this.exportando = null;
    }
  }

  async exportarExcel(): Promise<void> {
    if (!this.reporte) return;

    this.exportando = 'excel';
    try {
      await generarExcel(this.reporte, this.gestiones, this.generadoPor);
    } catch (error) {
      console.error('Error generando el Excel:', error);
      this.message.error('No se pudo generar el Excel.');
    } finally {
      this.exportando = null;
    }
  }

  trackByUid(_: number, i: IntegranteReporte): string {
    return i.uid;
  }
}
