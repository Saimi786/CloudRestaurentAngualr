import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, of, shareReplay, tap } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { TenantsApi } from '../api/tenants.api';
import { AuthService } from '../auth/auth.service';
import { BusinessType, TenantDto } from '../models';

/**
 * Capabilities that only make sense for some verticals. A Tenant carries a single
 * BusinessType, so this is a lookup, not a flags combo — see CLAUDE.md, "No vertical
 * mixing per tenant".
 */
export type VerticalFeature =
  | 'kitchen'      // Kitchen Display System
  | 'tables'       // floor plans, tables, table service
  | 'recipes'      // ingredient breakdown + auto-deduction
  | 'modifiers'    // extra cheese, no onion
  | 'eightySix'    // "86" a dish for the shift
  | 'kot'          // kitchen order tickets on a product
  | 'dineIn';      // dine-in order type

/**
 * Features a restaurant has and a shop does not. Everything absent from this list —
 * catalog, pricing, inventory, purchases, CRM, cash, reports — is generic and shows
 * for every vertical.
 */
const RESTAURANT_ONLY: readonly VerticalFeature[] =
  ['kitchen', 'tables', 'recipes', 'modifiers', 'eightySix', 'kot', 'dineIn'];

const CACHE_KEY = 'cr.vertical';

/**
 * Answers "what kind of business is signed in?" for the whole app.
 *
 * BusinessType lives on the Tenant server-side, but nothing was reading it, so every
 * tenant got the restaurant menu. This service is the single place that reads it, and
 * the sidebar, the route guards and the vertical-specific form fields all defer to it.
 *
 * The last-known value is cached in localStorage against its tenant id so the sidebar
 * renders correctly on the very first paint instead of flashing the wrong vertical;
 * the cache is ignored the moment the signed-in tenant differs (a SuperAdmin dropping
 * into a location's support account, for instance).
 */
@Injectable({ providedIn: 'root' })
export class VerticalService {
  private readonly api = inject(TenantsApi);
  private readonly auth = inject(AuthService);

  private readonly _tenant = signal<TenantDto | null>(this.readCache());
  readonly tenant = this._tenant.asReadonly();

  /** Restaurant is the safe default: it is a superset, so nothing is wrongly hidden. */
  readonly businessType = computed<BusinessType>(
    () => this._tenant()?.businessType ?? BusinessType.Restaurant);

  readonly isRestaurant = computed(() => this.businessType() === BusinessType.Restaurant);
  readonly isRetail = computed(() => this.businessType() === BusinessType.Retail);

  /** "Restaurant Suite" / "Retail Suite" — shown under the brand mark. */
  readonly verticalLabel = computed(() => {
    switch (this.businessType()) {
      case BusinessType.Retail: return 'Retail Suite';
      case BusinessType.Wholesale: return 'Wholesale Suite';
      default: return 'Restaurant Suite';
    }
  });

  private inFlight: Observable<TenantDto | null> | null = null;
  /** Tenant the cached observable belongs to, so a session switch invalidates it. */
  private loadedFor: string | null = null;

  /**
   * Resolves once the vertical is known. Guards subscribe to this so a deep link is
   * decided against real data rather than the cached guess. Errors resolve to null
   * rather than throwing — a reporting endpoint being down should not lock the user
   * out of the whole app.
   */
  ensureLoaded(): Observable<TenantDto | null> {
    const signedInTenant = this.auth.state()?.tenantId ?? null;

    // Signing in as someone else — a SuperAdmin dropping into a location's support
    // account, say — must not keep answering with the previous tenant's vertical.
    if (this.loadedFor !== signedInTenant) {
      this.inFlight = null;
      this.loadedFor = signedInTenant;
      if (this._tenant()?.id !== signedInTenant) this._tenant.set(null);
    }

    if (this._tenant() && this._tenant()!.id === signedInTenant) {
      return of(this._tenant());
    }
    if (!this.inFlight) {
      this.inFlight = this.api.getCurrent().pipe(
        tap(t => this.accept(t)),
        map(t => t as TenantDto | null),
        catchError(() => of(null)),
        shareReplay({ bufferSize: 1, refCount: false })
      );
    }
    return this.inFlight;
  }

  /** Force a re-read — used after login and after switching support sessions. */
  refresh(): void {
    this.inFlight = null;
    this.loadedFor = null;
    this._tenant.set(null);
    localStorage.removeItem(CACHE_KEY);
    this.ensureLoaded().subscribe();
  }

  can(feature: VerticalFeature): boolean {
    if (!RESTAURANT_ONLY.includes(feature)) return true;
    return this.isRestaurant();
  }

  private accept(t: TenantDto): void {
    this._tenant.set(t);
    localStorage.setItem(CACHE_KEY, JSON.stringify(t));
  }

  private readCache(): TenantDto | null {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const t = JSON.parse(raw) as TenantDto;
      // Belongs to whoever is signed in now, or it tells us nothing.
      const current = JSON.parse(localStorage.getItem('cr.auth') ?? 'null');
      return current && t?.id === current.tenantId ? t : null;
    } catch {
      return null;
    }
  }
}
