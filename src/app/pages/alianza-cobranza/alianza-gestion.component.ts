import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription, combineLatest, of } from 'rxjs';

import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzCardModule } from 'ng-zorro-antd/card';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzInputNumberModule } from 'ng-zorro-antd/input-number';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzRadioModule } from 'ng-zorro-antd/radio';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzDatePickerModule } from 'ng-zorro-antd/date-picker';
import { NzMessageService } from 'ng-zorro-antd/message';

import { AlianzaService } from '../../services/alianza/alianza.service';
import { GestionesAlianzaService } from '../../services/alianza/gestiones-alianza.service';
import { RegistersService } from '../../services/registers/registers.service';
import { AreaActivity } from '../../services/areaActivities/area-activities.service';
import {
  ContactoAlianza,
  ESTADOS_TELEFONO,
  OperacionGuardada,
  fechaCorta,
  fechaIso,
  formatoTelefono,
  moneda
} from '../../services/alianza/operaciones.util';
import {
  FormGestion,
  GRUPOS_RESULTADO,
  GestionAlianza,
  RESULTADOS,
  ResultadoLlamada,
  armarGestion,
  errorFechaRecordatorio,
  esFinDeSemana,
  puedeModificar,
  ultimaObservacionGeneral,
  validarGestion
} from '../../services/alianza/gestiones.util';

export interface EventoGestion {
  operacion: string;
  siguiente: boolean;
}

interface OpcionTelefono {
  numero: string;
  etiqueta: string;
  quien: 'titular' | 'codeudor';
}

