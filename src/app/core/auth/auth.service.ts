import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthState, LoginRequest, LoginResponse } from './auth.models';

const STORAGE_KEY = 'cr.auth';
// Where the operator's own session is parked while they're signed in as a location's
// support account, so "Return to platform" doesn't require logging in again.
const ORIGIN_KEY = 'cr.auth.origin';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private readonly _state = signal<AuthState | null>(this.loadFromStorage());
  readonly state = this._state.asReadonly();
  readonly isAuthenticated = computed(() => {
    const s = this._state();
    return !!s && s.expiresAt.getTime() > Date.now();
  });
  readonly user = computed(() => this._state());

  private readonly _impersonating = signal<string | null>(this.loadOriginLabel());
  /** Label of the location being supported, or null when this is the operator's own session. */
  readonly impersonating = this._impersonating.asReadonly();

  login(request: LoginRequest): Observable<LoginResponse> {
    return this.http
      .post<LoginResponse>(`${environment.apiBaseUrl}/auth/login`, request)
      .pipe(tap(res => {
        // Signing in is a new identity, so any parked support session is stale. A session
        // that simply expired never ran logout(), which would otherwise leave the next
        // person wearing the previous operator's "supporting X" banner — and let them
        // restore that operator's parked session.
        this.clearImpersonation();
        this.persist(res);
      }));
  }

  logout(): void {
    localStorage.removeItem(STORAGE_KEY);
    this.clearImpersonation();
    this._state.set(null);
    this.router.navigate(['/login']);
  }

  /** Drop the parked operator session and its banner. */
  private clearImpersonation(): void {
    localStorage.removeItem(ORIGIN_KEY);
    localStorage.removeItem(`${ORIGIN_KEY}.label`);
    this._impersonating.set(null);
  }

  /**
   * Adopt a support session for a location (SuperAdmin quick-login), parking the
   * operator's own session so it can be restored. Parking is skipped when already
   * impersonating, so hopping between locations still returns to the real account.
   */
  beginImpersonation(res: LoginResponse, label: string): void {
    const current = localStorage.getItem(STORAGE_KEY);
    if (current && !localStorage.getItem(ORIGIN_KEY)) {
      localStorage.setItem(ORIGIN_KEY, JSON.stringify({ state: JSON.parse(current) }));
    }
    this.persist(res);
    localStorage.setItem(`${ORIGIN_KEY}.label`, label);
    this._impersonating.set(label);
  }

  /** Restore the operator's own session. No-op when not impersonating. */
  endImpersonation(): void {
    const parked = localStorage.getItem(ORIGIN_KEY);
    localStorage.removeItem(ORIGIN_KEY);
    localStorage.removeItem(`${ORIGIN_KEY}.label`);
    this._impersonating.set(null);

    if (!parked) { this.logout(); return; }
    try {
      const { state } = JSON.parse(parked);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      this._state.set({ ...state, expiresAt: new Date(state.expiresAt) });
      this.router.navigate(['/platform/tenants']);
    } catch {
      this.logout();
    }
  }

  getAccessToken(): string | null {
    return this._state()?.accessToken ?? null;
  }

  hasRole(role: string): boolean {
    return this._state()?.roles.includes(role) ?? false;
  }

  /** True when the user has unrestricted branch access (SuperAdmin / TenantAdmin). */
  canAccessAllBranches(): boolean {
    const roles = this._state()?.roles ?? [];
    return roles.includes('SuperAdmin') || roles.includes('TenantAdmin');
  }

  /** Branches the user is explicitly assigned to. Empty for privileged users. */
  branchIds(): string[] {
    return this._state()?.branchIds ?? [];
  }

  maxDiscountPercent(): number | null {
    return this._state()?.maxDiscountPercent ?? null;
  }

  private persist(res: LoginResponse): void {
    const state: AuthState = {
      accessToken: res.accessToken,
      expiresAt: new Date(res.expiresAt),
      userId: res.userId,
      email: res.email,
      fullName: res.fullName,
      tenantId: res.tenantId,
      roles: res.roles,
      branchIds: res.branchIds ?? [],
      maxDiscountPercent: res.maxDiscountPercent ?? null
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    this._state.set(state);
  }

  private loadOriginLabel(): string | null {
    return localStorage.getItem(ORIGIN_KEY) ? localStorage.getItem(`${ORIGIN_KEY}.label`) : null;
  }

  private loadFromStorage(): AuthState | null {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return { ...parsed, expiresAt: new Date(parsed.expiresAt) };
    } catch {
      return null;
    }
  }
}
