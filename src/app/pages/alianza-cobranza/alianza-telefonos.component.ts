import { Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';

import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { NzMessageService } from 'ng-zorro-antd/message';

import { AlianzaService } from '../../services/alianza/alianza.service';
import {
  ESTADOS_TELEFONO,
  EstadoTelefono,
  TelefonoContacto,
  agregarTelefono,
  normalizarTelefono
} from '../../services/alianza/operaciones.util';

// Teléfonos de una persona (titular o codeudor). No vienen en el Excel de la
// cooperativa: el equipo los consigue y los va agregando aquí. Se guardan por
// cédula, así que se ven igual desde cualquier operación de esa persona.
@Component({
  selector: 'app-alianza-telefonos',
  standalone: true,
  imports: [CommonModule, FormsModule, NzButtonModule, NzIconModule, NzInputModule, NzSelectModule, NzTagModule, NzPopconfirmModule, NzToolTipModule],
  template: `
    <div class="telefonos">
      <div class="cabecera">
        <b>{{ titulo }}</b>
        <span class="tenue">{{ nombre }} · {{ identificacion }}</span>
      </div>

      <div *ngIf="cargando" class="tenue">Cargando…</div>
      <div *ngIf="!cargando && telefonos.length === 0" class="tenue">Sin teléfonos todavía.</div>

      <div class="telefono" *ngFor="let t of telefonos; let i = index">
        <a class="numero" [href]="'tel:' + t.numero">{{ t.numero }}</a>
        <nz-select nzSize="small" class="estado" [ngModel]="t.estado" (ngModelChange)="cambiarEstado(i, $event)" [nzDisabled]="guardando">
          <nz-option *ngFor="let e of estados" [nzValue]="e.value" [nzLabel]="e.texto"></nz-option>
        </nz-select>
        <span class="tenue nota" *ngIf="t.nota">{{ t.nota }}</span>
        <span class="tenue autor" nz-tooltip [nzTooltipTitle]="'Agregado por ' + t.agregadoPor.nombre">{{ t.fecha | date: 'dd/MM/yy' }}</span>
        <button nz-button nzType="text" nzDanger nzSize="small" nz-popconfirm nzPopconfirmTitle="¿Quitar este número?" (nzOnConfirm)="quitar(i)" aria-label="Quitar número">
          <nz-icon nzType="delete"></nz-icon>
        </button>
      </div>

      <div class="nuevo">
        <input nz-input nzSize="small" class="input-numero" [(ngModel)]="nuevoNumero" placeholder="09XXXXXXXX o fijo 02XXXXXXX" (keyup.enter)="agregar()" />
        <input nz-input nzSize="small" class="input-nota" [(ngModel)]="nuevaNota" placeholder="Nota (opcional, ej. de la esposa)" (keyup.enter)="agregar()" />
        <button nz-button nzSize="small" nzType="primary" class="brand-btn" [nzLoading]="guardando" [disabled]="!nuevoNumero.trim()" (click)="agregar()">
          <nz-icon nzType="plus"></nz-icon> Agregar
        </button>
      </div>
    </div>
  `,
  styles: [`
    .telefonos { border: 1px solid #f0f0f0; border-radius: 6px; padding: 10px 12px; margin-bottom: 12px; }
    .cabecera { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; margin-bottom: 8px; }
    .tenue { color: rgba(0, 0, 0, 0.45); font-size: 12px; }
    .telefono { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 4px 0; border-bottom: 1px dashed #f0f0f0; }
    .numero { font-weight: 600; font-size: 15px; min-width: 110px; }
    .estado { width: 190px; }
    .nota { flex: 1 1 120px; }
    .nuevo { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .input-numero { width: 190px; }
    .input-nota { flex: 1 1 160px; }
  `]
})
export class AlianzaTelefonosComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) identificacion!: string;
  @Input({ required: true }) nombre!: string;
  @Input() titulo = 'Teléfonos';

  readonly estados = (Object.keys(ESTADOS_TELEFONO) as EstadoTelefono[]).map(value => ({ value, texto: ESTADOS_TELEFONO[value].texto }));

  telefonos: TelefonoContacto[] = [];
  cargando = true;
  guardando = false;
  nuevoNumero = '';
  nuevaNota = '';
  private sub?: Subscription;

  constructor(private alianzaService: AlianzaService, private message: NzMessageService) { }

  ngOnChanges(): void {
    this.sub?.unsubscribe();
    this.cargando = true;
    this.telefonos = [];
    this.sub = this.alianzaService.getContacto(this.identificacion).subscribe({
      next: c => { this.telefonos = c?.telefonos ?? []; this.cargando = false; },
      error: e => { console.error('Error leyendo teléfonos:', e); this.cargando = false; }
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  async agregar(): Promise<void> {
    const numero = normalizarTelefono(this.nuevoNumero);
    if (!numero) {
      this.message.warning('Número no válido: celular 09XXXXXXXX o fijo con código de provincia (02XXXXXXX).');
      return;
    }
    if (this.telefonos.some(t => t.numero === numero)) {
      this.message.info('Ese número ya está registrado.');
      return;
    }
    const nuevo: TelefonoContacto = { numero, estado: 'sin_verificar', agregadoPor: this.alianzaService.quien(), fecha: new Date() };
    if (this.nuevaNota.trim()) nuevo.nota = this.nuevaNota.trim();
    if (await this.guardar(agregarTelefono(this.telefonos, nuevo))) {
      this.nuevoNumero = '';
      this.nuevaNota = '';
    }
  }

  async cambiarEstado(i: number, estado: EstadoTelefono): Promise<void> {
    await this.guardar(this.telefonos.map((t, j) => (j === i ? { ...t, estado } : t)));
  }

  async quitar(i: number): Promise<void> {
    await this.guardar(this.telefonos.filter((_, j) => j !== i));
  }

  private async guardar(lista: TelefonoContacto[]): Promise<boolean> {
    this.guardando = true;
    try {
      await this.alianzaService.guardarTelefonos(this.identificacion, this.nombre, lista);
      return true;
    } catch (error) {
      console.error('Error guardando teléfonos:', error);
      this.message.error('No se pudieron guardar los teléfonos.');
      return false;
    } finally {
      this.guardando = false;
    }
  }
}
