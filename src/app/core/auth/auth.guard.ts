import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ConnectivityService } from '../offline/connectivity.service';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.user() && auth.isRiderOnly() && !state.url.startsWith('/deliveries'))
    return router.createUrlTree(['/deliveries']);

  if (auth.isAuthenticated()) return true;

  // A session that ran out while the server is unreachable can't be renewed, and sending
  // the cashier to a login page that cannot work would stop the till. Let them carry on;
  // the server still checks the token on everything once it is back.
  if (auth.user() && !inject(ConnectivityService).online()) return true;

  return router.createUrlTree(['/login']);
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return auth.isAuthenticated() ? router.createUrlTree(['/dashboard']) : true;
};
