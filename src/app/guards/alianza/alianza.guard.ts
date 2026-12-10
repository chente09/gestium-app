import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { NzMessageService } from 'ng-zorro-antd/message';

import { RegistersService } from '../../services/registers/registers.service';
import { UsersService } from '../../services/users/users.service';
import { AREA_ALIANZA } from '../../services/alianza/operaciones.util';

// Cobranza de Alianza del Valle: admin y coordinador (acceso a todas las
// áreas) o quien tenga el área asignada. Mismo patrón que los demás guards:
// awaitear usersService.user$ para no desloguear en un refresh duro.
export const alianzaGuard: CanActivateFn = async () => {
  const registersService = inject(RegistersService);
  const usersService = inject(UsersService);
  const router = inject(Router);
  const message = inject(NzMessageService);

  const user = await firstValueFrom(usersService.user$);
  if (!user) {
    router.navigate(['/login']);
    return false;
  }

  const register = registersService.currentRegister
    ?? await registersService.getRegisterByUid(user.uid);

  const tieneAcceso = !!register && register.activo &&
    (register.role === 'admin' || register.role === 'coordinador' || register.areaAsignada === AREA_ALIANZA);

  if (tieneAcceso) {
    if (!registersService.currentRegister) registersService.currentRegister = register!;
    return true;
  }

  message.error('No tiene permisos para acceder a la cobranza de Alianza del Valle');
  router.navigate(['/welcome']);
  return false;
};
