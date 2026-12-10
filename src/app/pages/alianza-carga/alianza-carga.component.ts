import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';

import { NzCardModule } from 'ng-zorro-antd/card';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzCheckboxModule } from 'ng-zorro-antd/checkbox';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzCollapseModule } from 'ng-zorro-antd/collapse';
import { NzBreadCrumbModule } from 'ng-zorro-antd/breadcrumb';
import { NzMessageService } from 'ng-zorro-antd/message';

import { AlianzaService, CargaAlianza } from '../../services/alianza/alianza.service';
import { leerFilasExcel } from '../../services/alianza/lector-cartera';
import {
  LecturaCartera,
  OperacionGuardada,
  PlanCarga,
  armarPlan,
  fechaCorta,
  leerCartera,
  moneda
} from '../../services/alianza/operaciones.util';

// Carga del corte de cartera de Alianza del Valle (solo admin): leer el Excel,
// revisar el plan, aplicarlo y decidir qué hacer con lo que ya no vino.
@Component({
  selector: 'app-alianza-carga',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    NzCardModule,
    NzButtonModule,
    NzIconModule,
    NzInputModule,
    NzTableModule,
    NzTagModule,
    NzAlertModule,
    NzEmptyModule,
    NzCheckboxModule,
    NzPopconfirmModule,
    NzCollapseModule,
    NzBreadCrumbModule
  ],
  templateUrl: './alianza-carga.component.html',
  styleUrl: './alianza-carga.component.css'
})
export class AlianzaCargaComponent implements OnInit {
  readonly moneda = moneda;
  readonly fechaCorta = fechaCorta;

  archivo: File | null = null;
  leyendo = false;
  lectura: LecturaCartera | null = null;
  fechaCorteManual = '';
  plan: PlanCarga | null = null;
  aplicando = false;

  operaciones: OperacionGuardada[] = [];
  cargandoOperaciones = false;
  cargas: CargaAlianza[] = [];

  // Revisión de las que ya no vinieron en el corte
  seleccionadas = new Set<string>();
  motivoArchivo = '';
  archivando = false;

  constructor(private alianzaService: AlianzaService, private message: NzMessageService) { }

  ngOnInit(): void {
    void this.recargar();
  }

  async recargar(): Promise<void> {
    this.cargandoOperaciones = true;
    try {
      [this.operaciones, this.cargas] = await Promise.all([this.alianzaService.getOperaciones(), this.alianzaService.getCargas()]);
      this.seleccionadas.clear();
    } catch (error) {
      console.error('Error leyendo la cartera:', error);
      this.message.error('No se pudo leer la cartera guardada.');
    } finally {
      this.cargandoOperaciones = false;
    }
  }

  get fechaCorte(): string {
    return this.lectura?.fechaCorte || this.fechaCorteManual;
  }

  get porRevisar(): OperacionGuardada[] {
    return this.operaciones.filter(o => o.estadoGestion === 'activa' && o.ausenteDesdeCorte);
  }

  get archivadas(): OperacionGuardada[] {
    return this.operaciones.filter(o => o.estadoGestion === 'archivada');
  }

  // ----- Leer y planear
  elegirArchivo(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    this.archivo = input.files?.[0] ?? null;
    this.lectura = null;
    this.plan = null;
  }

  async leer(): Promise<void> {
    if (!this.archivo) return;
    this.leyendo = true;
    try {
      const filas = await leerFilasExcel(this.archivo);
      this.lectura = leerCartera(filas);
      this.plan = this.lectura.operaciones.length
        ? armarPlan(this.lectura.operaciones, this.alianzaService.existentesDe(this.operaciones))
        : null;
    } catch (error) {
      console.error('Error leyendo el Excel:', error);
      this.message.error('No se pudo leer el archivo. ¿Es un .xlsx válido?');
    } finally {
      this.leyendo = false;
    }
  }

  get puedeAplicar(): boolean {
    return !!this.plan && !!this.fechaCorte && !this.aplicando
      && (this.plan.nuevas.length + this.plan.actualizadas.length + this.plan.archivadasQueVolvieron.length) > 0;
  }

  async aplicar(): Promise<void> {
    if (!this.plan || !this.lectura || !this.puedeAplicar) return;
    this.aplicando = true;
    try {
      await this.alianzaService.aplicarCarga(this.plan, {
        fechaCorte: this.fechaCorte,
        archivo: this.archivo?.name ?? '',
        invalidas: this.lectura.invalidas.length
      });
      this.message.success(`Corte ${fechaCorta(this.fechaCorte)} cargado.`);
      this.archivo = null;
      this.lectura = null;
      this.plan = null;
      await this.recargar();
    } catch (error) {
      console.error('Error aplicando la carga:', error);
      this.message.error('No se pudo aplicar la carga. Puede haber quedado a medias: vuelve a leer el archivo y aplícalo otra vez.');
    } finally {
      this.aplicando = false;
    }
  }

  // ----- Archivar / reactivar
  alternar(operacion: string, marcada: boolean): void {
    if (marcada) this.seleccionadas.add(operacion);
    else this.seleccionadas.delete(operacion);
  }

  alternarTodas(marcar: boolean): void {
    this.seleccionadas = new Set(marcar ? this.porRevisar.map(o => o.operacion) : []);
  }

  async archivarSeleccionadas(): Promise<void> {
    if (this.seleccionadas.size === 0) return;
    this.archivando = true;
    try {
      await this.alianzaService.archivar([...this.seleccionadas], this.motivoArchivo);
      this.message.success(`${this.seleccionadas.size} operación(es) archivadas.`);
      this.motivoArchivo = '';
      await this.recargar();
    } catch (error) {
      console.error('Error archivando:', error);
      this.message.error('No se pudieron archivar.');
    } finally {
      this.archivando = false;
    }
  }

  async reactivar(op: OperacionGuardada): Promise<void> {
    try {
      await this.alianzaService.reactivar(op.operacion);
      this.message.success('Operación reactivada.');
      await this.recargar();
    } catch (error) {
      console.error('Error reactivando:', error);
      this.message.error('No se pudo reactivar.');
    }
  }
}
