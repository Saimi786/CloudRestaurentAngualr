import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CreatedPlatformBranch, PlatformBranchDto, PlatformTenantsApi } from '../../core/api/platform-tenants.api';
import { applyServerErrors, userMessage } from '../../core/errors/problem-details.helper';
import { BusinessType, PlatformTenantDetails, SubscriptionPlan } from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

/**
 * SuperAdmin → "Manage Business". Two tabs:
 *  - Overview  : business identity + owner snapshot cards.
 *  - Locations : every branch (location) under this tenant, plus an inline
 *                "Add Location" form. Adding a location auto-seeds a default
 *                company server-side when the tenant has none yet.
 */
@Component({
  selector: 'app-manage-business',
  standalone: true,
  imports: [RouterLink, DatePipe, ReactiveFormsModule],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ tenant()?.name ?? 'Business' }}</h1>
        <p>Manage locations and users for this business.</p>
      </div>
      <div class="actions">
        <a class="btn" routerLink="/platform/tenants">← Back to all businesses</a>
      </div>
    </div>

    @if (loading()) {
      <div class="muted" style="padding:1rem;">Loading business…</div>
    } @else if (tenant()) {
      @if (tenant()!; as t) {
      <!-- ===== Tab strip ===== -->
      <div class="tabs">
        <button type="button" class="tab" [class.active]="tab() === 'overview'" (click)="tab.set('overview')">
          Overview
        </button>
        <button type="button" class="tab" [class.active]="tab() === 'locations'" (click)="tab.set('locations')">
          Locations <span class="count">{{ branches().length }}</span>
        </button>
      </div>

      <!-- ===== Overview tab ===== -->
      @if (tab() === 'overview') {
        <div class="header-cards">
          <div class="info-card business">
            <div class="info-card-icon">🏢</div>
            <dl>
              <dt>Business Name</dt><dd>{{ t.name }}</dd>
              <dt>Slug</dt><dd class="mono">{{ t.slug }}</dd>
              <dt>Vertical</dt><dd>{{ businessTypeLabel(t.businessType) }}</dd>
              <dt>Plan</dt><dd>
                <span class="badge" [class]="'plan-' + t.plan">{{ planLabel(t.plan) }}</span>
              </dd>
              <dt>Status</dt><dd>
                @if (t.isActive) {
                  <span class="badge badge-active">Active</span>
                } @else {
                  <span class="badge badge-danger">Deactivated</span>
                }
              </dd>
            </dl>
          </div>

          <div class="info-card owner">
            <div class="info-card-icon">👤</div>
            <dl>
              <dt>Owner / Admin</dt><dd>{{ t.adminEmail ?? 'Not seeded' }}</dd>
              <dt>Companies</dt><dd>{{ t.companyCount }}</dd>
              <dt>Locations</dt><dd>{{ t.branchCount }}</dd>
              <dt>Users</dt><dd>{{ t.userCount }}</dd>
              <dt>Created</dt><dd>{{ t.createdAt | date:'mediumDate' }}</dd>
            </dl>
            <div class="info-card-actions">
              <a class="btn btn-sm" [routerLink]="['/platform/tenants', t.id]">✎ Edit Business</a>
            </div>
          </div>
        </div>
      }

      <!-- ===== Locations tab ===== -->
      @if (tab() === 'locations') {
        <div class="panel locations-panel">
          <div class="panel-head">
            <h2>📍 Locations</h2>
            <div class="panel-head-actions">
              <span class="muted small">{{ branches().length }} location{{ branches().length === 1 ? '' : 's' }}</span>
              @if (!showAddForm()) {
                <button type="button" class="btn btn-primary btn-sm" (click)="openAddForm()">+ Add Location</button>
              }
            </div>
          </div>

          <!-- One-time credentials for a location just created. -->
          @if (newLocationCreds(); as creds) {
            <div class="creds-banner">
              <div>
                <strong>{{ creds.branch.name }} is ready.</strong>
                <div class="small">
                  Store admin <code>{{ creds.locationAdminEmail }}</code> ·
                  support <code>{{ creds.supportEmail }}</code>
                  @if (creds.supportPassword) {
                    with password <code class="secret">{{ creds.supportPassword }}</code>
                  }
                </div>
                <div class="small muted">The support password is shown only here — copy it now.</div>
              </div>
              <button type="button" class="btn btn-sm" (click)="dismissCredentials()">Dismiss</button>
            </div>
          }

          <!-- Inline add-location form -->
          @if (showAddForm()) {
            <form [formGroup]="addForm" (ngSubmit)="submitLocation()" class="add-location">
              <div class="add-location-head">
                <strong>New location</strong>
                <span class="muted small">A default company is created automatically if this business has none.</span>
              </div>
              <div class="form-grid">
                <div class="field" [class.invalid]="invalid('name')">
                  <label>Location name</label>
                  <input formControlName="name" placeholder="Main Branch" />
                  @if (invalid('name')) { <div class="field-error">{{ errorOf('name') }}</div> }
                </div>
                <div class="field" [class.invalid]="invalid('code')">
                  <label>Code</label>
                  <input formControlName="code" placeholder="MAIN" style="text-transform:uppercase;" />
                  @if (invalid('code')) { <div class="field-error">{{ errorOf('code') }}</div> }
                </div>
                <div class="field">
                  <label>Phone</label>
                  <input formControlName="phoneNumber" placeholder="+92 300 1234567" />
                </div>
                <div class="field">
                  <label>City</label>
                  <input formControlName="city" placeholder="Karachi" />
                </div>
                <div class="field">
                  <label>Country</label>
                  <input formControlName="country" placeholder="Pakistan" />
                </div>
                <div class="field">
                  <label>Time zone</label>
                  <input formControlName="timeZone" placeholder="Asia/Karachi" />
                </div>
                <div class="field span-full">
                  <label>Address</label>
                  <input formControlName="addressLine1" placeholder="Street address" />
                </div>
                <div class="field span-full admin-divider">
                  <strong>Location admin</strong>
                  <small>Runs this outlet — BranchManager, scoped to this location. A platform
                    support account is created alongside them automatically.</small>
                </div>
                <div class="field" [class.invalid]="addInvalid('adminFullName')">
                  <label>Admin full name</label>
                  <input formControlName="adminFullName" placeholder="Ayesha Khan" />
                  @if (addInvalid('adminFullName')) { <div class="field-error">Required.</div> }
                </div>
                <div class="field" [class.invalid]="addInvalid('adminEmail')">
                  <label>Admin email</label>
                  <input formControlName="adminEmail" type="email" placeholder="manager@business.com" />
                  @if (addInvalid('adminEmail')) { <div class="field-error">Valid email required.</div> }
                </div>
                <div class="field" [class.invalid]="addInvalid('adminPassword')">
                  <label>Initial password</label>
                  <input formControlName="adminPassword" type="text" placeholder="8+ chars, upper/lower/digit/symbol" />
                  @if (addInvalid('adminPassword')) { <div class="field-error">Need 8+ chars with upper, lower, digit and symbol.</div> }
                </div>
              </div>
              <div class="add-location-actions">
                <button type="button" class="btn" (click)="cancelAddForm()" [disabled]="savingLocation()">Cancel</button>
                <button type="submit" class="btn btn-primary" [disabled]="savingLocation()">
                  {{ savingLocation() ? 'Saving…' : 'Create location' }}
                </button>
              </div>
            </form>
          }

          @if (branches().length === 0) {
            <div class="empty-state">
              <div class="empty-icon">📍</div>
              <p>No locations created for this business yet.</p>
              @if (!showAddForm()) {
                <button type="button" class="btn btn-primary btn-sm" (click)="openAddForm()">+ Add the first location</button>
              }
            </div>
          } @else {
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:50px;">#</th>
                  <th>Name</th>
                  <th>Code</th>
                  <th>Company</th>
                  <th>City</th>
                  <th>Country</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Manage</th>
                </tr>
              </thead>
              <tbody>
                @for (b of branches(); track b.id; let i = $index) {
                  <tr [class.inactive]="!b.isActive">
                    <td class="muted">{{ i + 1 }}</td>
                    <td><strong>{{ b.name }}</strong></td>
                    <td class="mono">{{ b.code }}</td>
                    <td>{{ b.companyName }}</td>
                    <td>{{ b.city || '—' }}</td>
                    <td>{{ b.country || '—' }}</td>
                    <td class="mono small">{{ b.phoneNumber || '—' }}</td>
                    <td>
                      @if (b.isActive) {
                        <span class="badge badge-active">Active</span>
                      } @else {
                        <span class="badge badge-danger">Inactive</span>
                      }
                    </td>
                    <td class="manage-cell">
                      <a class="btn btn-sm" [routerLink]="['/branches', b.id]" title="Edit branch">✎</a>
                      <a class="btn btn-sm btn-accent"
                         [routerLink]="['/platform/tenants', tenantId(), 'branches', b.id]"
                         title="Manage this location">→</a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
      }
      }
    }
  `,
  styles: [`
    .tabs {
      display: flex;
      gap: 0.25rem;
      border-bottom: 1px solid var(--c-border);
      margin-bottom: 1.25rem;
    }
    .tab {
      padding: 0.6rem 1.1rem;
      border: none;
      background: none;
      cursor: pointer;
      font: inherit;
      font-weight: 600;
      font-size: 0.9rem;
      color: var(--c-text-muted);
      border-bottom: 2px solid transparent;
      margin-bottom: -1px;
      transition: color var(--t-fast), border-color var(--t-fast);
      display: flex; align-items: center; gap: 0.45rem;

      &:hover:not(.active) { color: var(--c-text); }
      &.active { color: var(--c-primary); border-bottom-color: var(--c-primary); }

      .count {
        font-size: 0.72rem;
        font-weight: 700;
        padding: 0.05rem 0.45rem;
        border-radius: var(--radius-pill);
        background: var(--c-surface-alt);
        color: var(--c-text-muted);
      }
      &.active .count { background: var(--c-primary-soft); color: var(--c-primary-active); }
    }

    .header-cards {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
      margin-bottom: 1.25rem;

      @media (max-width: 900px) {
        grid-template-columns: 1fr;
      }
    }
    .info-card {
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-lg);
      padding: 1.25rem 1.5rem;
      box-shadow: var(--shadow-xs);
      position: relative;

      .info-card-icon {
        position: absolute;
        top: 1.25rem; right: 1.25rem;
        width: 44px; height: 44px;
        display: grid; place-items: center;
        border-radius: var(--radius-md);
        background: var(--c-primary-soft);
        font-size: 1.4rem;
      }
      &.business .info-card-icon { background: #fee2e2; }
      &.owner    .info-card-icon { background: #fef3c7; }

      dl {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 0.5rem 1rem;
        margin: 0;
        padding-right: 60px;
      }
      dt {
        font-size: 0.72rem;
        font-weight: 600;
        color: var(--c-text-muted);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        align-self: center;
      }
      dd {
        margin: 0;
        color: var(--c-text);
        font-size: 0.88rem;
        align-self: center;
      }
      .mono { font-family: var(--font-mono); font-size: 0.82rem; }
      .info-card-actions {
        margin-top: 1rem;
        padding-top: 0.75rem;
        border-top: 1px dashed var(--c-divider);
      }
    }

    .locations-panel {
      padding: 1rem;
    }
    .panel-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.75rem;
      h2 { margin: 0; font-size: 1.05rem; }
      .panel-head-actions { display: flex; align-items: center; gap: 0.75rem; }
    }
    .manage-cell {
      white-space: nowrap;
      .btn-sm { padding: 0.3rem 0.65rem; }
      .btn-accent { margin-left: 0.3rem; font-weight: 700; }
    }
    .empty-state {
      padding: 2.5rem 1rem;
      text-align: center;
      color: var(--c-text-subtle);
      .empty-icon { font-size: 2.5rem; opacity: 0.55; margin-bottom: 0.4rem; }
      p { margin: 0 0 0.85rem; }
    }

    .add-location {
      border: 1px solid var(--c-border);
      border-radius: var(--radius-lg);
      background: var(--c-surface-alt);
      padding: 1.1rem 1.25rem;
      margin-bottom: 1rem;

      .creds-banner {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 0.9rem;
      padding: 0.75rem 1rem;
      border: 1px solid #86efac;
      background: #f0fdf4;
      border-radius: var(--radius-md, 8px);

      code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .secret { background: #dcfce7; padding: 0.05rem 0.35rem; border-radius: 4px; user-select: all; }
    }
    .admin-divider {
      border-top: 1px solid var(--c-divider);
      padding-top: 0.75rem;
      margin-top: 0.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }
    .add-location-head {
        display: flex; flex-direction: column; gap: 0.15rem;
        margin-bottom: 0.85rem;
        strong { font-size: 0.95rem; }
      }
      .add-location-actions {
        display: flex; justify-content: flex-end; gap: 0.5rem;
        margin-top: 1rem;
      }
    }

    .badge.plan-0 { background: #e0e7ff; color: #3730a3; }
    .badge.plan-1 { background: #dbeafe; color: #1e40af; }
    .badge.plan-2 { background: #fef3c7; color: #92400e; }
    .badge.plan-3 { background: #fce7f3; color: #9d174d; }
  `]
})
export class ManageBusinessComponent {
  private readonly api = inject(PlatformTenantsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(NotificationService);
  private readonly fb = inject(FormBuilder);

  protected readonly tenantId = signal<string>('');
  protected readonly tenant = signal<PlatformTenantDetails | null>(null);
  protected readonly branches = signal<PlatformBranchDto[]>([]);
  protected readonly loading = signal(true);

  protected readonly tab = signal<'overview' | 'locations'>('overview');
  protected readonly showAddForm = signal(false);
  protected readonly savingLocation = signal(false);

  protected readonly addForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    code: ['', [Validators.required, Validators.maxLength(50), Validators.pattern(/^[A-Za-z0-9-]+$/)]],
    phoneNumber: [''],
    city: [''],
    country: ['Pakistan'],
    timeZone: ['Asia/Karachi'],
    addressLine1: [''],
    // Every location opens staffed — the API requires a store admin.
    adminEmail: ['', [Validators.required, Validators.email]],
    adminFullName: ['', [Validators.required, Validators.maxLength(200)]],
    adminPassword: ['', [
      Validators.required, Validators.minLength(8),
      Validators.pattern(/[A-Z]/), Validators.pattern(/[a-z]/),
      Validators.pattern(/[0-9]/), Validators.pattern(/[^A-Za-z0-9]/)
    ]],
  });

  /** One-time support credentials for the location just added; null once dismissed. */
  protected readonly newLocationCreds = signal<CreatedPlatformBranch | null>(null);

  constructor() {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) return;
    this.tenantId.set(id);

    let tenantLoaded = false, branchesLoaded = false;
    const tryFinish = () => { if (tenantLoaded && branchesLoaded) this.loading.set(false); };

    this.api.get(id).subscribe({
      next: t => { this.tenant.set(t); tenantLoaded = true; tryFinish(); },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
    this.api.branches(id).subscribe({
      next: list => { this.branches.set(list); branchesLoaded = true; tryFinish(); },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected addInvalid(name: string): boolean {
    const c = this.addForm.get(name);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  protected dismissCredentials(): void { this.newLocationCreds.set(null); }

  protected openAddForm(): void {
    this.tab.set('locations');
    this.showAddForm.set(true);
  }

  protected cancelAddForm(): void {
    this.showAddForm.set(false);
    this.resetAddForm();
  }

  protected submitLocation(): void {
    if (this.addForm.invalid) { this.addForm.markAllAsTouched(); return; }
    this.savingLocation.set(true);
    const raw = this.addForm.getRawValue();

    this.api.createBranch(this.tenantId(), {
      name: raw.name.trim(),
      code: raw.code.trim().toUpperCase(),
      phoneNumber: raw.phoneNumber?.trim() || null,
      city: raw.city?.trim() || null,
      country: raw.country?.trim() || null,
      addressLine1: raw.addressLine1?.trim() || null,
      timeZone: raw.timeZone?.trim() || 'Asia/Karachi',
      adminEmail: raw.adminEmail.trim(),
      adminFullName: raw.adminFullName.trim(),
      adminPassword: raw.adminPassword,
    }).subscribe({
      next: created => {
        // The support password is readable only here — surface it until dismissed.
        this.newLocationCreds.set(created);
        this.notify.success('Location added.');
        this.savingLocation.set(false);
        this.showAddForm.set(false);
        this.resetAddForm();
        this.reload();
      },
      error: err => {
        this.savingLocation.set(false);
        if (!applyServerErrors(this.addForm, err)) this.notify.error(userMessage(err));
      }
    });
  }

  /** Refresh branches list + tenant counts after a change. */
  private reload(): void {
    const id = this.tenantId();
    if (!id) return;
    this.api.branches(id).subscribe({
      next: list => this.branches.set(list),
      error: err => this.notify.error(userMessage(err))
    });
    this.api.get(id).subscribe({
      next: t => this.tenant.set(t),
      error: () => { /* counts are best-effort */ }
    });
  }

  private resetAddForm(): void {
    this.addForm.reset({
      name: '', code: '', phoneNumber: '', city: '',
      country: 'Pakistan', timeZone: 'Asia/Karachi', addressLine1: '',
      adminEmail: '', adminFullName: '', adminPassword: ''
    });
  }

  protected invalid(name: string): boolean {
    const c = this.addForm.get(name);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  protected errorOf(name: string): string {
    const c = this.addForm.get(name);
    if (!c?.errors) return '';
    if (c.errors['server']) return c.errors['server'];
    if (c.errors['required']) return 'Required.';
    if (c.errors['maxlength']) return 'Too long.';
    if (c.errors['pattern']) return 'Letters, digits, and hyphens only.';
    return 'Invalid.';
  }

  protected businessTypeLabel(t: BusinessType): string {
    return t === BusinessType.Restaurant ? 'Restaurant'
         : t === BusinessType.Retail ? 'Retail'
         : t === BusinessType.Wholesale ? 'Wholesale'
         : 'Unknown';
  }

  protected planLabel(p: SubscriptionPlan): string {
    return p === SubscriptionPlan.Basic ? 'Basic'
         : p === SubscriptionPlan.Standard ? 'Standard'
         : p === SubscriptionPlan.Premium ? 'Premium'
         : p === SubscriptionPlan.Enterprise ? 'Enterprise'
         : 'Unknown';
  }
}
