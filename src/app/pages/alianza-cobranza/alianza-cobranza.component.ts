import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';

import { NzCardModule } from 'ng-zorro-antd/card';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzRadioModule } from 'ng-zorro-antd/radio';
import { NzDescriptionsModule } from 'ng-zorro-antd/descriptions';
import { NzCollapseModule } from 'ng-zorro-antd/collapse';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzBreadCrumbModule } from 'ng-zorro-antd/breadcrumb';
import { NzMessageService } from 'ng-zorro-antd/message';

import { AlianzaService } from '../../services/alianza/alianza.service';
import { GestionesAlianzaService } from '../../services/alianza/gestiones-alianza.service';
import { RegistersService } from '../../services/registers/registers.service';
import { AreaActivity } from '../../services/areaActivities/area-activities.service';
import {
  MAX_OBSERVACION_PROCESO,
  OperacionGuardada,
  ProcesoJudicial,
  ResumenCartera,
  anosMora,
  coincideBusqueda,
  errorNumeroProceso,
  fechaCorta,
  moneda,
  resumirCartera
} from '../../services/alianza/operaciones.util';
import { RESULTADOS, ResultadoLlamada, ResumenDia, resumirDia, tocaHoy } from '../../services/alianza/gestiones.util';
import { AlianzaTelefonosComponent } from './alianza-telefonos.component';
import { AlianzaGestionComponent, EventoGestion } from './alianza-gestion.component';

type Orden = 'sin_llamar' | 'total' | 'mora' | 'capital' | 'nombre';
type Modo = 'cartera' | 'sin_gestion' | 'pendientes' | 'proximos';

// Un caso de la lista de la izquierda: la operación y, en "Mis pendientes",
// el recordatorio que la trajo.
interface Caso {
  op: OperacionGuardada;
  rec?: AreaActivity;
}

// Bitácora de cobranza extrajudicial de Alianza del Valle (call center).
// Mismo concepto que la bitácora del IESS (solo como referencia, sin compartir
// código): lista de casos a la izquierda y ficha a la derecha, para trabajar
// caso por caso sin salir de la pantalla.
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
    NzTagModule,
    NzEmptyModule,
    NzRadioModule,
    NzDescriptionsModule,
    NzCollapseModule,
    NzAlertModule,
    NzToolTipModule,
    NzPopconfirmModule,
    NzBreadCrumbModule,
    AlianzaTelefonosComponent,
    AlianzaGestionComponent
  ],
  templateUrl: './alianza-cobranza.component.html',
  styleUrl: './alianza-cobranza.component.css'
})
export class AlianzaCobranzaComponent implements OnInit, OnDestroy {
  readonly moneda = moneda;
  readonly fechaCorta = fechaCorta;
  readonly anosMora = anosMora;
  readonly esAdmin: boolean;
  private readonly uid: string;

  cargando = false;
  operaciones: OperacionGuardada[] = []; // solo activas
  resumen: ResumenCartera = resumirCartera([]);
  estados: string[] = [];
  ultimoCorte = '';

  modo: Modo = 'cartera';
  consulta = '';
  filtroEstado: string | null = null;
  orden: Orden = 'sin_llamar';
  casos: Caso[] = [];
  listaAbierta = true;

  pendientes: AreaActivity[] = [];
  resumenDia: ResumenDia = resumirDia([]);

  seleccionada: OperacionGuardada | null = null;

  // Proceso judicial: editor de la ficha (número que se consulta en la Función
  // Judicial + una observación corta, p. ej. la etapa).
  editandoProceso = false;
  procesoNumero = '';
  procesoObservacion = '';
  errorProceso: string | null = null;
  guardandoProceso = false;
  readonly maxObservacionProceso = MAX_OBSERVACION_PROCESO;
  private subs: Subscription[] = [];

  constructor(
    private alianzaService: AlianzaService,
    private gestionesService: GestionesAlianzaService,
    registersService: RegistersService,
    private message: NzMessageService
  ) {
    this.esAdmin = registersService.isCurrentUserAdmin();
    this.uid = registersService.getCurrentRegister()?.uid ?? '';
  }