// Tarjetas de la ficha de Alianza: teléfonos (proyectados desde la página),
// seguimientos abiertos, nueva gestión e historial de gestiones.
@Component({
  selector: 'app-alianza-gestion',
  standalone: true,
  imports: [
    CommonModule, FormsModule, NzButtonModule, NzCardModule, NzIconModule, NzInputModule, NzInputNumberModule,
    NzSelectModule, NzRadioModule, NzFormModule, NzTagModule, NzAlertModule, NzPopconfirmModule, NzToolTipModule, NzEmptyModule, NzDatePickerModule
  ],
  template: `
    <!-- Teléfonos primero: es lo que se necesita para llamar y para registrar la gestión -->
    <ng-content select="[telefonos]"></ng-content>

    <!-- Seguimientos abiertos: si alguien ya tiene uno agendado, se ve acá -->
    <nz-card *ngIf="recordatorios.length" class="ficha-card" [nzTitle]="'Seguimientos abiertos (' + recordatorios.length + ')'" [nzBodyStyle]="{ padding: '12px 16px' }">
      <div class="recordatorio" *ngFor="let r of recordatorios" [class.vencido]="vencido(r)">
        <nz-icon [nzType]="r.titulo.startsWith('Promesa') ? 'dollar' : 'phone'"></nz-icon>
        <div class="rec-texto">
          <b>{{ r.fechaLimite | date: 'dd/MM/yyyy' }}</b> · {{ r.titulo.startsWith('Promesa') ? 'Promesa de pago' : 'Volver a llamar' }}
          <div class="tenue">{{ r.descripcion }} · {{ r.responsableNombre }}</div>
        </div>
        <nz-date-picker nzSize="small" class="input-fecha" nzFormat="dd/MM/yyyy" nzPlaceHolder="Reprogramar" [nzDisabledDate]="noHabil"
          [ngModel]="null" (ngModelChange)="reprogramar(r, $event)" aria-label="Reprogramar"></nz-date-picker>
        <button nz-button nzSize="small" (click)="completar(r)" [nzLoading]="ocupado === r.id">
          <nz-icon nzType="check"></nz-icon> Cumplido
        </button>
      </div>
    </nz-card>

    <nz-card class="ficha-card" nzTitle="Nueva gestión" [nzBodyStyle]="{ padding: '16px' }">
      <div nz-form nzLayout="vertical">
        <nz-form-item>
          <nz-form-label>Resultado de la llamada</nz-form-label>
          <nz-form-control>
            <div class="grupo" *ngFor="let grupo of grupos">
              <span class="grupo-titulo">{{ grupo.titulo }}</span>
              <nz-radio-group nzButtonStyle="solid" nzSize="small" class="radios" [ngModel]="form.resultado" (ngModelChange)="elegir($event)">
                <label nz-radio-button *ngFor="let r of grupo.resultados" [nzValue]="r">{{ texto(r) }}</label>
              </nz-radio-group>
            </div>
          </nz-form-control>
        </nz-form-item>

        <ng-container *ngIf="form.resultado">
          <div class="form-grid">
            <nz-form-item>
              <nz-form-label>Número al que llamaste</nz-form-label>
              <nz-form-control>
                <nz-select [(ngModel)]="form.telefono" nzAllowClear nzPlaceHolder="Elegir número" [nzNotFoundContent]="'Agrega primero los teléfonos'">
                  <nz-option *ngFor="let t of opcionesTelefono" [nzValue]="t.numero" [nzLabel]="t.etiqueta"></nz-option>
                </nz-select>
              </nz-form-control>
            </nz-form-item>

            <ng-container *ngIf="requiere === 'promesa'">
              <nz-form-item>
                <nz-form-label nzRequired>Monto prometido</nz-form-label>
                <nz-form-control>
                  <nz-input-number class="ancho" [(ngModel)]="form.promesaMonto" [nzMin]="0.01" [nzStep]="10" nzPlaceHolder="$"></nz-input-number>
                </nz-form-control>
              </nz-form-item>
              <nz-form-item>
                <nz-form-label nzRequired>Fecha de pago</nz-form-label>
                <nz-form-control>
                  <nz-date-picker class="ancho" nzFormat="dd/MM/yyyy" nzPlaceHolder="Lunes a viernes" [nzDisabledDate]="noHabil"
                    [ngModel]="fechaPromesa" (ngModelChange)="cambiarPromesa($event)"></nz-date-picker>
                </nz-form-control>
              </nz-form-item>
            </ng-container>

            <nz-form-item>
              <nz-form-label [nzRequired]="requiere === 'rellamada'">{{ requiere === 'rellamada' ? 'Volver a llamar el' : 'Próxima llamada (opcional)' }}</nz-form-label>
              <nz-form-control>
                <nz-date-picker class="ancho" nzFormat="dd/MM/yyyy" nzPlaceHolder="Lunes a viernes" [nzDisabledDate]="noHabil"
                  [ngModel]="fechaRellamada" (ngModelChange)="cambiarRellamada($event)"></nz-date-picker>
              </nz-form-control>
            </nz-form-item>
          </div>

          <nz-form-item>
            <nz-form-label nzRequired>Observación</nz-form-label>
            <nz-form-control>
              <textarea nz-input rows="3" [(ngModel)]="form.observacion" placeholder="¿Qué pasó en la llamada?"></textarea>
            </nz-form-control>
          </nz-form-item>

          <nz-form-item>
            <nz-form-label>Estado del caso</nz-form-label>
            <nz-form-control nzExtra="Resumen de todo el caso; se mantiene el último si no cambió.">
              <input nz-input [(ngModel)]="form.observacionGeneral" placeholder="Ej. NEGOCIACIÓN, ACUERDO DE PAGO…" />
            </nz-form-control>
          </nz-form-item>

          <nz-alert *ngIf="errores.length" class="errores" nzType="warning" nzShowIcon [nzMessage]="errores.join(' ')"></nz-alert>

          <div class="acciones">
            <button nz-button nzType="primary" class="brand-btn" [nzLoading]="guardando === 'quedar'" [disabled]="!!guardando" (click)="guardar(false)">
              <nz-icon nzType="save"></nz-icon> Registrar gestión
            </button>
            <button nz-button *ngIf="hayMas" [nzLoading]="guardando === 'siguiente'" [disabled]="!!guardando" (click)="guardar(true)">
              Registrar y siguiente <nz-icon nzType="right"></nz-icon>
            </button>
            <button nz-button nzType="text" (click)="limpiar()">Cancelar</button>
          </div>
        </ng-container>
      </div>
    </nz-card>

    <nz-card class="ficha-card" [nzTitle]="'Historial de gestiones (' + gestiones.length + ')'" [nzBodyStyle]="{ padding: '0 16px' }">
      <nz-empty *ngIf="gestiones.length === 0" class="vacio" nzNotFoundContent="Todavía no hay gestiones para esta operación."></nz-empty>
      <div class="gestion" *ngFor="let g of gestiones">
        <div class="g-cabecera">
          <nz-tag [nzColor]="def(g.resultado).color">{{ def(g.resultado).texto }}</nz-tag>
          <span class="g-fecha">{{ g.fecha | date: 'dd/MM/yyyy HH:mm' }}</span>
          <span class="tenue">· {{ g.realizadoPor.nombre }}</span>
          <span class="tenue" *ngIf="g.telefono">· {{ formatoTelefono(g.telefono) }}</span>
          <nz-icon *ngIf="g.editadoPor" nzType="edit" class="tenue" nz-tooltip [nzTooltipTitle]="'Corregida por ' + g.editadoPor.nombre"></nz-icon>
          <span class="espacio"></span>
          <ng-container *ngIf="puede(g)">
            <button nz-button nzType="text" nzSize="small" (click)="editar(g)" aria-label="Corregir"><nz-icon nzType="edit"></nz-icon></button>
            <button nz-button nzType="text" nzDanger nzSize="small" nz-popconfirm
              nzPopconfirmTitle="¿Eliminar esta gestión y sus recordatorios?" (nzOnConfirm)="eliminar(g)" aria-label="Eliminar">
              <nz-icon nzType="delete"></nz-icon>
            </button>
          </ng-container>
        </div>
        <ng-container *ngIf="editando?.id !== g.id; else edicion">
          <div class="g-obs">{{ g.observacion }}</div>
          <div class="g-extra" *ngIf="g.promesa || g.proximaLlamada || g.observacionGeneral">
            <span *ngIf="g.promesa"><nz-icon nzType="dollar"></nz-icon> Promesa {{ moneda(g.promesa.monto) }} para el {{ fechaCorta(g.promesa.fecha) }}</span>
            <span *ngIf="g.proximaLlamada"><nz-icon nzType="phone"></nz-icon> Llamar el {{ fechaCorta(g.proximaLlamada) }}</span>
            <span *ngIf="g.observacionGeneral">Estado del caso: <b>{{ g.observacionGeneral }}</b></span>
          </div>
        </ng-container>
        <ng-template #edicion>
          <textarea nz-input rows="2" [(ngModel)]="edicionObs"></textarea>
          <input nz-input class="mt" [(ngModel)]="edicionGeneral" placeholder="Estado del caso" />
          <div class="acciones">
            <button nz-button nzSize="small" nzType="primary" class="brand-btn" [nzLoading]="!!guardando" (click)="guardarEdicion()">Guardar</button>
            <button nz-button nzSize="small" nzType="text" (click)="editando = null">Cancelar</button>
          </div>
        </ng-template>
      </div>
    </nz-card>
  `,
  styles: [`
    :host { display: block; }
    nz-card { box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08); border-radius: 8px; }
    .ficha-card { display: block; margin-bottom: 16px; }
    .tenue { color: rgba(0, 0, 0, 0.45); font-size: 12px; }
    .brand-btn.ant-btn-primary { background-color: #001529; border-color: #001529; }
    .brand-btn.ant-btn-primary:hover, .brand-btn.ant-btn-primary:focus { background-color: #002140; border-color: #002140; }
    .recordatorio { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; margin-bottom: 6px; border: 1px solid #d3adf7; background: #f9f0ff; border-radius: 6px; }
    .recordatorio.vencido { border-color: #ffa39e; background: #fff1f0; }
    .rec-texto { flex: 1 1 220px; }
    .input-fecha { width: 140px; }
    .grupo { display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; }
    .grupo-titulo { font-size: 12px; color: rgba(0, 0, 0, 0.45); }
    .radios { display: flex; flex-wrap: wrap; gap: 4px; }
    .radios label { border-radius: 6px; border-inline-start-width: 1px; }
    .radios label::before { display: none; }
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); column-gap: 12px; }
    .ancho { width: 100%; }
    .errores { margin-bottom: 12px; }
    .acciones { display: flex; flex-wrap: wrap; gap: 8px; }
    .vacio { margin: 16px 0; }
    .gestion { border-bottom: 1px solid #f0f0f0; padding: 10px 0; }
    .gestion:last-child { border-bottom: none; }
    .g-cabecera { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 13px; }
    .g-fecha { font-weight: 500; }
    .espacio { flex: 1; }
    .g-obs { margin: 6px 0 2px; white-space: pre-wrap; }
    .g-extra { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 12px; color: rgba(0, 0, 0, 0.6); }
    .mt { margin: 6px 0; }
  `]
})
export class AlianzaGestionComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) operacion!: OperacionGuardada;
  // Si hay un caso después en la lista (habilita "Registrar y siguiente").
  @Input() hayMas = false;
  @Output() cambio = new EventEmitter<EventoGestion>();

  readonly grupos = GRUPOS_RESULTADO;
  readonly moneda = moneda;
  readonly fechaCorta = fechaCorta;
  readonly formatoTelefono = formatoTelefono;
  readonly esAdmin: boolean;
  readonly uid: string;
  hoy: string;

  form: FormGestion = this.vacio('');
  errores: string[] = [];
  guardando: 'quedar' | 'siguiente' | 'edicion' | null = null;
  ocupado: string | null = null;

  gestiones: GestionAlianza[] = [];
  recordatorios: AreaActivity[] = [];
  private contactos: { titular: ContactoAlianza | null; codeudor: ContactoAlianza | null } = { titular: null, codeudor: null };
  opcionesTelefono: OpcionTelefono[] = [];

  editando: GestionAlianza | null = null;
  edicionObs = '';
  edicionGeneral = '';

  private subs: Subscription[] = [];
  private operacionActual = '';

  constructor(
    private gestionesService: GestionesAlianzaService,
    private alianzaService: AlianzaService,
    registersService: RegistersService,
    private message: NzMessageService
  ) {
    this.esAdmin = registersService.isCurrentUserAdmin();
    this.uid = registersService.getCurrentRegister()?.uid ?? '';
    this.hoy = this.gestionesService.hoy();
  }

  ngOnChanges(): void {
    // La operación se reemplaza al releerla tras una gestión: solo se
    // reinicia si cambió de caso.
    if (this.operacion.operacion === this.operacionActual) return;
    this.operacionActual = this.operacion.operacion;
    this.subs.forEach(s => s.unsubscribe());
    this.gestiones = [];
    this.recordatorios = [];
    this.opcionesTelefono = [];
    this.editando = null;
    this.form = this.vacio('');
    this.errores = [];

    const op = this.operacion;
    let primera = true;
    this.subs = [
      this.gestionesService.getGestiones(op.operacion).subscribe({
        next: g => {
          this.gestiones = g;
          if (primera && !this.form.resultado) this.form.observacionGeneral = ultimaObservacionGeneral(g);
          primera = false;
        },
        error: e => console.error('Error leyendo gestiones:', e)
      }),
      this.gestionesService.getRecordatoriosDeOperacion(op.operacion).subscribe({
        next: r => (this.recordatorios = r),
        error: e => console.error('Error leyendo recordatorios:', e)
      }),
      combineLatest([
        this.alianzaService.getContacto(op.identificacion),
        op.codeudor?.identificacion ? this.alianzaService.getContacto(op.codeudor.identificacion) : of(null)
      ]).subscribe({
        next: ([titular, codeudor]) => {
          this.contactos = { titular, codeudor };
          this.opcionesTelefono = [
            ...(titular?.telefonos ?? []).map(t => ({ numero: t.numero, quien: 'titular' as const, etiqueta: `${formatoTelefono(t.numero)} · titular · ${ESTADOS_TELEFONO[t.estado].texto}` })),
            ...(codeudor?.telefonos ?? []).map(t => ({ numero: t.numero, quien: 'codeudor' as const, etiqueta: `${formatoTelefono(t.numero)} · codeudor · ${ESTADOS_TELEFONO[t.estado].texto}` }))
          ];
        },
        error: e => console.error('Error leyendo teléfonos:', e)
      })
    ];
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  // Calendarios: solo días hábiles (la agenda muestra lunes a viernes) y de
  // hoy en adelante. Función flecha: el datepicker la llama sin `this`.
  readonly noHabil = (d: Date): boolean => {
    const iso = fechaIso(d);
    return iso < this.gestionesService.hoy() || esFinDeSemana(iso);
  };

  // El calendario necesita el MISMO objeto Date entre revisiones: si se le
  // pasara uno nuevo en cada ciclo (new Date en la plantilla) se actualizaría
  // sin parar y cuelga la pantalla. Por eso se guardan aparte del formulario.
  fechaPromesa: Date | null = null;
  fechaRellamada: Date | null = null;

  cambiarPromesa(d: Date | null): void {
    this.fechaPromesa = d;
    this.form.promesaFecha = d ? fechaIso(d) : null;
  }

  cambiarRellamada(d: Date | null): void {
    this.fechaRellamada = d;
    this.form.proximaLlamada = d ? fechaIso(d) : null;
  }

  private vacio(observacionGeneral: string): FormGestion {
    this.fechaPromesa = null;
    this.fechaRellamada = null;
    return { resultado: null, telefono: null, observacion: '', observacionGeneral, promesaFecha: null, promesaMonto: null, proximaLlamada: null };
  }

  get requiere(): string | undefined {
    return this.form.resultado ? RESULTADOS[this.form.resultado].requiere : undefined;
  }

  def(r: ResultadoLlamada) {
    return RESULTADOS[r];
  }

  texto(r: ResultadoLlamada): string {
    return RESULTADOS[r].texto;
  }

  elegir(r: ResultadoLlamada): void {
    this.form.resultado = r;
    this.errores = [];
    // Si hay un solo número, se elige solo.
    if (!this.form.telefono && this.opcionesTelefono.length === 1) this.form.telefono = this.opcionesTelefono[0].numero;
  }

  limpiar(): void {
    this.form = this.vacio(ultimaObservacionGeneral(this.gestiones));
    this.errores = [];
  }

  async guardar(siguiente: boolean): Promise<void> {
    this.hoy = this.gestionesService.hoy();
    this.errores = validarGestion(this.form, this.hoy);
    if (this.errores.length) return;

    this.guardando = siguiente ? 'siguiente' : 'quedar';
    try {
      const op = this.operacion;
      const g = armarGestion(this.form, op, this.alianzaService.quien(), new Date());
      // Teléfonos de la persona dueña del número usado (para marcar su estado).
      const opcion = this.opcionesTelefono.find(t => t.numero === this.form.telefono);
      const contacto = opcion?.quien === 'codeudor' ? this.contactos.codeudor : this.contactos.titular;
      const telefonos = opcion && contacto
        ? { identificacion: contacto.identificacion, nombre: contacto.nombre, telefonos: contacto.telefonos }
        : null;

      const { avisos } = await this.gestionesService.registrar(g, telefonos);
      avisos.forEach(a => this.message.warning(a));
      this.message.success('Gestión registrada.');
      this.form = this.vacio(g.observacionGeneral ?? this.form.observacionGeneral ?? '');
      this.cambio.emit({ operacion: op.operacion, siguiente });
    } catch (error) {
      console.error('Error registrando la gestión:', error);
      this.message.error('No se pudo registrar la gestión.');
    } finally {
      this.guardando = null;
    }
  }

  puede(g: GestionAlianza): boolean {
    return puedeModificar(g, this.uid, this.esAdmin, this.gestionesService.hoy());
  }

  editar(g: GestionAlianza): void {
    this.editando = g;
    this.edicionObs = g.observacion;
    this.edicionGeneral = g.observacionGeneral ?? '';
  }

  async guardarEdicion(): Promise<void> {
    if (!this.editando?.id || !this.edicionObs.trim()) {
      this.message.warning('La observación no puede quedar vacía.');
      return;
    }
    this.guardando = 'edicion';
    try {
      await this.gestionesService.corregir(this.editando.id, { observacion: this.edicionObs, observacionGeneral: this.edicionGeneral }, this.operacion.operacion);
      this.editando = null;
      this.cambio.emit({ operacion: this.operacion.operacion, siguiente: false });
    } catch (error) {
      console.error('Error corrigiendo la gestión:', error);
      this.message.error('No se pudo corregir la gestión.');
    } finally {
      this.guardando = null;
    }
  }

  async eliminar(g: GestionAlianza): Promise<void> {
    try {
      await this.gestionesService.eliminar(g);
      this.message.success('Gestión eliminada.');
      this.cambio.emit({ operacion: g.operacion, siguiente: false });
    } catch (error) {
      console.error('Error eliminando la gestión:', error);
      this.message.error('No se pudo eliminar la gestión.');
    }
  }

  vencido(r: AreaActivity): boolean {
    const inicio = new Date();
    inicio.setHours(0, 0, 0, 0);
    return r.fechaLimite.getTime() < inicio.getTime();
  }

  async completar(r: AreaActivity): Promise<void> {
    if (!r.id) return;
    this.ocupado = r.id;
    try {
      await this.gestionesService.completarRecordatorio(r.id);
    } catch (error) {
      console.error('Error completando recordatorio:', error);
      this.message.error('No se pudo marcar como cumplido.');
    } finally {
      this.ocupado = null;
    }
  }

  async reprogramar(r: AreaActivity, fecha: Date | null): Promise<void> {
    if (!r.id || !fecha) return;
    const iso = fechaIso(fecha);
    const error = errorFechaRecordatorio(iso, this.gestionesService.hoy(), 'La nueva fecha');
    if (error) {
      this.message.warning(error);
      return;
    }
    try {
      await this.gestionesService.reprogramarRecordatorio(r.id, iso);
      this.message.success(`Reprogramado para el ${fechaCorta(iso)}.`);
    } catch (error) {
      console.error('Error reprogramando:', error);
      this.message.error('No se pudo reprogramar.');
    }
  }
}
