import { Routes } from '@angular/router';
import { ItinerarioComponent } from './pages/admin-itinerario/itinerario/itinerario.component';
import { ItinerarioFormComponent } from './pages/admin-itinerario/itinerario-form/itinerario-form.component';
import { HistoryItinerarioComponent } from './pages/admin-itinerario/history-itinerario/history-itinerario.component';
import { LoginComponent } from './pages/login/login.component';
import { WelcomeComponent } from './pages/welcome/welcome.component';
import { canActivate, redirectUnauthorizedTo, hasCustomClaim, AuthPipe } from '@angular/fire/auth-guard';
import { DmdProcOrdinarioComponent } from './pages/demandas-bp/dmd-proc-ordinario/dmd-proc-ordinario.component';
import { AreaDetailComponentComponent } from './pages/area-detail-component/area-detail-component.component';
import { MatrizDocIsffaComponent } from './pages/matriz-doc-isffa/matriz-doc-isffa.component';
import { ProcesosComponent } from './pages/gestionProcesos/procesos/procesos.component';
import { ConsultasComponent } from './components/consultas/consultas.component';
import { UserAreaAdminComponent } from './pages/user-admin/user-area-admin/user-area-admin.component';
import { AdminGuard } from './guards/guards/admin.guard';
import { payrollGuard } from './guards/payroll/payroll.guard';
import { PayrollEmployeesComponent } from './pages/payroll/payroll-employees/payroll-employees.component';
import { PayrollRolesComponent } from './pages/payroll/payroll-roles/payroll-roles.component';
import { PayrollRolDetailComponent } from './pages/payroll/payroll-rol-detail/payroll-rol-detail.component';
import { PayrollReciboComponent } from './pages/payroll/payroll-recibo/payroll-recibo.component';
import { solicitudesAprobarGuard } from './guards/solicitudesPermiso/solicitudes-aprobar.guard';
import { MisSolicitudesComponent } from './pages/permisos/mis-solicitudes/mis-solicitudes.component';
import { SolicitudesAprobarComponent } from './pages/permisos/solicitudes-aprobar/solicitudes-aprobar.component';
import { SaldoVacacionesComponent } from './pages/permisos/saldo-vacaciones/saldo-vacaciones.component';
import { SaldoVacacionesDetalleComponent } from './pages/permisos/saldo-vacaciones-detalle/saldo-vacaciones-detalle.component';
import { iessGuard } from './guards/iess/iess.guard';
import { tramitesIessGuard } from './guards/tramites/tramites-iess.guard';
import { IessTramitesComponent } from './pages/iess-tramites/iess-tramites.component';
import { IessBitacoraComponent } from './pages/iess-bitacora/iess-bitacora.component';
import { IessReportesComponent } from './pages/iess-reportes/iess-reportes.component';
import { IessTitulosComponent } from './pages/iess-titulos/iess-titulos.component';
import { IessCarteraComponent } from './pages/iess-cartera/iess-cartera.component';
import { IessRecuperacionComponent } from './pages/iess-recuperacion/iess-recuperacion.component';
import { IessPagosComponent } from './pages/iess-pagos/iess-pagos.component';
import { IessNotasDuplicadasComponent } from './pages/iess-notas-duplicadas/iess-notas-duplicadas.component';
import { IessConveniosComponent } from './pages/iess-convenios/iess-convenios.component';
import { IessComprobantesComponent } from './pages/iess-comprobantes/iess-comprobantes.component';
import { alianzaGuard } from './guards/alianza/alianza.guard';
import { AlianzaCobranzaComponent } from './pages/alianza-cobranza/alianza-cobranza.component';
import { AlianzaCargaComponent } from './pages/alianza-carga/alianza-carga.component';
import { AlianzaReportesComponent } from './pages/alianza-reportes/alianza-reportes.component';
import { UnauthorizedComponent } from './pages/error/unauthorized/unauthorized.component';
import { NotFoundComponent } from './pages/error/not-found/not-found.component';
import { ConcursoAdminComponent } from './pages/concurso-admin/concurso-admin.component';
import { ConcursoVotarComponent } from './pages/concurso-votar/concurso-votar.component';

// Redirección para usuarios no autenticados
export const redirectUnauthorizedToLogin = () => redirectUnauthorizedTo(['/login']);

// Redirección para usuarios sin permisos (roles)
export const redirectUnauthorizedToHome = () => redirectUnauthorizedTo(['/welcome']);

// Agrupación de rutas para mejor organización
const publicRoutes: Routes = [
  { path: '', component: LoginComponent },
  { path: 'login', component: LoginComponent },
  { path: 'consultas', component: ConsultasComponent },
  // Concurso de disfraces (temporal): página del jurado, sin sesión.
  { path: 'votar', component: ConcursoVotarComponent },
];

