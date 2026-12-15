import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideZoneChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { environment } from '../environments/environment';
import { authInterceptor } from './core/auth/auth.interceptor';
import { OfflineSyncService } from './core/offline/offline-sync.service';
import { offlineInterceptor } from './core/offline/offline.interceptor';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // Row menus deep-link to a section (…/statement#ledger); without this the
      // fragment is parsed and then ignored.
      withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' })
    ),
    provideHttpClient(withInterceptors([authInterceptor, offlineInterceptor])),
    // Started with the app, not the till: sales rung up offline must be sent from
    // whichever screen is open when the connection returns.
    provideAppInitializer(() => { inject(OfflineSyncService); }),
    // Keeps the app itself on the device, so the till still opens when it is restarted
    // without a connection. Production only: in development it would serve stale code.
    provideServiceWorker('ngsw-worker.js', {
      enabled: environment.production,
      registrationStrategy: 'registerWhenStable:30000'
    })
  ]
};
