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
  CODIGO_ECUADOR,
  CODIGO_OTRO,
  PAISES_TELEFONO,
  agregarTelefono,
  formatoTelefono,
  validarTelefono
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
        <a class="numero" [href]="'tel:' + t.numero">{{ formato(t.numero) }}</a>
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
        <nz-select nzSize="small" class="select-pais" [(ngModel)]="pais" (ngModelChange)="revisar()" [nzDropdownMatchSelectWidth]="false" aria-label="País">
          <nz-option *ngFor="let p of paises" [nzValue]="p.codigo" [nzLabel]="'+' + p.codigo + ' ' + p.nombre"></nz-option>
          <nz-option [nzValue]="codigoOtro" nzLabel="Otro código"></nz-option>
        </nz-select>
        <input *ngIf="pais === codigoOtro" nz-input nzSize="small" class="input-codigo" [(ngModel)]="otroCodigo" (ngModelChange)="revisar()"
          placeholder="+ código" maxlength="5" inputmode="tel" aria-label="Código del país" />
        <input nz-input nzSize="small" class="input-numero" [class.invalido]="nuevoNumero && error" [(ngModel)]="nuevoNumero" (ngModelChange)="revisar()"
          [placeholder]="pais === codigoEcuador ? '09XXXXXXXX o fijo 02XXXXXXX' : 'Número sin el código'" maxlength="20" inputmode="tel"
          (keyup.enter)="agregar()" aria-label="Número" />
        <input nz-input nzSize="small" class="input-nota" [(ngModel)]="nuevaNota" placeholder="Nota (opcional, ej. de la esposa)" maxlength="80" (keyup.enter)="agregar()" />
        <button nz-button nzSize="small" nzType="primary" class="brand-btn" [nzLoading]="guardando" [disabled]="!valido" (click)="agregar()">
          <nz-icon nzType="plus"></nz-icon> Agregar
        </button>
      </div>
      <div class="ayuda" *ngIf="nuevoNumero">
        <span *ngIf="error" class="error">{{ error }}</span>
        <span *ngIf="!error && valido" class="ok">Se guardará como {{ formato(valido) }}</span>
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
    .select-pais { width: 150px; }
    .input-codigo { width: 80px; }
    .input-numero { width: 190px; }
    .invalido { border-color: #ff4d4f; }
    .ayuda { margin-top: 4px; font-size: 12px; }
    .error { color: #cf1322; }
    .ok { color: #389e0d; }
    .brand-btn.ant-btn-primary:not([disabled]) { background-color: #001529; border-color: #001529; }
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
  readonly paises = PAISES_TELEFONO;
  readonly codigoEcuador = CODIGO_ECUADOR;
  readonly codigoOtro = CODIGO_OTRO;
  readonly formato = formatoTelefono;

  pais = CODIGO_ECUADOR;
  otroCodigo = '';
  nuevoNumero = '';
  nuevaNota = '';
  // Validación en vivo: número listo para guardar o el motivo por el que no.
  valido: string | null = null;
  error = '';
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

  revisar(): void {
    if (!this.nuevoNumero.trim()) {
      this.valido = null;
      this.error = '';
      return;
    }
    const r = validarTelefono(this.nuevoNumero, this.pais, this.otroCodigo);
    this.valido = r.numero ?? null;
    this.error = r.error ?? (this.valido && this.telefonos.some(t => t.numero === this.valido) ? 'Ese número ya está registrado.' : '');
    if (this.error) this.valido = null;
  }

  async agregar(): Promise<void> {
    this.revisar();
    const numero = this.valido;
    if (!numero) return;
    const nuevo: TelefonoContacto = { numero, estado: 'sin_verificar', agregadoPor: this.alianzaService.quien(), fecha: new Date() };
    if (this.nuevaNota.trim()) nuevo.nota = this.nuevaNota.trim();
    if (await this.guardar(agregarTelefono(this.telefonos, nuevo))) {
      this.nuevoNumero = '';
      this.nuevaNota = '';
      this.revisar();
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
