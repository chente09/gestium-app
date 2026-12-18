import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule, formatDate } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Subscription, firstValueFrom } from 'rxjs';

import { NzCardModule } from 'ng-zorro-antd/card';
import { NzInputModule } from 'ng-zorro-antd/input';
import { NzButtonModule } from 'ng-zorro-antd/button';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzTagModule } from 'ng-zorro-antd/tag';
import { NzSelectModule } from 'ng-zorro-antd/select';
import { NzFormModule } from 'ng-zorro-antd/form';
import { NzRadioModule } from 'ng-zorro-antd/radio';
import { NzSwitchModule } from 'ng-zorro-antd/switch';
import { NzDatePickerModule } from 'ng-zorro-antd/date-picker';
import { NzModalModule } from 'ng-zorro-antd/modal';
import { NzToolTipModule } from 'ng-zorro-antd/tooltip';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';
import { NzEmptyModule } from 'ng-zorro-antd/empty';
import { NzAlertModule } from 'ng-zorro-antd/alert';
import { NzDividerModule } from 'ng-zorro-antd/divider';
import { NzCollapseModule } from 'ng-zorro-antd/collapse';
import { NzTableModule } from 'ng-zorro-antd/table';
import { NzDropDownModule } from 'ng-zorro-antd/dropdown';
import { NzMenuModule } from 'ng-zorro-antd/menu';
import { NzMessageService } from 'ng-zorro-antd/message';
import { NzBreadCrumbModule } from 'ng-zorro-antd/breadcrumb';
import { ComprobantesService } from '../../services/comprobantes/comprobantes.service';
import { TIPOS_COMPROBANTE, TipoComprobante, validarSolicitud } from '../../services/comprobantes/comprobantes.util';

import { SharedDataService } from '../../services/sharedData/shared-data.service';
import { UsersService } from '../../services/users/users.service';
import { RegistersService } from '../../services/registers/registers.service';
import { AreaActivity } from '../../services/areaActivities/area-activities.service';
import {
  CoactivadosService,
  Coactivado,
  ResumenCartera,
  ResumenCancelados,
  esCedulaValida,
  normalizarCedula
} from '../../services/coactivados/coactivados.service';
import {
  AREA_IESS,
  GestionesCoactivadoService,
  GestionCoactivado,
  TipoGestion,
  TIPOS_GESTION,
  TIPOS_GESTION_SELECCIONABLES
} from '../../services/gestionesCoactivado/gestiones-coactivado.service';
import { AvisoPrecoactivoModalComponent } from './aviso-precoactivo-modal/aviso-precoactivo-modal.component';
import { IessNavComponent } from '../../components/iess-nav/iess-nav.component';
import { IessNavegacionService } from '../../services/iessNavegacion/iess-navegacion.service';
import {
  OpcionResponsable,
  PendienteCaso,
  VER_TODOS,
  VER_YO,
  agruparPendientesPorCoactivado,
  esVencidaODeHoy,
  filtrarPorResponsable,
  msHastaMedianoche,
  opcionesResponsables,
  siguientePendienteTras,
  soloVencidasYDeHoy
} from '../../services/gestionesCoactivado/pendientes-iess.util';
import { TitulosCreditoService } from '../../services/titulosCredito/titulos-credito.service';
import {
  TituloCredito,
  TipoCancelacion,
  ResumenTitulos,
  CategoriaEstado,
  PagoTitulo,
  RANGO_CATEGORIA,
  ESTADO_ANULADO,
  ESTADO_CONVENIO,
  categoriaEstado,
  esAnulado,
  esCancelado,
  esEnConvenio,
  estadoVisual,
  fechaCorta,
  formatoMoneda,
  resumirTitulos
} from '../../services/titulosCredito/titulos-credito.util';
import { historialDePagos, totalPagado } from '../../services/titulosCredito/pagos-titulo.util';

// Lo que el panel de la ficha recorre: los casos de la cartera, los que no
// tienen ninguna gestión, los que tienen convenio de pago o mis pendientes.
export type ModoNavegacion = 'cartera' | 'sin-gestion' | 'convenios' | 'pendientes';
const MODOS_NAVEGACION: ModoNavegacion[] = ['cartera', 'sin-gestion', 'convenios', 'pendientes'];

// Un caso de la lista de "Sin gestión" o "Convenios".
interface CasoModo {
  cedula: string;
  nombre: string;
  detalle?: string;
  coactivado?: Coactivado; // si ya se leyó, se abre sin volver a buscarlo
}

interface ListaModo { cartera: string; items: CasoModo[] }

@Component({
  selector: 'app-iess-bitacora',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterModule,
    NzCardModule,
    NzInputModule,
    NzButtonModule,
    NzIconModule,
    NzTagModule,
    NzSelectModule,
    NzFormModule,
    NzRadioModule,
    NzSwitchModule,
    NzDatePickerModule,
    NzModalModule,
    NzToolTipModule,
    NzPopconfirmModule,
    NzEmptyModule,
    NzAlertModule,
    NzDividerModule,
    NzCollapseModule,
    NzTableModule,
    NzDropDownModule,
    NzMenuModule,
    NzBreadCrumbModule,
    AvisoPrecoactivoModalComponent,
    IessNavComponent
  ],
  templateUrl: './iess-bitacora.component.html',
  styleUrl: './iess-bitacora.component.css'
})
export class IessBitacoraComponent implements OnInit, OnDestroy {
  readonly carteras: string[];
  // 'migrado' no aparece: lo pone solo el importador de títulos, no se elige a mano.
  readonly tiposGestion = TIPOS_GESTION_SELECCIONABLES.map(value => ({ value, label: TIPOS_GESTION[value] }));

  // Búsqueda
  termino = '';
  buscando = false;
  resultados: Coactivado[] | null = null; // null = todavía no se buscó por nombre
  cedulaNoEncontrada: string | null = null;

  // Coactivado abierto
  seleccionado: Coactivado | null = null;
  gestiones: GestionCoactivado[] = [];
  cargandoGestiones = false;

  // Alta / edición de coactivado
  mostrarAlta = false;
  guardandoCoactivado = false;
  mostrarEdicion = false;
  guardandoEdicion = false;

  // Eliminación (solo admin): pide teclear la cédula para confirmar.
  mostrarEliminacion = false;
  confirmacionCedula = '';
  eliminando = false;

  // Edición (todo el área) y eliminación (solo admin) de una gestión.
  mostrarEdicionGestion = false;
  guardandoEdicionGestion = false;
  gestionEditando: GestionCoactivado | null = null;
  eliminandoGestionId: string | null = null;

  guardandoGestion = false;

  // Aviso pre-coactivo por correo (modal propio: AvisoPrecoactivoModalComponent).
  mostrarAviso = false;

  // Casos de la cartera del coactivado abierto, en orden alfabético: para
  // avanzar o retroceder de un caso a otro sin volver a la lista general (que
  // arranca otra vez desde el principio). Se lee una vez por cartera.
  listaCasos: Coactivado[] = [];
  carteraLista: string | null = null;
  cargandoLista = false;
  listaAbierta = typeof window === 'undefined' || window.innerWidth >= 900;
  private listasPorCartera = new Map<string, Coactivado[]>();

  // "Mis pendientes": los recordatorios abiertos a mi nombre, un caso por
  // coactivado, para repasarlos de corrido sin volver a la agenda (la agenda
  // sigue mostrando los de todos). En vivo: si completo uno desde la agenda,
  // desaparece de acá.
  modoNavegacion: ModoNavegacion = 'cartera';
  // "Sin gestión" y "Convenios": la lista de la cartera del caso abierto, que
  // se lee la primera vez que se elige el modo. Los casos que reciben su
  // primera gestión se quedan en la lista (marcados) para poder seguir de
  // corrido al siguiente.
  cargandoModo = false;
  private sinGestionLista: ListaModo | null = null;
  private conveniosLista: ListaModo | null = null;
  private hechosSinGestion = new Set<string>();
  private cargaModo = 0;
  private lecturasCartera = new Map<string, Promise<Coactivado[]>>();
  pendientes: PendienteCaso[] = [];
  // Solo admin: ve los pendientes de todo el equipo (para no perder los de
  // quien ya no está) y elige entre los suyos, los de todos o los de una persona.
  readonly VER_YO = VER_YO;
  readonly VER_TODOS = VER_TODOS;
  verPendientesDe: string = VER_YO;
  opcionesPendientes: OpcionResponsable[] = [];
  casosTodos = 0; // coactivados con algo atrasado o de hoy, de cualquiera
  casosMios = 0;
  private actividadesAbiertas: AreaActivity[] = []; // todas las abiertas a mi nombre
  private actividadesPendientes: AreaActivity[] = []; // de esas, las atrasadas y de hoy
  private pendientesSub?: Subscription;
  private cambioDeDiaTimer?: ReturnType<typeof setTimeout>;

