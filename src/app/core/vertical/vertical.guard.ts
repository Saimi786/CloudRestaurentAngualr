import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs/operators';
import { NotificationService } from '../notifications/notification.service';
import { VerticalFeature, VerticalService } from './vertical.service';

/**
 * Blocks a route that belongs to another vertical. Hiding a sidebar link is cosmetic —
 * a bookmarked or typed URL would still open a Kitchen Display for a clothing shop —
 * so every vertical-specific route carries this too.
 */
export function requiresFeature(feature: VerticalFeature): CanActivateFn {
  return () => {
    const vertical = inject(VerticalService);
    const router = inject(Router);
    const notify = inject(NotificationService);

    return vertical.ensureLoaded().pipe(
      map(() => {
        if (vertical.can(feature)) return true;
        notify.info('That area is only available for restaurant businesses.');
        return router.createUrlTree(['/dashboard']);
      })
    );
  };
}