  ngOnInit(): void {
    void this.cargar();
    if (!this.uid) return;
    this.subs.push(
      this.gestionesService.getMisPendientes(this.uid).subscribe({
        next: p => {
          this.pendientes = p;
          if (this.modo === 'pendientes' || this.modo === 'proximos') this.filtrar();
        },
        error: e => console.error('Error leyendo pendientes:', e)
      }),
      this.gestionesService.getMisGestionesDelDia(this.uid, this.gestionesService.hoy()).subscribe({
        next: g => (this.resumenDia = resumirDia(g)),
        error: e => console.error('Error leyendo gestiones del día:', e)
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  async cargar(): Promise<void> {
    this.cargando = true;
    try {
      const todas = await this.alianzaService.getOperaciones();
      this.operaciones = todas.filter(o => o.estadoGestion === 'activa');
      this.resumen = resumirCartera(this.operaciones);
      this.estados = Object.keys(this.resumen.porEstado).sort();
      this.ultimoCorte = this.operaciones.reduce((max, o) => (o.fechaCorte > max ? o.fechaCorte : max), '');
      if (this.seleccionada) this.seleccionada = this.operaciones.find(o => o.operacion === this.seleccionada!.operacion) ?? null;
      this.filtrar();
    } catch (error) {
      console.error('Error cargando la cartera:', error);
      this.message.error('No se pudo cargar la cartera.');
    } finally {
      this.cargando = false;
    }
  }

  // ----- Lista de casos
  cambiarModo(modo: Modo): void {
    this.modo = modo;
    this.listaAbierta = true;
    this.filtrar();
  }

  filtrar(): void {
    if (this.modo === 'pendientes' || this.modo === 'proximos') {
      const porId = new Map(this.operaciones.map(o => [o.operacion, o]));
      // Pendientes = lo que toca hoy o ya venció; Próximos = fechas futuras.
      this.casos = (this.modo === 'pendientes' ? this.recordatoriosHoy : this.recordatoriosProximos)
        .filter(p => porId.has(p.operacionId!))
        .map(p => ({ op: porId.get(p.operacionId!)!, rec: p }))
        .filter(c => coincideBusqueda(c.op, this.consulta));
      return;
    }

    const ultima = (o: OperacionGuardada) => o.ultimaGestion?.fecha?.getTime() ?? 0;
    const por: Record<Orden, (a: OperacionGuardada, b: OperacionGuardada) => number> = {
      // Sin llamar primero y luego la llamada más vieja: la cartera se reparte sola.
      sin_llamar: (a, b) => ultima(a) - ultima(b) || b.totalAtrasado - a.totalAtrasado,
      total: (a, b) => b.totalAtrasado - a.totalAtrasado,
      mora: (a, b) => b.diasMoraCapital - a.diasMoraCapital,
      capital: (a, b) => b.saldoCapital - a.saldoCapital,
      nombre: (a, b) => a.nombre.localeCompare(b.nombre)
    };
    this.casos = this.operaciones
      .filter(o =>
        (this.modo !== 'sin_gestion' || !o.ultimaGestion) &&
        (!this.filtroEstado || o.estadoCredito === this.filtroEstado) &&
        coincideBusqueda(o, this.consulta))
      .sort(por[this.orden])
      .map(op => ({ op }));
  }

  get sinGestion(): number {
    return this.operaciones.filter(o => !o.ultimaGestion).length;
  }

  private get finDeHoy(): Date {
    const fin = new Date();
    fin.setHours(23, 59, 59, 999);
    return fin;
  }

  get recordatoriosHoy(): AreaActivity[] {
    const fin = this.finDeHoy;
    return this.pendientes.filter(p => tocaHoy(p.fechaLimite, fin));
  }

  get recordatoriosProximos(): AreaActivity[] {
    const fin = this.finDeHoy;
    return this.pendientes.filter(p => !tocaHoy(p.fechaLimite, fin));
  }

  get indiceActual(): number {
    return this.seleccionada ? this.casos.findIndex(c => c.op.operacion === this.seleccionada!.operacion) : -1;
  }

  esVencido(rec?: AreaActivity): boolean {
    if (!rec) return false;
    const fin = new Date();
    fin.setHours(23, 59, 59, 999);
    return tocaHoy(rec.fechaLimite, fin);
  }

  seleccionar(op: OperacionGuardada): void {
    this.seleccionada = op;
    this.editandoProceso = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  irAlCaso(delta: number): void {
    const i = this.indiceActual + delta;
    if (i >= 0 && i < this.casos.length) this.seleccionar(this.casos[i].op);
  }

  cerrarFicha(): void {
    this.seleccionada = null;
    this.editandoProceso = false;
  }

  // ----- Proceso judicial
  abrirProceso(): void {
    const p = this.seleccionada?.procesoJudicial;
    this.procesoNumero = p?.numero ?? '';
    this.procesoObservacion = p?.observacion ?? '';
    this.errorProceso = null;
    this.editandoProceso = true;
  }

  cancelarProceso(): void {
    this.editandoProceso = false;
  }

  async guardarProceso(): Promise<void> {
    const op = this.seleccionada;
    if (!op || this.guardandoProceso) return;
    this.errorProceso = errorNumeroProceso(this.procesoNumero);
    if (this.errorProceso) return;

    this.guardandoProceso = true;
    try {
      const proceso = await this.alianzaService.guardarProceso(op.operacion, this.procesoNumero, this.procesoObservacion);
      this.aplicarProceso(op.operacion, proceso);
      this.editandoProceso = false;
      this.message.success('Proceso judicial guardado.');
    } catch (error) {
      console.error('Error guardando el proceso judicial:', error);
      this.message.error('No se pudo guardar el proceso judicial.');
    } finally {
      this.guardandoProceso = false;
    }
  }

  async quitarProceso(): Promise<void> {
    const op = this.seleccionada;
    if (!op || this.guardandoProceso) return;
    this.guardandoProceso = true;
    try {
      await this.alianzaService.quitarProceso(op.operacion);
      this.aplicarProceso(op.operacion, null);
      this.editandoProceso = false;
      this.message.success('Proceso judicial quitado.');
    } catch (error) {
      console.error('Error quitando el proceso judicial:', error);
      this.message.error('No se pudo quitar el proceso judicial.');
    } finally {
      this.guardandoProceso = false;
    }
  }

  async copiarProceso(numero: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(numero);
      this.message.success('Número de proceso copiado.');
    } catch {
      this.message.warning('No se pudo copiar; selecciónalo y cópialo a mano.');
    }
  }

  // Refleja el cambio en la cartera cargada sin releerla.
  private aplicarProceso(operacion: string, proceso: ProcesoJudicial | null): void {
    this.operaciones = this.operaciones.map(o => (o.operacion === operacion ? { ...o, procesoJudicial: proceso } : o));
    if (this.seleccionada?.operacion === operacion) this.seleccionada = { ...this.seleccionada, procesoJudicial: proceso };
    this.filtrar();
  }

  // Tras registrar, corregir o borrar una gestión: relee solo esa operación
  // (no toda la cartera) y, si se pidió, pasa al siguiente caso de la lista.
  async gestionCambiada(evento: EventoGestion): Promise<void> {
    const siguiente = evento.siguiente ? this.casos[this.indiceActual + 1]?.op.operacion : undefined;
    try {
      const fresca = await this.alianzaService.getOperacion(evento.operacion);
      if (fresca) {
        this.operaciones = this.operaciones.map(o => (o.operacion === fresca.operacion ? fresca : o));
        if (this.seleccionada?.operacion === fresca.operacion) this.seleccionada = fresca;
      }
    } catch (error) {
      console.error('Error releyendo la operación:', error);
    }
    this.filtrar();
    if (evento.siguiente) {
      const op = siguiente ? this.operaciones.find(o => o.operacion === siguiente) : undefined;
      if (op) this.seleccionar(op);
      else this.message.info('Era el último caso de la lista.');
    }
  }

  // ----- Presentación
  textoResultado(r: ResultadoLlamada): string {
    return RESULTADOS[r]?.texto ?? r;
  }

  colorResultado(r: ResultadoLlamada): string {
    return RESULTADOS[r]?.color ?? 'default';
  }

  colorEstado(estado?: string): string {
    if (estado === 'CASTIGADA') return 'red';
    if (estado === 'VENCIDA') return 'orange';
    if (estado === 'RESOLUCION') return 'blue';
    return 'default';
  }

  trackByOperacion(_: number, c: Caso): string {
    return c.op.operacion + (c.rec?.id ?? '');
  }
}