  // Recordatorios: integrantes del IESS entre quienes elegir responsable, y
  // los recordatorios todavía abiertos del coactivado abierto.
  responsables: { uid: string; nombre: string }[] = [];
  recordatorios: AreaActivity[] = [];
  completandoId: string | null = null;

  // Recordatorio abierto de la gestión que se está editando (si lo tiene): su
  // fecha se corrige en el mismo modal de "Editar gestión".
  recordatorioEditando: AreaActivity | null = null;
  fechaRecordatorioEdicion: Date | null = null;

  // Títulos de crédito del coactivado abierto.
  titulos: TituloCredito[] = [];
  cargandoTitulos = false;
  filtroTitulos = '';
  // De 10 en 10, y el número (#) sigue corrido entre páginas: la página 2
  // empieza en 11, como en la tabla del propio IESS.
  readonly tamPaginaTitulos = 10;
  paginaTitulos = 1;
  readonly formatoMoneda = formatoMoneda;
  readonly esCancelado = esCancelado;
  readonly esAnulado = esAnulado;
  readonly esEnConvenio = esEnConvenio;
  readonly estadoVisual = estadoVisual;
  readonly ESTADO_CONVENIO = ESTADO_CONVENIO;
  readonly ESTADO_ANULADO = ESTADO_ANULADO;

  // Agrupados por guía por defecto: un mismo lote del IESS trae varios
  // títulos con la misma guía, y verlos juntos (en vez del orden en que se
  // cargaron) hace mucho más fácil revisarlos de un vistazo.
  get titulosFiltrados(): TituloCredito[] {
    const t = this.filtroTitulos.trim().toUpperCase();
    const base = t
      ? this.titulos.filter(x => x.numero.includes(t) || (x.guia ?? '').toUpperCase().includes(t))
      : this.titulos;
    return [...base].sort((a, b) => (a.guia ?? '').localeCompare(b.guia ?? '') || a.numero.localeCompare(b.numero));
  }

  // Para el clic en el encabezado "Estado" de la tabla de títulos: alterna
  // entre ver primero los pendientes o primero los cancelados / convenio /
  // anulados. Un título con abono va entre los pendientes y los cancelados.
  sortPorEstado = (a: TituloCredito, b: TituloCredito): number =>
    RANGO_CATEGORIA[categoriaEstado(a)] - RANGO_CATEGORIA[categoriaEstado(b)] ||
    (a.guia ?? '').localeCompare(b.guia ?? '');

  // Filtro por estado en el encabezado (se pueden marcar varios).
  readonly filtrosEstado: { text: string; value: CategoriaEstado }[] = [
    { text: 'Pendiente', value: 'pendiente' },
    { text: 'Con abono', value: 'abono' },
    { text: 'Cancelado', value: 'cancelado' },
    { text: 'En convenio', value: 'convenio' },
    { text: 'Anulado', value: 'anulado' }
  ];
  readonly filtrarPorEstado = (seleccion: CategoriaEstado[], t: TituloCredito): boolean =>
    seleccion.includes(categoriaEstado(t));

  // Para el clic en el encabezado "Guía": mismo criterio que el orden por
  // defecto, pero con el toggle ascendente/descendente de la tabla.
  sortPorGuia = (a: TituloCredito, b: TituloCredito): number =>
    (a.guia ?? '').localeCompare(b.guia ?? '') || a.numero.localeCompare(b.numero);

  cambiandoHonorarioNumero: string | null = null;

  // Solo admin: el resto del área ve el estado pero no lo cambia.
  async toggleHonorarioCobrado(t: TituloCredito): Promise<void> {
    if (!this.esAdmin) {
      this.message.warning('Solo un admin puede cambiar el estado del honorario.');
      return;
    }
    if (this.cambiandoHonorarioNumero) return;
    this.cambiandoHonorarioNumero = t.numero;
    try {
      await this.titulosService.marcarHonorarioCobrado(t.numero, !t.honorarioCobrado);
    } catch (error) {
      console.error('Error marcando el honorario cobrado:', error);
      this.message.error('No se pudo actualizar el honorario.');
    } finally {
      this.cambiandoHonorarioNumero = null;
    }
  }

  // Registrar abono/pago total de un título (cualquiera del área).
  mostrarCancelacion = false;
  guardandoCancelacion = false;
  tituloCancelando: TituloCredito | null = null;
  cancelacionForm: FormGroup;

  // Historial de pagos de un título (todos los abonos hasta el pago total).
  mostrarHistorialPagos = false;
  private numeroHistorial: string | null = null;
  filasHistorial: { pago: PagoTitulo; indice: number }[] = [];
  reversandoIndice: number | null = null;
  readonly totalPagado = totalPagado;

  // Corregir el RUC de un título mal digitado en el Excel original (solo
  // admin) — vive dentro del modal "Editar coactivado", no en cada fila.
  guardandoCorreccionRuc = false;
  corregirRucForm: FormGroup;

  // Panel de carteras: para decidir por dónde seguir gestionando (solo se
  // carga cuando se aterriza en la vista vacía, no al abrir un coactivado
  // directo desde la agenda).
  resumenCarteras: ResumenCartera[] = [];
  resumenCanceladosPorCartera = new Map<string, ResumenCancelados>();
  cargandoResumen = false;

  altaForm: FormGroup;
  edicionForm: FormGroup;
  gestionForm: FormGroup;
  edicionGestionForm: FormGroup;

  private gestionesSub?: Subscription;
  private recordatoriosSub?: Subscription;
  private titulosSub?: Subscription;
  private uid: string | null;

