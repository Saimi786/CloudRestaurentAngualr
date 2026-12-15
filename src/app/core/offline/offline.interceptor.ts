import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, tap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { ConnectivityService, isUnreachable } from './connectivity.service';
import { offlineDb } from './offline-db';

/**
 * The reads a till needs before it can ring anything up: the menu, its categories,
 * modifiers and taxes, the branch and its tables, and what the receipt prints. Their last
 * good answers are kept on the device and served back when the server can't be reached.
 * Nothing else is kept — a stale report or order list would be worse than an error.
 */
const CACHEABLE = [
  /^\/products(\/[^/]+\/modifier-groups|\/modifier-group-map)?$/, /^\/categories$/, /^\/modifier-groups(\/[^/]+)?$/,
  /^\/tax-rates$/, /^\/branches(\/[^/]+)?$/, /^\/tables$/, /^\/tenants\/current$/,
  /^\/settings/, /^\/orders\/service-staff$/, /^\/kitchen-stations$/
];

export const offlineInterceptor: HttpInterceptorFn = (req, next) => {
  const connectivity = inject(ConnectivityService);
  const auth = inject(AuthService);

  const api = req.url.startsWith(environment.apiBaseUrl);
  const path = api ? req.url.slice(environment.apiBaseUrl.length) : '';
  const cacheable = api && req.method === 'GET' && CACHEABLE.some(r => r.test(path));
  // Per user: two people sharing a till must never be shown each other's data.
  const key = `${auth.user()?.userId ?? 'anon'}|${req.urlWithParams}`;

  return next(req).pipe(
    tap(event => {
      if (!api || !(event instanceof HttpResponse)) return;
      connectivity.reportSuccess();
      if (cacheable && event.ok) void offlineDb.put('http', key, event.body).catch(() => {});
    }),
    catchError(err => {
      if (!api || !isUnreachable(err)) {
        // Any answer at all, even a refusal, proves the server is there.
        if (api) connectivity.reportSuccess();
        return throwError(() => err);
      }
      connectivity.reportFailure();
      if (!cacheable) return throwError(() => err);
      return from(offlineDb.get<unknown>('http', key).catch(() => undefined)).pipe(
        switchMap(body => body === undefined
          ? throwError(() => err)
          : [new HttpResponse({ status: 200, body, url: req.url })])
      );
    })
  );
};
