import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';

import { NzCardModule } from 'ng-zorro-antd/card';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzRadioModule } from 'ng-zorro-antd/radio';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzCollapseModule } from 'ng-zorro-antd/collapse';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { NzBreadCrumbModule } from 'ng-zorro-antd/breadcrumb';
import { NzMessageService } from 'ng-zorro-antd/message';

import { ComprobantesService } from '../../services/comprobantes/comprobantes.service';
import { IessNavegacionService } from '../../services/iessNavegacion/iess-navegacion.service';
import { IessNavComponent } from '../../components/iess-nav/iess-nav.component';
import {
  SolicitudComprobante,
  TIPOS_COMPROBANTE,
  TipoComprobante,
  etiquetaComprobante,
  textoSolicitudes,
  validarSolicitud
} from '../../services/comprobantes/comprobantes.util';

@Component({
  selector: 'app-iess-comprobantes',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    NzCardModule,
    NzButtonModule,
    NzIconModule,
    NzInputModule,
    NzRadioModule,
    NzTableModule,
    NzTagModule,
    NzEmptyModule,
    NzModalModule,
    NzPopconfirmModule,
    NzCollapseModule,
    NzToolTipModule,
    NzBreadCrumbModule,
    IessNavComponent
  ],
  templateUrl: './iess-comprobantes.component.html',
  styleUrl: './iess-comprobantes.component.css'
})
export class IessComprobantesComponent implements OnInit, OnDestroy {
  readonly carteras: string[];
  readonly tiposComprobante = (Object.keys(TIPOS_COMPROBANTE) as TipoComprobante[]).map(value => ({ value, label: TIPOS_COMPROBANTE[value] }));
  readonly etiqueta = etiquetaComprobante;

  cartera = '';
  cargando = true;
  pendientes: SolicitudComprobante[] = [];
  private sub?: Subscription;

  // De la cartera elegida
  visibles: SolicitudComprobante[] = [];
  texto = '';
  conteo = new Map<string, number>();

  // Ya pedidas al IESS (bajo demanda)
  historial: SolicitudComprobante[] = [];
  cargandoHistorial = false;
  historialCargadoDe: string | null = null;

  marcando = false;

  // Corrección de una solicitud pendiente
  editando: SolicitudComprobante | null = null;
  editSucursal = '';
  editTipo: TipoComprobante = 'pago';
  editMonto: number | null = null;
  guardandoEdicion = false;

  constructor(
    private comprobantesService: ComprobantesService,
    private navegacion: IessNavegacionService,
    private message: NzMessageService
  ) {
    this.carteras = navegacion.carteras;
  }

  ngOnInit(): void {
    this.cartera = this.navegacion.cartera;
    this.sub = this.comprobantesService.getPendientes().subscribe({
      next: lista => {
        this.pendientes = lista;
        this.cargando = false;
        this.actualizarVista();
      },
      error: error => {
        console.error('Error cargando comprobantes pendientes:', error);
        this.cargando = false;
        this.message.error('No se pudieron cargar los comprobantes pendientes.');
      }
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  cambiarCartera(cartera: string): void {
    this.cartera = cartera;
    this.navegacion.recordarCartera(cartera);
    this.actualizarVista();
  }

  // Cada bloque ocupa 4 o 5 líneas más la separación; con tope para no estirar la pantalla.
  get filasTexto(): number {
    return Math.min(this.texto.split('\n').length, 18);
  }

  get totalPendientes(): number {
    return this.pendientes.length;
  }

  private actualizarVista(): void {
    this.conteo = new Map();
    for (const s of this.pendientes) this.conteo.set(s.cartera, (this.conteo.get(s.cartera) ?? 0) + 1);
    this.visibles = this.pendientes.filter(s => s.cartera === this.cartera);
    this.texto = textoSolicitudes(this.visibles);
  }

  cuantos(cartera: string): number {
    return this.conteo.get(cartera) ?? 0;
  }

  // ----- Copiar y marcar
  async copiar(): Promise<void> {
    if (!this.texto) return;
    try {
      await navigator.clipboard.writeText(this.texto);
      this.message.success(`Copiado: ${this.visibles.length} comprobante(s) de ${this.cartera}.`);
    } catch {
      // Sin permiso de portapapeles: se deja el texto seleccionado para copiarlo a mano.
      this.message.warning('No se pudo copiar solo. Selecciona el texto de abajo y cópialo con Ctrl+C.');
    }
  }

  // Solo se marca lo que se ve ahora: si alguien agregó otra mientras se
  // armaba el correo, no estaba en el texto copiado y sigue pendiente.
  async marcarSolicitadas(): Promise<void> {
    const ids = this.visibles.map(s => s.id!).filter(Boolean);
    if (ids.length === 0) return;
    this.marcando = true;
    try {
      await this.comprobantesService.marcarSolicitadas(ids);
      this.message.success(`${ids.length} comprobante(s) marcados como solicitados.`);
      this.historialCargadoDe = null;
    } catch (error) {
      console.error('Error marcando solicitadas:', error);
      this.message.error('No se pudieron marcar como solicitadas.');
    } finally {
      this.marcando = false;
    }
  }

  async quitar(s: SolicitudComprobante): Promise<void> {
    if (!s.id) return;
    try {
      await this.comprobantesService.quitar(s.id);
      this.message.success('Solicitud quitada.');
    } catch (error) {
      console.error('Error quitando solicitud:', error);
      this.message.error('No se pudo quitar la solicitud.');
    }
  }

  // ----- Corrección
  abrirEdicion(s: SolicitudComprobante): void {
    this.editando = s;
    this.editSucursal = s.sucursal;
    this.editTipo = s.tipo;
    this.editMonto = s.monto ?? null;
  }

  get errorEdicion(): string | null {
    return validarSolicitud({
      tituloNumero: this.editando?.tituloNumero ?? '',
      sucursal: this.editSucursal,
      tipo: this.editTipo,
      monto: this.editMonto
    });
  }

  async guardarEdicion(): Promise<void> {
    const s = this.editando;
    if (!s?.id || this.errorEdicion) return;
    this.guardandoEdicion = true;
    try {
      await this.comprobantesService.corregir(s.id, {
        tituloNumero: s.tituloNumero,
        sucursal: this.editSucursal,
        tipo: this.editTipo,
        monto: this.editMonto
      });
      this.editando = null;
      this.message.success('Solicitud corregida.');
    } catch (error) {
      console.error('Error corrigiendo solicitud:', error);
      this.message.error('No se pudo corregir la solicitud.');
    } finally {
      this.guardandoEdicion = false;
    }
  }

  // ----- Historial
  async cargarHistorial(): Promise<void> {
    if (this.historialCargadoDe === this.cartera || this.cargandoHistorial) return;
    this.cargandoHistorial = true;
    const cartera = this.cartera;
    try {
      this.historial = (await this.comprobantesService.getSolicitadas(cartera)).slice(0, 100);
      this.historialCargadoDe = cartera;
    } catch (error) {
      console.error('Error cargando historial de comprobantes:', error);
      this.message.error('No se pudo cargar el historial.');
    } finally {
      this.cargandoHistorial = false;
    }
  }
}
