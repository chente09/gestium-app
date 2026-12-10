import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';

import { NzCardModule } from 'ng-zorro-antd/card';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzDrawerModule } from 'ng-zorro-antd/drawer';
import { NzDescriptionsModule } from 'ng-zorro-antd/descriptions';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { NzBreadCrumbModule } from 'ng-zorro-antd/breadcrumb';
import { NzMessageService } from 'ng-zorro-antd/message';

import { AlianzaService } from '../../services/alianza/alianza.service';
import { RegistersService } from '../../services/registers/registers.service';
import {
  OperacionGuardada,
  ResumenCartera,
  anosMora,
  coincideBusqueda,
  fechaCorta,
  moneda,
  resumirCartera
} from '../../services/alianza/operaciones.util';
import { AlianzaTelefonosComponent } from './alianza-telefonos.component';

type Orden = 'total' | 'mora' | 'capital' | 'nombre';

// Bitácora de cobranza extrajudicial de Alianza del Valle (call center).
// Fase 1: cartera, búsqueda, ficha del socio y teléfonos. Las gestiones de
// llamada, acuerdos, metas e informes vienen en las fases siguientes.
@Component({
  selector: 'app-alianza-cobranza',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    NzCardModule,
    NzButtonModule,
    NzIconModule,
    NzInputModule,
    NzSelectModule,
    NzTableModule,
    NzTagModule,
    NzEmptyModule,
    NzDrawerModule,
    NzDescriptionsModule,
    NzAlertModule,
    NzToolTipModule,
    NzBreadCrumbModule,
    AlianzaTelefonosComponent
  ],
  templateUrl: './alianza-cobranza.component.html',
  styleUrl: './alianza-cobranza.component.css'
})
export class AlianzaCobranzaComponent implements OnInit {
  readonly moneda = moneda;
  readonly fechaCorta = fechaCorta;
  readonly anosMora = anosMora;
  readonly esAdmin: boolean;

  cargando = false;
  operaciones: OperacionGuardada[] = []; // solo activas
  visibles: OperacionGuardada[] = [];
  resumen: ResumenCartera = resumirCartera([]);
  ultimoCorte = '';

  consulta = '';
  filtroEstado: string | null = null;
  orden: Orden = 'total';
  estados: string[] = [];

  seleccionada: OperacionGuardada | null = null;

  constructor(
    private alianzaService: AlianzaService,
    registersService: RegistersService,
    private message: NzMessageService
  ) {
    this.esAdmin = registersService.isCurrentUserAdmin();
  }

  ngOnInit(): void {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando = true;
    try {
      const todas = await this.alianzaService.getOperaciones();
      this.operaciones = todas.filter(o => o.estadoGestion === 'activa');
      this.resumen = resumirCartera(this.operaciones);
      this.estados = Object.keys(this.resumen.porEstado).sort();
      this.ultimoCorte = this.operaciones.reduce((max, o) => (o.fechaCorte > max ? o.fechaCorte : max), '');
      this.filtrar();
      // Si la ficha abierta se actualizó (otro corte), se refresca con el dato nuevo.
      if (this.seleccionada) this.seleccionada = this.operaciones.find(o => o.operacion === this.seleccionada!.operacion) ?? null;
    } catch (error) {
      console.error('Error cargando la cartera:', error);
      this.message.error('No se pudo cargar la cartera.');
    } finally {
      this.cargando = false;
    }
  }

  filtrar(): void {
    const lista = this.operaciones.filter(o =>
      (!this.filtroEstado || o.estadoCredito === this.filtroEstado) && coincideBusqueda(o, this.consulta)
    );
    const por: Record<Orden, (a: OperacionGuardada, b: OperacionGuardada) => number> = {
      total: (a, b) => b.totalAtrasado - a.totalAtrasado,
      mora: (a, b) => b.diasMoraCapital - a.diasMoraCapital,
      capital: (a, b) => b.saldoCapital - a.saldoCapital,
      nombre: (a, b) => a.nombre.localeCompare(b.nombre)
    };
    this.visibles = lista.sort(por[this.orden]);
  }

  get totalVisible(): number {
    return this.visibles.reduce((s, o) => s + (o.totalAtrasado || 0), 0);
  }

  colorEstado(estado?: string): string {
    if (estado === 'CASTIGADA') return 'red';
    if (estado === 'VENCIDA') return 'orange';
    if (estado === 'RESOLUCION') return 'blue';
    return 'default';
  }

  abrir(op: OperacionGuardada): void {
    this.seleccionada = op;
  }

  cerrar(): void {
    this.seleccionada = null;
  }
}