const basicProtectedRoutes: Routes = [
  { path: 'welcome', component: WelcomeComponent },
  { path: 'area/:id', component: AreaDetailComponentComponent },
  { path: 'permisos', component: MisSolicitudesComponent },
].map(route => ({
  ...route,
  ...canActivate(redirectUnauthorizedToLogin)
}));

const adminRoutes: Routes = [
  { path: 'itinerario', component: ItinerarioComponent },
  { path: 'itinerario-form', component: ItinerarioFormComponent },
  { path: 'history-itinerario', component: HistoryItinerarioComponent },
  { path: 'dmd-proc-ordinario', component: DmdProcOrdinarioComponent },
  { path: 'matriz-doc-isffa', component: MatrizDocIsffaComponent },
  { path: 'procesos', component: ProcesosComponent },
].map(route => ({
  ...route,
  ...canActivate(redirectUnauthorizedToLogin)
}));

// canActivate(redirectUnauthorizedToLogin) devuelve { canActivate: [AuthGuard], data: {...} }.
// Un simple {...route, ...canActivate(...)} PISA cualquier canActivate propio de la ruta
// (ej. AdminGuard) en vez de combinarlo — por eso acá se combinan los arrays a mano.
function withAuthAnd(extraGuards: any[]) {
  const authConfig = canActivate(redirectUnauthorizedToLogin);
  return (route: any) => ({
    ...route,
    ...authConfig,
    canActivate: [...authConfig.canActivate, ...extraGuards]
  });
}

const superAdminRoutes: Routes = [
  { path: 'admin/users', component: UserAreaAdminComponent },
  { path: 'iess/reportes', component: IessReportesComponent },
  { path: 'iess/titulos', component: IessTitulosComponent },
  { path: 'iess/recuperacion', component: IessRecuperacionComponent },
  { path: 'iess/pagos', component: IessPagosComponent },
  { path: 'iess/duplicados', component: IessNotasDuplicadasComponent },
  { path: 'concurso', component: ConcursoAdminComponent },
].map(withAuthAnd([AdminGuard]));

const payrollRoutes: Routes = [
  { path: 'payroll/employees', component: PayrollEmployeesComponent },
  { path: 'payroll/roles', component: PayrollRolesComponent },
  { path: 'payroll/roles/:id', component: PayrollRolDetailComponent },
  { path: 'payroll/recibo/:rolId/:employeeId', component: PayrollReciboComponent },
].map(withAuthAnd([payrollGuard]));

const solicitudesAprobarRoutes: Routes = [
  { path: 'permisos/aprobar', component: SolicitudesAprobarComponent },
  { path: 'permisos/saldos', component: SaldoVacacionesComponent },
  { path: 'permisos/saldos/:id', component: SaldoVacacionesDetalleComponent },
].map(withAuthAnd([solicitudesAprobarGuard]));

const iessRoutes: Routes = [
  { path: 'iess/bitacora', component: IessBitacoraComponent },
  { path: 'iess/cartera/:cartera', component: IessCarteraComponent },
  { path: 'iess/convenios', component: IessConveniosComponent },
  { path: 'iess/comprobantes', component: IessComprobantesComponent },
].map(withAuthAnd([iessGuard]));

// Trámites del IESS: el admin y quien el admin elija (no depende del área).
const tramitesIessRoutes: Routes = [
  { path: 'iess/tramites', component: IessTramitesComponent },
].map(withAuthAnd([tramitesIessGuard]));

// Cobranza extrajudicial de Alianza del Valle (área `alianza-del-valle`).
// La carga del corte es solo admin (AdminGuard además del de área).
const alianzaRoutes: Routes = [
  { path: 'alianza/cobranza', component: AlianzaCobranzaComponent },
  { path: 'alianza/reportes', component: AlianzaReportesComponent },
].map(withAuthAnd([alianzaGuard]));

const alianzaAdminRoutes: Routes = [
  { path: 'alianza/carga', component: AlianzaCargaComponent },
].map(withAuthAnd([alianzaGuard, AdminGuard]));

const errorRoutes: Routes = [
  { path: 'unauthorized', component: UnauthorizedComponent }, 
  { path: 'not-found', component: NotFoundComponent }, 
  { path: '**', redirectTo: '/not-found' }
];

// Combina todas las rutas
export const routes: Routes = [
  ...publicRoutes,
  ...basicProtectedRoutes,
  ...adminRoutes,
  ...superAdminRoutes,
  ...payrollRoutes,
  ...solicitudesAprobarRoutes,
  ...iessRoutes,
  ...tramitesIessRoutes,
  ...alianzaRoutes,
  ...alianzaAdminRoutes,
  ...errorRoutes
];