  // El seguimiento se agenda de lunes a viernes (la agenda semanal no
  // muestra fines de semana) y nunca en el pasado.
  readonly fechaNoDisponible = (fecha: Date): boolean => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const dia = fecha.getDay();
    return fecha < hoy || dia === 0 || dia === 6;
  };

  constructor(
    private sharedData: SharedDataService,
    private coactivadosService: CoactivadosService,
    private gestionesService: GestionesCoactivadoService,
    private titulosService: TitulosCreditoService,
    private comprobantesService: ComprobantesService,
    private usersService: UsersService,
    private registersService: RegistersService,
    private navegacion: IessNavegacionService,
    private route: ActivatedRoute,
    private router: Router,
    private fb: FormBuilder,
    private message: NzMessageService
  ) {
    this.carteras = this.sharedData.getCarterasIess();
    this.uid = this.usersService.getCurrentUser()?.uid ?? null;

    // Sin Validators.email: el Excel real trae varios correos separados por
    // coma en el mismo campo ("uno@x.com, otro@y.com") — un validador de un
    // solo correo lo marcaría inválido y bloquearía "Guardar" sin motivo.
    this.altaForm = this.fb.group({
      cedula: ['', [Validators.required, Validators.pattern(/^(\d{10}|\d{13})$/)]],
      nombre: ['', [Validators.required, Validators.pattern(/\S/)]],
      cartera: [null, Validators.required],
      representanteLegal: [''],
      representanteCedula: ['', Validators.pattern(/^\d{10}$/)],
      telefono: [''],
      correo: ['']
    });

    this.edicionForm = this.fb.group({
      nombre: ['', [Validators.required, Validators.pattern(/\S/)]],
      cartera: [null, Validators.required],
      representanteLegal: [''],
      representanteCedula: ['', Validators.pattern(/^\d{10}$/)],
      telefono: [''],
      correo: ['']
    });

    this.gestionForm = this.fb.group({
      tipo: ['llamada', Validators.required],
      descripcion: ['', [Validators.required, Validators.pattern(/\S/)]],
      observacionGeneral: [''],
      recordatorio: [false],
      fechaRecordatorio: [null],
      responsable: [this.uid],
      // Pedir al IESS que emita el comprobante de pago de un título: se acumula
      // en /iess/comprobantes y se pide en un solo correo por cartera.
      solicitarComprobante: [false],
      comprobanteTitulo: [null],
      comprobanteSucursal: [''],
      comprobanteTipo: ['pago'],
      comprobanteMonto: [null]
    });

    this.edicionGestionForm = this.fb.group({
      tipo: ['llamada', Validators.required],
      descripcion: ['', [Validators.required, Validators.pattern(/\S/)]],
      observacionGeneral: ['']
    });

    this.cancelacionForm = this.fb.group({
      tipo: ['abono', Validators.required],
      montoCancelado: [null, [Validators.required, Validators.min(0.01)]],
      honorario: [null],
      comprobante: [''],
      fecha: [new Date()]
    });

    this.corregirRucForm = this.fb.group({
      numero: ['', Validators.required],
      ruc: ['', [Validators.required, Validators.pattern(/^(\d{10}|\d{13})$/)]],
      razonNueva: ['']
    });

    // La fecha solo es obligatoria si se pidió recordatorio.
    this.gestionForm.get('recordatorio')!.valueChanges.subscribe(activo => {
      const fecha = this.gestionForm.get('fechaRecordatorio')!;
      fecha.setValidators(activo ? [Validators.required] : []);
      fecha.updateValueAndValidity();
    });

    // Con "Solicitar comprobante" activo, título y sucursal son obligatorios, y
    // el monto solo si es un abono de un monto.
    const ajustarComprobante = () => {
      const { solicitarComprobante, comprobanteTipo } = this.gestionForm.value;
      const reglas = {
        comprobanteTitulo: solicitarComprobante ? [Validators.required] : [],
        comprobanteSucursal: solicitarComprobante ? [Validators.required, Validators.pattern(/^\s*\d{1,4}\s*$/)] : [],
        comprobanteMonto: solicitarComprobante && comprobanteTipo === 'abono_monto' ? [Validators.required, Validators.min(0.01)] : []
      };
      for (const [campo, validadores] of Object.entries(reglas)) {
        const control = this.gestionForm.get(campo)!;
        control.setValidators(validadores);
        control.updateValueAndValidity({ emitEvent: false });
      }
    };
    this.gestionForm.get('solicitarComprobante')!.valueChanges.subscribe(ajustarComprobante);
    this.gestionForm.get('comprobanteTipo')!.valueChanges.subscribe(ajustarComprobante);

    // Monto y honorario solo son obligatorios si es pago total.
    // El monto es obligatorio en ambos casos (es lo que de verdad se cobró);
    // el honorario solo aplica cuando el título queda cerrado del todo.
    this.cancelacionForm.get('tipo')!.valueChanges.subscribe((tipo: TipoCancelacion) => {
      const requerido = tipo === 'pago_total' ? [Validators.required, Validators.min(0.01)] : [];
      this.cancelacionForm.get('honorario')!.setValidators(requerido);
      this.cancelacionForm.get('honorario')!.updateValueAndValidity();
    });
  }

  ngOnInit(): void {
    this.cargarResponsables();

    this.iniciarPendientes();

    // Desde la agenda: un recordatorio abre directo la ficha de su coactivado
    // (en ese caso no hace falta cargar el panel de carteras). Si es mío, se
    // abre ya en "Mis pendientes".
    const params = this.route.snapshot.queryParamMap;
    // Desde "Sin gestión" o "Convenios" se llega con el panel ya en esa lista.
    const modo = params.get('modo') as ModoNavegacion | null;
    if (modo && MODOS_NAVEGACION.includes(modo)) this.modoNavegacion = modo;
    if (params.get('pendientes')) this.modoNavegacion = 'pendientes';
    const cedula = params.get('cedula');
    if (cedula) this.abrirPorCedula(cedula);
    else this.cargarResumenCarteras();
  }

  // Solo lo atrasado y lo de hoy: lo de mañana aparece mañana.
  private iniciarPendientes(): void {
    if (!this.uid) return;
    const origen = this.esAdmin ? this.gestionesService.getPendientesDelArea() : this.gestionesService.getMisPendientes(this.uid);
    this.pendientesSub = origen.subscribe({
      next: actividades => {
        this.actividadesAbiertas = actividades;
        this.recalcularPendientes();
      },
      error: error => console.error('Error cargando mis pendientes:', error)
    });
    this.programarCambioDeDia();
  }

  private recalcularPendientes(): void {
    const deHoy = soloVencidasYDeHoy(this.actividadesAbiertas);
    if (this.esAdmin) {
      this.opcionesPendientes = opcionesResponsables(deHoy, this.uid);
      this.casosTodos = new Set(deHoy.filter(a => a.coactivadoId).map(a => a.coactivadoId)).size;
      this.casosMios = new Set(filtrarPorResponsable(deHoy, VER_YO, this.uid).filter(a => a.coactivadoId).map(a => a.coactivadoId)).size;
    }
    this.actividadesPendientes = this.esAdmin ? filtrarPorResponsable(deHoy, this.verPendientesDe, this.uid) : deHoy;
    this.pendientes = agruparPendientesPorCoactivado(this.actividadesPendientes);
    this.desplazarAlCasoActivo();
  }

  // Si la pantalla queda abierta de un día para otro, a medianoche entran
  // solos los recordatorios del día nuevo.
  private programarCambioDeDia(): void {
    this.cambioDeDiaTimer = setTimeout(() => {
      this.recalcularPendientes();
      this.programarCambioDeDia();
    }, msHastaMedianoche() + 1000);
  }

  private async cargarResumenCarteras(): Promise<void> {
    this.cargandoResumen = true;
    try {
      const [resumenes, cancelados] = await Promise.all([
        Promise.all(this.carteras.map(c => this.coactivadosService.getResumenCartera(c))),
        Promise.all(this.carteras.map(c => this.coactivadosService.getResumenCancelados(c)))
      ]);
      this.resumenCarteras = resumenes;
      this.resumenCanceladosPorCartera = new Map(cancelados.map(r => [r.cartera, r]));
    } catch (error) {
      console.error('Error cargando el panel de carteras:', error);
    } finally {
      this.cargandoResumen = false;
    }
  }

  get totalCoactivadosCartera(): number {
    return this.resumenCarteras.reduce((s, r) => s + r.coactivados, 0);
  }

  ngOnDestroy(): void {
    this.gestionesSub?.unsubscribe();
    this.recordatoriosSub?.unsubscribe();
    this.pendientesSub?.unsubscribe();
    if (this.cambioDeDiaTimer) clearTimeout(this.cambioDeDiaTimer);
  }

  private async cargarResponsables(): Promise<void> {
    const usuarios = (await this.registersService.getUsersByArea(AREA_IESS)).filter(u => u.activo);

    // Un admin/coordinador de otra área también puede registrar gestiones y
    // debe poder asignarse el recordatorio a sí mismo.
    const actual = this.registersService.getCurrentRegister();
    if (actual && !usuarios.some(u => u.uid === actual.uid)) usuarios.push(actual);

    this.responsables = usuarios
      .map(u => ({ uid: u.uid, nombre: u.displayName || u.nickname || u.email }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }

  private async abrirPorCedula(cedula: string): Promise<void> {
    try {
      const coactivado = await this.coactivadosService.getByCedula(normalizarCedula(cedula));
      if (coactivado) this.seleccionar(coactivado);
      else this.message.warning('No se encontró el coactivado de ese recordatorio.');
    } catch (error) {
      console.error('Error abriendo coactivado desde la agenda:', error);
      this.message.error('No se pudo abrir la ficha del coactivado.');
    }
  }

  // ============================================
  // 🔍 Búsqueda
  // ============================================
  async buscar(): Promise<void> {
    const termino = this.termino.trim();
    if (!termino || this.buscando) return;

    this.limpiarSeleccion();
    this.mostrarAlta = false;
    this.resultados = null;
    this.cedulaNoEncontrada = null;
    this.buscando = true;

    try {
      const digitos = normalizarCedula(termino);
      if (/^\d+$/.test(digitos)) {
        if (esCedulaValida(digitos)) {
          const encontrado = await this.coactivadosService.getByCedula(digitos);
          if (encontrado) this.seleccionar(encontrado);
          else this.cedulaNoEncontrada = digitos;
          return;
        }

        // No mide como cédula/RUC — puede ser un número de título o una
        // guía; se prueban antes de rendirse.
        const titulo = await this.titulosService.getPorNumero(digitos);
        if (titulo) {
          const coactivado = await this.coactivadosService.getByCedula(titulo.coactivadoId);
          if (coactivado) { this.seleccionar(coactivado); return; }
        }

        const porGuia = await this.coactivadosService.getCoactivadosPorGuia(digitos);
        if (porGuia.length === 1) { this.seleccionar(porGuia[0]); return; }
        if (porGuia.length > 1) { this.resultados = porGuia; return; }

        this.message.warning('No se encontró ningún coactivado, título ni guía con ese número.');
      } else {
        this.resultados = await this.coactivadosService.buscarPorNombre(termino);
      }
    } catch (error) {
      console.error('Error buscando coactivado:', error);
      this.message.error('No se pudo realizar la búsqueda.');
    } finally {
      this.buscando = false;
    }
  }

  // ============================================
  // 👤 Ficha del coactivado
  // ============================================
  seleccionar(coactivado: Coactivado): void {
    this.limpiarSeleccion();
    this.mostrarAlta = false;
    this.cedulaNoEncontrada = null;
    this.seleccionado = coactivado;
    this.reiniciarFormularioGestion();
    this.cargarListaCasos(coactivado.cartera);
    void this.cargarListaModo();

    this.recordatoriosSub =this.gestionesService.getRecordatoriosPendientes(coactivado.cedula).subscribe({
      next: recordatorios => this.recordatorios = recordatorios,
      error: error => console.error('Error cargando recordatorios:', error)
    });

    this.cargandoTitulos = true;
    this.titulosSub = this.titulosService.getPorCoactivado(coactivado.cedula).subscribe({
      next: titulos => {
        this.titulos = titulos;
        this.cargandoTitulos = false;
        // Si el historial está abierto, se actualiza con el título vivo (por ejemplo, tras reversar un pago).
        if (this.numeroHistorial) this.recalcularHistorial();
      },
      error: error => { console.error('Error cargando títulos:', error); this.cargandoTitulos = false; }
    });

    this.cargandoGestiones = true;
    this.gestionesSub = this.gestionesService.getGestiones(coactivado.cedula).subscribe({
      next: gestiones => {
        this.gestiones = gestiones;
        this.cargandoGestiones = false;

        // La observación general es el estado de toda la razón social (NEGOCIACIÓN,
        // CONVENIO DE PAGO...), no de una gestión: el formulario arranca con la
        // última. Si ya la estás escribiendo, no se pisa.
        const observacion = this.gestionForm.get('observacionGeneral')!;
        if (observacion.pristine) observacion.setValue(this.ultimaObservacion(), { emitEvent: false });
      },
      error: error => {
        console.error('Error cargando gestiones:', error);
        this.cargandoGestiones = false;
        this.message.error('No se pudieron cargar las gestiones.');
      }
    });
  }

  // ============================================
  // 🧭 Lista de casos de la cartera (navegar entre casos)
  // ============================================
  private async cargarListaCasos(cartera: string): Promise<void> {
    // Misma cartera que la lista ya cargada: solo se reubica la posición.
    if (cartera === this.carteraLista && this.listaCasos.length > 0) {
      this.desplazarAlCasoActivo();
      return;
    }

    const enCache = this.listasPorCartera.get(cartera);
    if (enCache) {
      this.listaCasos = enCache;
      this.carteraLista = cartera;
      this.desplazarAlCasoActivo();
      return;
    }

    this.listaCasos = [];
    this.carteraLista = null;
    this.cargandoLista = true;
    try {
      const casos = await this.casosDeCartera(cartera);
      // La cartera del coactivado abierto pudo cambiar mientras cargaba.
      if (this.seleccionado?.cartera === cartera) {
        this.listaCasos = casos;
        this.carteraLista = cartera;
      }
    } catch (error) {
      console.error('Error cargando la lista de casos de la cartera:', error);
      this.message.error('No se pudo cargar la lista de casos.');
    } finally {
      this.cargandoLista = false;
      this.desplazarAlCasoActivo();
    }
  }

  // Si la cartera cambió o se agregó/quitó alguien, la lista guardada ya no
  // sirve: se vuelve a leer la próxima vez que haga falta.
  private invalidarListaCasos(...carteras: (string | undefined)[]): void {
    carteras.forEach(c => {
      if (!c) return;
      this.listasPorCartera.delete(c);
      this.navegacion.olvidar(c);
    });
    if (this.sinGestionLista && carteras.includes(this.sinGestionLista.cartera)) this.sinGestionLista = null;
    if (this.conveniosLista && carteras.includes(this.conveniosLista.cartera)) this.conveniosLista = null;
    if (this.carteraLista && carteras.includes(this.carteraLista)) {
      this.carteraLista = null;
      this.listaCasos = [];
    }
  }

  get indiceCasoActual(): number {
    const cedula = this.seleccionado?.cedula;
    return cedula ? this.listaCasos.findIndex(c => c.cedula === cedula) : -1;
  }

  alternarLista(): void {
    this.listaAbierta = !this.listaAbierta;
    if (this.listaAbierta) this.desplazarAlCasoActivo();
  }

  // delta = -1 (anterior) o +1 (siguiente).
  irAlCaso(delta: number): void {
    const i = this.indiceCasoActual + delta;
    if (this.indiceCasoActual < 0 || i < 0 || i >= this.listaCasos.length) return;
    this.seleccionar(this.listaCasos[i]);
  }

  // Los casos de la cartera, ordenados, una sola vez por cartera aunque lo
  // pidan a la vez el panel "Cartera" y el de "Sin gestión".
  private casosDeCartera(cartera: string): Promise<Coactivado[]> {
    const guardados = this.listasPorCartera.get(cartera);
    if (guardados) return Promise.resolve(guardados);

    let lectura = this.lecturasCartera.get(cartera);
    if (!lectura) {
      lectura = this.coactivadosService.getTodosLosCoactivados(cartera)
        .then(casos => {
          const ordenados = [...casos].sort((a, b) => a.nombre.localeCompare(b.nombre));
          this.listasPorCartera.set(cartera, ordenados);
          return ordenados;
        })
        .finally(() => this.lecturasCartera.delete(cartera));
      this.lecturasCartera.set(cartera, lectura);
    }
    return lectura;
  }

  // ============================================
  // 🧭 Sin gestión y Convenios: otras listas para recorrer desde la ficha
  // ============================================
  // Sin ficha abierta solo tiene sentido la lista de pendientes.
  get vistaNavegacion(): 'cartera' | 'modo' | 'pendientes' {
    if (!this.seleccionado || this.modoNavegacion === 'pendientes') return 'pendientes';
    return this.modoNavegacion === 'cartera' ? 'cartera' : 'modo';
  }

  get itemsModo(): CasoModo[] {
    const lista = this.modoNavegacion === 'sin-gestion' ? this.sinGestionLista
      : this.modoNavegacion === 'convenios' ? this.conveniosLista
      : null;
    return lista && lista.cartera === this.seleccionado?.cartera ? lista.items : [];
  }

  // null = todavía no se leyó la lista de esta cartera.
  get cantidadSinGestion(): number | null {
    const lista = this.sinGestionLista;
    if (!lista || lista.cartera !== this.seleccionado?.cartera) return null;
    return lista.items.filter(i => !this.hechosSinGestion.has(i.cedula)).length;
  }

  get cantidadConvenios(): number | null {
    const lista = this.conveniosLista;
    return lista && lista.cartera === this.seleccionado?.cartera ? lista.items.length : null;
  }

  get tituloModo(): string {
    const cartera = this.seleccionado?.cartera ?? '';
    return this.modoNavegacion === 'convenios' ? `Convenios de ${cartera}` : `Sin gestión de ${cartera}`;
  }

  get vacioModo(): string {
    return this.modoNavegacion === 'convenios'
      ? 'Esta cartera no tiene razones sociales con pagos parciales.'
      : 'Todos los casos de esta cartera ya tienen al menos una gestión.';
  }

  esHechoSinGestion(item: CasoModo): boolean {
    return this.modoNavegacion === 'sin-gestion' && this.hechosSinGestion.has(item.cedula);
  }

  get indiceModoActual(): number {
    const cedula = this.seleccionado?.cedula;
    return cedula ? this.itemsModo.findIndex(i => i.cedula === cedula) : -1;
  }

  // delta = -1 (anterior) o +1 (siguiente).
  irAlModo(delta: number): void {
    const i = this.indiceModoActual + delta;
    if (this.indiceModoActual < 0 || i < 0 || i >= this.itemsModo.length) return;
    this.abrirCasoModo(this.itemsModo[i]);
  }

  abrirCasoModo(item: CasoModo): void {
    if (this.seleccionado?.cedula === item.cedula) return;
    if (item.coactivado) this.seleccionar(item.coactivado);
    else void this.abrirPorCedula(item.cedula);
  }

  trackByCasoModo(_: number, item: CasoModo): string {
    return item.cedula;
  }

  private async cargarListaModo(): Promise<void> {
    const modo = this.modoNavegacion;
    const cartera = this.seleccionado?.cartera;
    if (!cartera || (modo !== 'sin-gestion' && modo !== 'convenios')) return;

    const guardada = modo === 'sin-gestion' ? this.sinGestionLista : this.conveniosLista;
    if (guardada?.cartera === cartera) {
      this.desplazarAlCasoActivo();
      return;
    }

    const carga = ++this.cargaModo;
    this.cargandoModo = true;
    try {
      if (modo === 'sin-gestion') {
        this.sinGestionLista = { cartera, items: await this.leerSinGestion(cartera) };
        this.hechosSinGestion.clear();
      } else {
        this.conveniosLista = { cartera, items: await this.leerConvenios(cartera) };
      }
    } catch (error) {
      console.error('Error cargando la lista del panel de navegación:', error);
      this.message.error('No se pudo cargar la lista.');
    } finally {
      if (carga === this.cargaModo) this.cargandoModo = false;
      this.desplazarAlCasoActivo();
    }
  }

  private async leerSinGestion(cartera: string): Promise<CasoModo[]> {
    // Si la lista de la cartera hace falta, se reutiliza la del panel "Cartera".
    const lista = await this.navegacion.sinGestion(cartera, () => this.casosDeCartera(cartera));
    return lista.map(c => ({ cedula: c.cedula, nombre: c.nombre, coactivado: c }));
  }

  private async leerConvenios(cartera: string): Promise<CasoModo[]> {
    const convenios = await this.navegacion.convenios(cartera);
    return convenios.map(c => ({
      cedula: c.cedula,
      nombre: c.nombre,
      detalle: `${c.cancelados} de ${c.tc.length} TC cancelados · ${formatoMoneda(c.capitalPendiente)} pendiente`
    }));
  }

  // Al registrar su primera gestión, el caso deja de estar "sin gestión".
  private alRegistrarGestion(cartera: string, cedula: string): void {
    this.navegacion.marcarConGestion(cartera, cedula);
    if (this.sinGestionLista?.cartera === cartera) this.hechosSinGestion.add(cedula);
  }

  // ============================================
  // 📌 Mis pendientes (recordatorios abiertos a mi nombre)
  // ============================================

  get indicePendienteActual(): number {
    const cedula = this.seleccionado?.cedula;
    return cedula ? this.pendientes.findIndex(p => p.coactivadoId === cedula) : -1;
  }

  cambiarModoNavegacion(modo: ModoNavegacion): void {
    this.modoNavegacion = modo;
    void this.cargarListaModo();
    if (this.listaAbierta) this.desplazarAlCasoActivo();
  }

  cambiarVerPendientes(ver: string): void {
    this.verPendientesDe = ver;
    this.recalcularPendientes();
  }

  get verPendientesDeOtros(): boolean {
    return this.esAdmin && this.verPendientesDe !== VER_YO;
  }

  abrirPendiente(pendiente: PendienteCaso): void {
    if (this.seleccionado?.cedula === pendiente.coactivadoId) return;
    this.abrirPorCedula(pendiente.coactivadoId);
  }

  // delta = -1 (anterior) o +1 (siguiente).
  irAlPendiente(delta: number): void {
    const i = this.indicePendienteActual + delta;
    if (this.indicePendienteActual < 0 || i < 0 || i >= this.pendientes.length) return;
    this.abrirPendiente(this.pendientes[i]);
  }

  // Vencido = su fecha ya pasó (el de hoy todavía está a tiempo).
  esPendienteVencido(pendiente: PendienteCaso): boolean {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return pendiente.fechaLimite < hoy;
  }

  trackByPendiente(_: number, p: PendienteCaso): string {
    return p.coactivadoId;
  }

  // Al completar el último recordatorio de un caso, en "Mis pendientes" se
  // pasa solo al siguiente (ver siguientePendienteTras). En modo Cartera no se
  // cambia de caso.
  private siguienteTrasCompletar(recordatorio: AreaActivity): PendienteCaso | null | undefined {
    if (this.modoNavegacion !== 'pendientes') return undefined;
    return siguientePendienteTras(recordatorio, this.actividadesPendientes);
  }

  // Centra el caso activo en la lista solo si quedó fuera de la vista, para
  // no mover la lista debajo del cursor al hacer clic en un caso visible.
  private desplazarAlCasoActivo(): void {
    setTimeout(() => {
      const contenedor = document.querySelector<HTMLElement>('.lista-casos');
      const activo = contenedor?.querySelector<HTMLElement>('.caso-item.activo');
      if (!contenedor || !activo) return;
      const arriba = activo.offsetTop;
      const abajo = arriba + activo.offsetHeight;
      if (arriba < contenedor.scrollTop || abajo > contenedor.scrollTop + contenedor.clientHeight) {
        contenedor.scrollTop = arriba - contenedor.clientHeight / 2 + activo.offsetHeight / 2;
      }
    }, 0);
  }

  private limpiarSeleccion(): void {
    this.gestionesSub?.unsubscribe();
    this.recordatoriosSub?.unsubscribe();
    this.titulosSub?.unsubscribe();
    this.seleccionado = null;
    this.mostrarAviso = false;
    this.gestiones = [];
    this.recordatorios = [];
    this.titulos = [];
    this.filtroTitulos = '';
    this.paginaTitulos = 1;
  }

  get resumenTitulos(): ResumenTitulos {
    return resumirTitulos(this.titulos);
  }

  // La observación general más reciente que tenga alguna gestión del caso
  // (`gestiones` viene ordenada de la más nueva a la más vieja).
  private ultimaObservacion(): string {
    return this.gestiones.find(g => g.observacionGeneral?.trim())?.observacionGeneral ?? '';
  }

  private reiniciarFormularioGestion(tipo: TipoGestion = 'llamada', observacionGeneral: string = this.ultimaObservacion()): void {
    this.gestionForm.reset({
      tipo,
      descripcion: '',
      observacionGeneral,
      recordatorio: false,
      fechaRecordatorio: null,
      responsable: this.uid,
      solicitarComprobante: false,
      comprobanteTitulo: null,
      comprobanteSucursal: '',
      comprobanteTipo: 'pago',
      comprobanteMonto: null
    });
  }

  get recordatorioActivo(): boolean {
    return !!this.gestionForm.get('recordatorio')?.value;
  }

  readonly tiposComprobante = (Object.keys(TIPOS_COMPROBANTE) as TipoComprobante[]).map(value => ({ value, label: TIPOS_COMPROBANTE[value] }));

  get comprobanteActivo(): boolean {
    return !!this.gestionForm.get('solicitarComprobante')?.value;
  }

  alternarComprobante(): void {
    const control = this.gestionForm.get('solicitarComprobante')!;
    control.setValue(!control.value);
  }

  get comprobanteEsAbonoMonto(): boolean {
    return this.gestionForm.get('comprobanteTipo')?.value === 'abono_monto';
  }

  // Con "Correo" elegido se ofrece enviar el aviso pre-coactivo desde acá.
  get esTipoCorreo(): boolean {
    return this.gestionForm.get('tipo')?.value === 'correo';
  }

  // Vencido = su fecha ya pasó y sigue abierto.
  esVencido(recordatorio: AreaActivity): boolean {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return new Date(recordatorio.fechaLimite) < hoy;
  }

  // Abre el mismo modal de "editar gestión" de la bitácora, para la gestión
  // que originó este recordatorio (siempre debería estar en this.gestiones:
  // se cargan para el mismo coactivado al abrir la ficha).
  editarGestionDeRecordatorio(recordatorio: AreaActivity): void {
    const gestion = this.gestiones.find(g => g.id === recordatorio.gestionId);
    if (!gestion) {
      this.message.warning('No se encontró la gestión asociada a este recordatorio.');
      return;
    }
    this.abrirEdicionGestion(gestion);
  }

  // Lleva a la agenda compartida del área, abierta directo en el día del
  // recordatorio (vista diaria) — para ver el resto de actividades de ese día.
  irAAgendaDelRecordatorio(recordatorio: AreaActivity): void {
    const fecha = formatDate(recordatorio.fechaLimite, 'yyyy-MM-dd', 'en-US');
    this.router.navigate(['/area', AREA_IESS], { queryParams: { fecha } });
  }

  async completarRecordatorio(recordatorio: AreaActivity): Promise<void> {
    if (!recordatorio.id) return;

    this.completandoId = recordatorio.id;
    const siguiente = this.siguienteTrasCompletar(recordatorio);
    try {
      await this.gestionesService.completarRecordatorio(recordatorio.id);
      this.message.success('Recordatorio completado.');

      if (siguiente) this.abrirPendiente(siguiente);
      else if (siguiente === null) this.message.info('No te quedan pendientes.');
    } catch (error) {
      console.error('Error completando recordatorio:', error);
      this.message.error('No se pudo completar el recordatorio.');
    } finally {
      this.completandoId = null;
    }
  }

  // Aviso ante el caso que motivó esta bitácora: otra persona ya gestionó
  // hoy a este mismo coactivado.
  get ultimaGestion(): GestionCoactivado | null {
    return this.gestiones[0] ?? null;
  }

  get ultimaEsHoyDeOtro(): boolean {
    const g = this.ultimaGestion;
    return !!g && g.registradoPor.uid !== this.uid && g.fecha.toDateString() === new Date().toDateString();
  }

  get bannerMensaje(): string {
    const g = this.ultimaGestion;
    if (!g) return '';
    if (this.ultimaEsHoyDeOtro) {
      return `Hoy ya lo gestionó ${g.registradoPor.nombre} (${formatDate(g.fecha, 'HH:mm', 'en-US')})`;
    }
    return `Última gestión: ${formatDate(g.fecha, 'dd/MM/yyyy HH:mm', 'en-US')} por ${g.registradoPor.nombre}`;
  }

  // ============================================
  // ➕ Alta de coactivado
  // ============================================
  abrirAlta(cedula = ''): void {
    this.limpiarSeleccion();
    this.altaForm.reset({ cedula, nombre: '', cartera: null });
    this.mostrarAlta = true;
  }

  cancelarAlta(): void {
    this.mostrarAlta = false;
  }

  async guardarCoactivado(): Promise<void> {
    if (this.altaForm.invalid) {
      this.altaForm.markAllAsTouched();
      return;
    }

    this.guardandoCoactivado = true;
    try {
      const nuevo = await this.coactivadosService.crear(this.altaForm.value);
      this.message.success('Coactivado registrado.');
      this.invalidarListaCasos(nuevo.cartera);
      this.seleccionar(nuevo);
    } catch (error: any) {
      if (error?.message === 'YA_EXISTE') {
        await this.abrirExistente(this.altaForm.value.cedula);
      } else {
        console.error('Error registrando coactivado:', error);
        this.message.error('No se pudo registrar el coactivado.');
      }
    } finally {
      this.guardandoCoactivado = false;
    }
  }

  // Dos personas pueden intentar dar de alta la misma cédula casi a la vez:
  // la segunda no pisa nada, simplemente abre la ficha que ya existe.
  private async abrirExistente(cedula: string): Promise<void> {
    try {
      const existente = await this.coactivadosService.getByCedula(normalizarCedula(cedula));
      if (existente) {
        this.message.info('Esa cédula ya estaba registrada — abrimos su ficha.');
        this.seleccionar(existente);
        return;
      }
    } catch (error) {
      console.error('Error abriendo coactivado existente:', error);
    }
    this.message.error('No se pudo registrar el coactivado.');
  }

  // ============================================
  // ✏️ Edición (nombre / cartera / datos de contacto)
  // ============================================
  abrirEdicion(): void {
    if (!this.seleccionado) return;
    this.edicionForm.reset({
      nombre: this.seleccionado.nombre,
      cartera: this.seleccionado.cartera,
      representanteLegal: this.seleccionado.representanteLegal ?? '',
      representanteCedula: this.seleccionado.representanteCedula ?? '',
      telefono: this.seleccionado.telefono ?? '',
      correo: this.seleccionado.correo ?? ''
    });
    this.corregirRucForm.reset({ numero: '', ruc: '', razonNueva: '' });
    this.mostrarEdicion = true;
  }

  async guardarEdicion(): Promise<void> {
    if (!this.seleccionado || this.edicionForm.invalid) return;

    this.guardandoEdicion = true;
    try {
      const anterior = this.seleccionado;
      const actualizado = await this.coactivadosService.actualizar(this.seleccionado, this.edicionForm.value);
      this.seleccionado = actualizado;
      this.invalidarListaCasos(anterior.cartera, actualizado.cartera);
      this.cargarListaCasos(actualizado.cartera);
      if (this.resultados) {
        this.resultados = this.resultados.map(c => c.cedula === actualizado.cedula ? actualizado : c);
      }
      this.mostrarEdicion = false;
      this.message.success('Coactivado actualizado.');
    } catch (error) {
      console.error('Error actualizando coactivado:', error);
      this.message.error('No se pudo actualizar el coactivado.');
    } finally {
      this.guardandoEdicion = false;
    }
  }

  // ============================================
  // 🗑️ Eliminación (solo admin)
  // ============================================
  get esAdmin(): boolean {
    return this.registersService.isCurrentUserAdmin();
  }

  get confirmacionValida(): boolean {
    return !!this.seleccionado && this.confirmacionCedula.trim() === this.seleccionado.cedula;
  }

  abrirEliminacion(): void {
    this.confirmacionCedula = '';
    this.mostrarEliminacion = true;
  }

  async confirmarEliminacion(): Promise<void> {
    const coactivado = this.seleccionado;
    if (!coactivado || !this.esAdmin || !this.confirmacionValida) return;

    this.eliminando = true;
    try {
      await this.coactivadosService.eliminar(coactivado.cedula);
      this.mostrarEliminacion = false;
      this.invalidarListaCasos(coactivado.cartera);
      this.limpiarSeleccion();
      this.resultados = this.resultados?.filter(c => c.cedula !== coactivado.cedula) ?? null;
      this.message.success('Coactivado eliminado con sus gestiones y recordatorios.');
    } catch (error) {
      console.error('Error eliminando coactivado:', error);
      this.message.error('No se pudo eliminar por completo. Vuelve a intentarlo.');
    } finally {
      this.eliminando = false;
    }
  }

  // ============================================
  // 📝 Nueva gestión
  // ============================================
  async registrarGestion(): Promise<void> {
    if (!this.seleccionado || this.gestionForm.invalid) return;

    const { cedula, cartera } = this.seleccionado;
    this.guardandoGestion = true;
    try {
      const { tipo, descripcion, observacionGeneral, recordatorio, fechaRecordatorio, responsable } = this.gestionForm.value;
      const gestionId = await this.gestionesService.registrarGestion({
        coactivadoId: this.seleccionado.cedula,
        coactivadoNombre: this.seleccionado.nombre,
        cartera: this.seleccionado.cartera,
        tipo,
        descripcion,
        observacionGeneral: observacionGeneral || undefined
      });

      if (this.comprobanteActivo) await this.solicitarComprobante(gestionId);

      if (recordatorio) {
        await this.crearRecordatorio(gestionId, descripcion, fechaRecordatorio, responsable);
      } else {
        this.message.success('Gestión registrada.');
      }

      // Lo que se acaba de guardar pasa a ser la última observación: la siguiente gestión parte de ahí.
      this.reiniciarFormularioGestion(tipo, observacionGeneral?.trim() || this.ultimaObservacion());
      this.alRegistrarGestion(cartera, cedula);
    } catch (error) {
      console.error('Error registrando gestión:', error);
      this.message.error('No se pudo registrar la gestión.');
    } finally {
      this.guardandoGestion = false;
    }
  }

  // La gestión ya quedó guardada: si la solicitud falla no se pierde nada, solo
  // se avisa para volver a pedirla. Queda en la cola de la cartera del
  // coactivado (un correo al IESS por cartera) con el mismo gestionId.
  private async solicitarComprobante(gestionId: string): Promise<void> {
    const seleccionado = this.seleccionado!;
    const { comprobanteTitulo, comprobanteSucursal, comprobanteTipo, comprobanteMonto } = this.gestionForm.value;
    const entrada = { tituloNumero: comprobanteTitulo, sucursal: comprobanteSucursal, tipo: comprobanteTipo, monto: comprobanteMonto };

    try {
      const error = validarSolicitud(entrada);
      if (error) throw new Error(error);
      const pendientes = await firstValueFrom(this.comprobantesService.getPendientes());
      const id = await this.comprobantesService.crear({
        ...entrada,
        coactivadoId: seleccionado.cedula,
        coactivadoNombre: seleccionado.nombre,
        cartera: seleccionado.cartera,
        gestionId
      }, pendientes);

      if (id) this.message.success(`Comprobante agregado a los pendientes de ${seleccionado.cartera}.`);
      else this.message.info('Ese comprobante ya estaba pendiente: no se agregó otra vez.');
    } catch (error) {
      console.error('Error solicitando comprobante:', error);
      this.message.warning('La gestión se guardó, pero no se pudo agregar el comprobante a pendientes. Vuelve a pedirlo.');
    }
  }

  // La gestión ya quedó guardada: si el recordatorio falla no se pierde
  // nada, solo se avisa para crearlo a mano desde la agenda.
  private async crearRecordatorio(gestionId: string, descripcion: string, fecha: Date, responsableUid: string): Promise<void> {
    const responsable = this.responsables.find(r => r.uid === responsableUid)
      ?? { uid: this.uid ?? '', nombre: this.registersService.getCurrentRegister()?.displayName ?? 'Usuario' };

    try {
      await this.gestionesService.crearRecordatorio({
        coactivado: this.seleccionado!,
        gestionId,
        descripcion,
        fecha,
        responsable
      });
      this.message.success('Gestión registrada y recordatorio creado en la agenda.');
    } catch (error) {
      console.error('Error creando recordatorio:', error);
      this.message.warning('La gestión se guardó, pero no se pudo crear el recordatorio en la agenda. Créalo desde la agenda.');
    }
  }

  // ============================================
  // ✏️ Gestión individual: editar (todo el área) / eliminar (solo admin)
  // ============================================
  abrirEdicionGestion(gestion: GestionCoactivado): void {
    this.gestionEditando = gestion;
    this.edicionGestionForm.reset({ tipo: gestion.tipo, descripcion: gestion.descripcion, observacionGeneral: gestion.observacionGeneral ?? '' });

    // Si la gestión tiene un recordatorio abierto, su fecha se puede corregir
    // acá mismo. Arranca en la fecha actual solo si todavía se puede elegir
    // (un vencido arranca vacío: hay que elegir otra).
    this.recordatorioEditando = this.recordatorios.find(r => r.gestionId === gestion.id) ?? null;
    const actual = this.recordatorioEditando ? new Date(this.recordatorioEditando.fechaLimite) : null;
    this.fechaRecordatorioEdicion = actual && !this.fechaNoDisponible(actual) ? actual : null;

    this.mostrarEdicionGestion = true;
  }

  async guardarEdicionGestion(): Promise<void> {
    const gestion = this.gestionEditando;
    if (!gestion?.id || this.edicionGestionForm.invalid) return;

    // ¿Se eligió otra fecha para el recordatorio? En "Mis pendientes", si pasa
    // a un día futuro deja de ser un pendiente de hoy y se pasa solo al
    // siguiente caso, igual que al completarlo.
    const recordatorio = this.recordatorioEditando;
    const nueva = this.fechaRecordatorioEdicion;
    const cambiaFecha = !!recordatorio?.id && !!nueva
      && nueva.toDateString() !== new Date(recordatorio.fechaLimite).toDateString();
    const siguiente = cambiaFecha && recordatorio && nueva && this.modoNavegacion === 'pendientes' && !esVencidaODeHoy(nueva)
      ? siguientePendienteTras(recordatorio, this.actividadesPendientes)
      : undefined;

    this.guardandoEdicionGestion = true;
    try {
      await this.gestionesService.editarGestion(gestion.id, this.edicionGestionForm.value);
      this.mostrarEdicionGestion = false;
      this.gestionEditando = null;

      // La gestión ya quedó guardada: si la fecha falla se avisa aparte, sin
      // dar por perdida la edición.
      let fechaCambiada = false;
      if (cambiaFecha && recordatorio?.id && nueva) {
        try {
          await this.gestionesService.reprogramarRecordatorio(recordatorio.id, nueva);
          fechaCambiada = true;
        } catch (error) {
          console.error('Error reprogramando el recordatorio:', error);
          this.message.warning('La gestión se guardó, pero no se pudo cambiar la fecha del recordatorio.');
        }
      }

      this.message.success(
        fechaCambiada
          ? `Gestión actualizada. Recordatorio reprogramado para el ${formatDate(nueva!, 'dd/MM/yyyy', 'en-US')}.`
          : 'Gestión actualizada.'
      );

      if (fechaCambiada && siguiente) this.abrirPendiente(siguiente);
      else if (fechaCambiada && siguiente === null) this.message.info('No te quedan pendientes.');
    } catch (error) {
      console.error('Error editando gestión:', error);
      this.message.error('No se pudo actualizar la gestión.');
    } finally {
      this.guardandoEdicionGestion = false;
    }
  }

  async eliminarGestion(gestion: GestionCoactivado): Promise<void> {
    if (!gestion.id || !this.esAdmin) return;

    this.eliminandoGestionId = gestion.id;
    try {
      await this.gestionesService.eliminarGestion(gestion.id);
      this.message.success('Gestión eliminada.');
    } catch (error) {
      console.error('Error eliminando gestión:', error);
      this.message.error('No se pudo eliminar la gestión.');
    } finally {
      this.eliminandoGestionId = null;
    }
  }

  // Detalle de la marca "editada" (quién y cuándo), para el tooltip.
  textoEdicion(gestion: GestionCoactivado): string {
    if (!gestion.editadoPor) return '';
    const cuando = gestion.fechaEdicion ? formatDate(gestion.fechaEdicion, 'dd/MM/yyyy HH:mm', 'en-US') : '';
    return `Editada por ${gestion.editadoPor.nombre}${cuando ? ' el ' + cuando : ''}`;
  }

  tipoLabel(tipo: TipoGestion): string {
    return TIPOS_GESTION[tipo];
  }

  tipoColor(tipo: TipoGestion): string {
    switch (tipo) {
      case 'llamada': return 'geekblue';
      case 'correo': return 'orange';
      case 'mensaje': return 'green';
      case 'reunion': return 'purple';
      case 'migrado': return 'default';
      default: return 'default';
    }
  }

  trackByCedula(index: number, c: Coactivado): string {
    return c.cedula;
  }

  trackById(index: number, g: GestionCoactivado): string | undefined {
    return g.id;
  }

  trackByActividad(index: number, a: AreaActivity): string | undefined {
    return a.id;
  }

  fechaCorta(iso?: string): string {
    return fechaCorta(iso);
  }

  trackByTitulo(index: number, t: TituloCredito): string {
    return t.numero;
  }

  // ============================================
  // 💰 Registrar abono / pago total de un título
  // ============================================
  // Un título con abonos sigue abierto: se le puede registrar otro pago (se
  // suma al historial) hasta que se registra el pago por totalidad.
  abrirCancelacion(t: TituloCredito): void {
    this.tituloCancelando = t;
    this.cancelacionForm.reset({ tipo: 'abono', montoCancelado: null, honorario: null, comprobante: '', fecha: new Date() });
    this.mostrarCancelacion = true;
  }

  cerrarCancelacion(): void {
    this.mostrarCancelacion = false;
    this.tituloCancelando = null;
  }

  // No se puede registrar un pago con fecha futura.
  readonly fechaFutura = (fecha: Date): boolean => {
    const fin = new Date();
    fin.setHours(23, 59, 59, 999);
    return fecha > fin;
  };

  // Lo pagado antes de este pago, para mostrar cómo queda el total.
  get pagadoAntes(): number {
    return this.tituloCancelando ? totalPagado(this.tituloCancelando) : 0;
  }

  get pagosAnteriores(): number {
    return this.tituloCancelando ? historialDePagos(this.tituloCancelando).length : 0;
  }

  get totalConEstePago(): number {
    const monto = Number(this.cancelacionForm.value.montoCancelado) || 0;
    return Math.round((this.pagadoAntes + monto) * 100) / 100;
  }

  // Historial de pagos de un título (en el orden en que se hicieron).
  tieneHistorialPagos(t: TituloCredito): boolean {
    return (t.tipoCancelacion === 'abono' || t.tipoCancelacion === 'pago_total')
      && ((t.pagos?.length ?? 0) > 0 || (t.montoCancelado ?? 0) > 0);
  }

  // Un título con abonos sigue abierto: se le pueden registrar más pagos. El
  // pago por totalidad (o un estado final) cierra el título.
  admitePagos(t: TituloCredito): boolean {
    return t.tipoCancelacion !== 'pago_total' && !esAnulado(t) && !esEnConvenio(t);
  }

  // El historial se abre desde la etiqueta del abono (o del "Pagado") del
  // título. Se lee siempre del título vivo de la lista, así que al reversar un
  // pago el modal se actualiza solo.
  abrirHistorialPagos(t: TituloCredito): void {
    this.numeroHistorial = t.numero;
    this.recalcularHistorial();
    this.mostrarHistorialPagos = true;
  }

  cerrarHistorialPagos(): void {
    this.mostrarHistorialPagos = false;
    this.numeroHistorial = null;
    this.filasHistorial = [];
  }

  get tituloHistorial(): TituloCredito | null {
    return this.numeroHistorial ? this.titulos.find(t => t.numero === this.numeroHistorial) ?? null : null;
  }

  // Se arma una vez cuando cambia el título (no en un getter: en cada revisión
  // crearía objetos nuevos). Orden cronológico; los que no tienen fecha
  // (anteriores al historial) primero. `indice` es la posición en
  // historialDePagos, que es lo que necesita reversarPago.
  private recalcularHistorial(): void {
    const t = this.tituloHistorial;
    this.filasHistorial = !t ? [] : historialDePagos(t)
      .map((pago, indice) => ({ pago, indice }))
      .sort((a, b) => (a.pago.fecha?.getTime?.() ?? 0) - (b.pago.fecha?.getTime?.() ?? 0) || a.indice - b.indice);
  }

  // Solo admin: reversa un pago puntual (no todos). En un título ya cancelado
  // por totalidad lo reabre.
  async reversarPago(indice: number): Promise<void> {
    const t = this.tituloHistorial;
    if (!t || !this.esAdmin || this.reversandoIndice !== null) return;

    this.reversandoIndice = indice;
    try {
      const quedan = await this.titulosService.reversarPago(t.numero, indice);
      this.message.success(quedan === 0 ? 'Pago reversado. El título quedó sin pagos.' : 'Pago reversado.');
      if (quedan === 0) this.cerrarHistorialPagos();
    } catch (error: any) {
      console.error('Error reversando el pago:', error);
      this.message.error(error?.message === 'El pago ya no existe.' ? error.message : 'No se pudo reversar el pago.');
    } finally {
      this.reversandoIndice = null;
    }
  }

  // Solo admin: borra todos los pagos del título desde el historial.
  async deshacerTodosLosPagos(): Promise<void> {
    const t = this.tituloHistorial;
    if (!t || !this.esAdmin) return;
    if (await this.deshacerCancelacion(t)) this.cerrarHistorialPagos();
  }

  // ============================================
  // 🔧 Corregir RUC de un título (solo admin) — desde el modal "Editar
  // coactivado": se elige cuál de sus títulos mover y a qué RUC.
  // ============================================
  async guardarCorreccionRuc(): Promise<void> {
    if (this.corregirRucForm.invalid) return;

    this.guardandoCorreccionRuc = true;
    try {
      const v = this.corregirRucForm.value;
      const { coactivadoCreado } = await this.coactivadosService.corregirRucTitulo(
        v.numero,
        v.ruc,
        v.razonNueva || undefined
      );
      this.message.success(
        `Título ${v.numero} reasignado al RUC ${v.ruc}${coactivadoCreado ? ' (coactivado nuevo creado)' : ''}.`
      );
      this.corregirRucForm.reset({ numero: '', ruc: '', razonNueva: '' });
    } catch (error: any) {
      if (error?.message === 'FALTA_RAZON_SOCIAL') {
        this.message.warning('Ese RUC no existe todavía — completa la razón social para crearlo.');
      } else if (error?.message === 'RUC_INVALIDO') {
        this.message.warning('El RUC debe tener 10 dígitos (13 si es RUC).');
      } else if (error?.message === 'TITULO_NO_EXISTE') {
        this.message.error('Ese título ya no existe.');
      } else {
        console.error('Error corrigiendo RUC del título:', error);
        this.message.error('No se pudo corregir el RUC.');
      }
    } finally {
      this.guardandoCorreccionRuc = false;
    }
  }

  async guardarCancelacion(): Promise<void> {
    if (!this.tituloCancelando) return;
    if (this.cancelacionForm.invalid) {
      this.cancelacionForm.markAllAsTouched();
      this.message.warning('Completa el monto antes de guardar.');
      return;
    }

    this.guardandoCancelacion = true;
    try {
      const v = this.cancelacionForm.value;
      const acumulado = this.totalConEstePago;
      await this.titulosService.registrarCancelacion(this.tituloCancelando.numero, {
        tipo: v.tipo,
        montoCancelado: v.montoCancelado,
        honorario: v.tipo === 'pago_total' ? v.honorario : undefined,
        comprobante: v.comprobante,
        fecha: v.fecha ?? undefined
      });
      this.message.success(
        v.tipo === 'pago_total'
          ? `Título cancelado por totalidad. Total pagado: ${formatoMoneda(acumulado)}.`
          : `Abono registrado. Pagado hasta ahora: ${formatoMoneda(acumulado)}.`
      );
      this.cerrarCancelacion();
    } catch (error: any) {
      console.error('Error registrando la cancelación:', error);
      this.message.error(error?.message?.startsWith('Este título') || error?.message?.startsWith('A un título')
        ? error.message
        : 'No se pudo registrar el pago.');
    } finally {
      this.guardandoCancelacion = false;
    }
  }

  // Solo admin: corrige una cancelación/abono registrada por error.
  async deshacerCancelacion(t: TituloCredito): Promise<boolean> {
    try {
      await this.titulosService.deshacerCancelacion(t);
      this.message.success('Pagos del título deshechos.');
      return true;
    } catch (error) {
      console.error('Error deshaciendo la cancelación:', error);
      this.message.error('No se pudo deshacer la cancelación.');
      return false;
    }
  }

  // Solo admin: marca un título sin pago registrado como "cancelado en
  // convenio" o "anulado" (no cuentan como pagados, ver titulos-credito.util).
  async marcarEstadoTitulo(t: TituloCredito, estado: typeof ESTADO_CONVENIO | typeof ESTADO_ANULADO): Promise<void> {
    try {
      await this.titulosService.marcarEstadoTitulo(t.numero, estado);
      this.message.success(estado === ESTADO_ANULADO ? 'Título marcado como anulado.' : 'Título marcado como cancelado en convenio.');
    } catch (error) {
      console.error('Error marcando el estado:', error);
      this.message.error('No se pudo marcar el estado.');
    }
  }

  // Solo admin: quita la marca de "Cancelado" que trae el Excel cuando el
  // título nunca tuvo un pago real registrado (error de digitación en la
  // matriz del IESS).
  async revertirEstadoCancelado(t: TituloCredito): Promise<void> {
    try {
      await this.titulosService.revertirEstadoCancelado(t.numero);
      this.message.success('Estado revertido.');
    } catch (error) {
      console.error('Error revirtiendo el estado:', error);
      this.message.error('No se pudo revertir el estado.');
    }
  }
}
