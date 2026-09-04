import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { PlatformTenantsApi } from '../../core/api/platform-tenants.api';
import { applyServerErrors, userMessage } from '../../core/errors/problem-details.helper';
import { BusinessType, PlatformTenantCreated, PlatformTenantDetails, SubscriptionPlan } from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

interface PlanOption {
  value: SubscriptionPlan;
  name: string;
  tagline: string;
  features: string[];
  highlight?: boolean;
}

@Component({
  selector: 'app-platform-tenant-edit',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ isEdit() ? 'Edit Tenant' : 'New Tenant' }}</h1>
        <p>{{ isEdit() ? 'Update name and subscription plan.' : 'Spin up a new business on the platform, with an initial admin account.' }}</p>
      </div>
      <a class="btn" routerLink="/platform/tenants">← Back to list</a>
    </div>

    @if (loading()) {
      <div class="muted" style="padding:1rem;">Loading tenant…</div>
    } @else if (created()) {
      <!-- One-time hand-off screen. The support password exists nowhere else. -->
      @if (created(); as c) {
      <section class="form-card created-card">
        <div class="card-head">
          <h2>✅ {{ c.tenant.name }} is live</h2>
          <span class="card-sub">
            Created with location <strong>{{ c.branchName }}</strong> and three accounts.
            Copy the support password now — it can't be shown again (reset it from
            Manage Location if it's lost).
          </span>
        </div>
        <div class="card-body">
          <dl class="cred-list">
            <div>
              <dt>Business owner</dt>
              <dd>{{ c.tenant.adminEmail }} <span class="role-tag">TenantAdmin</span></dd>
            </div>
            <div>
              <dt>Location admin</dt>
              <dd>{{ c.locationAdminEmail }} <span class="role-tag">BranchManager</span></dd>
            </div>
            <div>
              <dt>Platform support</dt>
              <dd>{{ c.supportEmail }} <span class="role-tag">TenantAdmin</span></dd>
            </div>
            @if (c.supportPassword) {
              <div>
                <dt>Support password</dt>
                <dd><code class="secret">{{ c.supportPassword }}</code></dd>
              </div>
            }
          </dl>
          <div class="sticky-actions">
            <a class="btn" routerLink="/platform/tenants">Back to businesses</a>
            <a class="btn btn-primary"
               [routerLink]="['/platform/tenants', c.tenant.id, 'branches', c.branchId]">
              Open location
            </a>
          </div>
        </div>
      </section>
      }
    } @else {
      <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack tenant-form">
        <!-- ============ Tenant info ============ -->
        <section class="form-card">
          <div class="card-head">
            <h2><span class="step-num">1</span> Business details</h2>
            <span class="card-sub">Name on receipts and dashboards. Slug is the URL-safe identifier.</span>
          </div>
          <div class="card-body">
            <div class="form-grid">
              <div class="field" [class.invalid]="invalid('name')">
                <label>Business name</label>
                <input formControlName="name" placeholder="Acme Burgers" />
                @if (invalid('name')) { <div class="field-error">{{ errorOf('name') }}</div> }
              </div>
              <div class="field" [class.invalid]="invalid('slug')">
                <label>Slug</label>
                <input formControlName="slug" placeholder="acme-burgers" style="text-transform:lowercase;" [readonly]="isEdit()" />
                <small>Lowercase letters, digits, hyphens. Fixed after creation.</small>
                @if (invalid('slug')) { <div class="field-error">{{ errorOf('slug') }}</div> }
              </div>
              @if (!isEdit()) {
                <div class="field">
                  <label>Vertical (business type)</label>
                  <select formControlName="businessType">
                    <option [ngValue]="0">Restaurant</option>
                    <option [ngValue]="1">Retail</option>
                    <option [ngValue]="2">Wholesale</option>
                  </select>
                  <small>Locked after creation — different verticals share no data.</small>
                </div>
              }
            </div>
          </div>
        </section>

        <!-- ============ Plan picker ============ -->
        <section class="form-card">
          <div class="card-head">
            <h2><span class="step-num">2</span> Subscription plan</h2>
            <span class="card-sub">Choose the tier. You can change it any time — no proration today.</span>
          </div>
          <div class="card-body">
            <div class="plan-grid">
              @for (p of plans; track p.value) {
                <label class="plan-card" [class.selected]="selectedPlan() === p.value" [class.highlight]="p.highlight">
                  <input type="radio" formControlName="plan" [value]="p.value" />
                  <div class="plan-head">
                    <strong>{{ p.name }}</strong>
                    @if (p.highlight) { <span class="badge badge-primary">Most popular</span> }
                  </div>
                  <p class="plan-tagline">{{ p.tagline }}</p>
                  <ul class="plan-features">
                    @for (f of p.features; track f) {
                      <li>{{ f }}</li>
                    }
                  </ul>
                </label>
              }
            </div>
          </div>
        </section>

        <!-- ============ Initial admin (create only) ============ -->
        @if (!isEdit()) {
          <section class="form-card">
            <div class="card-head">
              <h2><span class="step-num">3</span> Initial administrator</h2>
              <span class="card-sub">Seeds one user with the TenantAdmin role. They'll sign in with this email and password.</span>
            </div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field" [class.invalid]="invalid('adminEmail')">
                  <label>Admin email</label>
                  <input type="email" formControlName="adminEmail" placeholder="owner@acme.com" />
                  @if (invalid('adminEmail')) { <div class="field-error">{{ errorOf('adminEmail') }}</div> }
                </div>
                <div class="field" [class.invalid]="invalid('adminFullName')">
                  <label>Admin full name</label>
                  <input formControlName="adminFullName" placeholder="Jane Owner" />
                  @if (invalid('adminFullName')) { <div class="field-error">{{ errorOf('adminFullName') }}</div> }
                </div>
                <div class="field span-full" [class.invalid]="invalid('adminPassword')">
                  <label>Initial password</label>
                  <input type="password" formControlName="adminPassword" autocomplete="new-password" />
                  <small>8+ chars with upper, lower, digit, and a symbol.</small>
                  @if (invalid('adminPassword')) { <div class="field-error">{{ errorOf('adminPassword') }}</div> }
                </div>
              </div>
            </div>
          </section>
        } @else {
          @if (details(); as d) {
            <section class="form-card">
              <div class="card-head">
                <h2><span class="step-num">3</span> Workspace snapshot</h2>
                <span class="card-sub">Live counts for this tenant.</span>
              </div>
              <div class="card-body">
                <div class="stat-row">
                  <div><span class="muted">Initial admin</span><div><strong class="mono">{{ d.adminEmail ?? 'none' }}</strong></div></div>
                  <div><span class="muted">Companies</span><div><strong>{{ d.companyCount }}</strong></div></div>
                  <div><span class="muted">Branches</span><div><strong>{{ d.branchCount }}</strong></div></div>
                  <div><span class="muted">Users</span><div><strong>{{ d.userCount }}</strong></div></div>
                </div>
              </div>
            </section>
          }
        }

        @if (!isEdit()) {
          <section class="form-card">
            <div class="card-head">
              <h2><span class="step-num">4</span> First location</h2>
              <span class="card-sub">Every business opens with at least one outlet — a default company is created to own it. You can add more later from Manage Business → Locations.</span>
            </div>
            <div class="card-body">
              <div class="form-grid">
                  <div class="field" [class.invalid]="invalid('locName')">
                    <label>Location name</label>
                    <input formControlName="locName" placeholder="Main Branch" />
                    @if (invalid('locName')) { <div class="field-error">{{ errorOf('locName') }}</div> }
                  </div>
                  <div class="field" [class.invalid]="invalid('locCode')">
                    <label>Code</label>
                    <input formControlName="locCode" placeholder="MAIN" style="text-transform:uppercase;" />
                    <small>Letters, digits, hyphens. Unique within the business.</small>
                    @if (invalid('locCode')) { <div class="field-error">{{ errorOf('locCode') }}</div> }
                  </div>
                  <div class="field">
                    <label>Phone</label>
                    <input formControlName="locPhone" placeholder="+92 300 1234567" />
                  </div>
                  <div class="field">
                    <label>City</label>
                    <input formControlName="locCity" placeholder="Karachi" />
                  </div>
                  <div class="field">
                    <label>Country</label>
                    <input formControlName="locCountry" placeholder="Pakistan" />
                  </div>
                  <div class="field">
                    <label>Time zone</label>
                    <input formControlName="locTimeZone" placeholder="Asia/Karachi" />
                  </div>
                  <div class="field span-full">
                    <label>Address</label>
                    <input formControlName="locAddress" placeholder="Street address" />
                  </div>
              </div>
            </div>
          </section>

          <section class="form-card">
            <div class="card-head">
              <h2><span class="step-num">5</span> Location admin</h2>
              <span class="card-sub">
                The person who runs this outlet. They get the BranchManager role, scoped to
                this location only. A platform support account is created alongside them
                automatically — its credentials are shown once, after the business is created.
              </span>
            </div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field" [class.invalid]="invalid('locAdminFullName')">
                  <label>Full name</label>
                  <input formControlName="locAdminFullName" placeholder="Ayesha Khan" />
                  @if (invalid('locAdminFullName')) { <div class="field-error">{{ errorOf('locAdminFullName') }}</div> }
                </div>
                <div class="field" [class.invalid]="invalid('locAdminEmail')">
                  <label>Email</label>
                  <input formControlName="locAdminEmail" type="email" placeholder="manager@business.com" />
                  <small>Must differ from the owner's email above.</small>
                  @if (invalid('locAdminEmail')) { <div class="field-error">{{ errorOf('locAdminEmail') }}</div> }
                </div>
                <div class="field" [class.invalid]="invalid('locAdminPassword')">
                  <label>Initial password</label>
                  <input formControlName="locAdminPassword" type="text" placeholder="8+ chars, upper/lower/digit/symbol" />
                  @if (invalid('locAdminPassword')) { <div class="field-error">{{ errorOf('locAdminPassword') }}</div> }
                </div>
              </div>
            </div>
          </section>
        }

        <div class="sticky-actions">
          <a class="btn" routerLink="/platform/tenants">Cancel</a>
          <button type="submit" class="btn btn-primary btn-lg" [disabled]="saving()">
            {{ saving() ? 'Saving…' : (isEdit() ? 'Save changes' : 'Create tenant') }}
          </button>
        </div>
      </form>
    }
  `,
  styles: [`
    .tenant-form { max-width: 1080px; }

    .created-card { max-width: 720px; }
    .cred-list {
      margin: 0 0 1rem;
      display: grid;
      gap: 0.6rem;

      > div {
        display: grid;
        grid-template-columns: 170px 1fr;
        gap: 0.75rem;
        align-items: baseline;
      }
      dt { color: var(--c-text-subtle); font-size: 0.8rem; }
      dd { margin: 0; font-weight: 600; word-break: break-all; }
    }
    .role-tag {
      font-size: 0.65rem;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--c-text-subtle);
      background: var(--c-surface-alt);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-pill);
      padding: 0.05rem 0.45rem;
      margin-left: 0.35rem;
    }
    .secret {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      background: var(--c-surface-alt);
      border: 1px dashed var(--c-border);
      border-radius: 6px;
      padding: 0.15rem 0.5rem;
      user-select: all;
    }

    .opt-tag {
      font-size: 0.62rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--c-text-subtle);
      background: var(--c-surface-alt);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-pill);
      padding: 0.1rem 0.5rem;
    }

    /* Numbered step badge in each card header. */
    .step-num {
      display: inline-grid; place-items: center;
      width: 22px; height: 22px;
      border-radius: 50%;
      background: var(--c-primary-soft);
      color: var(--c-primary-active);
      font-size: 0.75rem;
      font-weight: 700;
      flex-shrink: 0;
    }

    .plan-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 0.85rem;
    }
    .plan-card {
      position: relative;
      padding: 1rem 1rem 0.85rem;
      border: 2px solid var(--c-border);
      border-radius: var(--radius-lg);
      cursor: pointer;
      transition: all var(--t-fast);
      background: var(--c-surface);
      display: block;
      input { position: absolute; opacity: 0; pointer-events: none; }
      &:hover { border-color: var(--c-border-strong); }
      &.highlight {
        border-color: var(--c-primary-soft-strong);
        background: linear-gradient(180deg, var(--c-primary-soft) 0%, var(--c-surface) 100%);
      }
      &.selected {
        border-color: var(--c-primary);
        box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.12);
      }
    }
    .plan-head {
      display: flex; align-items: center; justify-content: space-between;
      margin-bottom: 0.25rem;
      strong { font-size: 1rem; }
    }
    .plan-tagline {
      margin: 0 0 0.65rem;
      color: var(--c-text-muted);
      font-size: 0.82rem;
    }
    .plan-features {
      list-style: none; padding: 0; margin: 0;
      display: flex; flex-direction: column; gap: 0.3rem;
      font-size: 0.82rem;
      color: var(--c-text);
      li::before { content: '✓ '; color: var(--c-success); font-weight: 700; }
    }

    .stat-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 1rem;
      padding-top: 0.5rem;
      .muted { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; }
      strong { font-size: 1.05rem; }
      .mono { font-family: var(--font-mono); font-size: 0.85rem; font-weight: 500; }
    }
  `]
})
export class PlatformTenantEditComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(PlatformTenantsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);

  protected readonly id = signal<string | null>(null);
  protected readonly isEdit = computed(() => this.id() !== null);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly details = signal<PlatformTenantDetails | null>(null);

  protected readonly plans: PlanOption[] = [
    { value: SubscriptionPlan.Basic, name: 'Basic', tagline: 'Single outlet, the essentials.',
      features: ['1 branch', '5 users', 'POS + Kitchen', 'Email support'] },
    { value: SubscriptionPlan.Standard, name: 'Standard', tagline: 'Small chain, full inventory.', highlight: true,
      features: ['3 branches', '15 users', 'Inventory + Recipes', 'Reports + Tax'] },
    { value: SubscriptionPlan.Premium, name: 'Premium', tagline: 'Growing brand with analytics.',
      features: ['10 branches', '50 users', 'Loyalty + CRM', 'Priority support'] },
    { value: SubscriptionPlan.Enterprise, name: 'Enterprise', tagline: 'White-glove, custom SLA.',
      features: ['Unlimited branches', 'Unlimited users', 'Dedicated DB option', 'Phone + SLA'] },
  ];

  protected readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    slug: ['', [Validators.required, Validators.maxLength(60), Validators.pattern(/^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/)]],
    businessType: [BusinessType.Restaurant as BusinessType],
    plan: [SubscriptionPlan.Standard as SubscriptionPlan],
    adminEmail: ['', [Validators.required, Validators.email]],
    adminFullName: ['', [Validators.required, Validators.maxLength(200)]],
    adminPassword: ['', [
      Validators.required, Validators.minLength(8),
      Validators.pattern(/[A-Z]/), Validators.pattern(/[a-z]/),
      Validators.pattern(/[0-9]/), Validators.pattern(/[^A-Za-z0-9]/)
    ]],
    // First location (create only) — required; validators are cleared in edit mode.
    locName: ['', [Validators.required, Validators.maxLength(200)]],
    locCode: ['', [Validators.required, Validators.maxLength(50), Validators.pattern(/^[A-Za-z0-9-]+$/)]],
    locPhone: [''],
    locCity: [''],
    locCountry: ['Pakistan'],
    locTimeZone: ['Asia/Karachi'],
    locAddress: [''],
    // The location's store admin — a real person at the customer.
    locAdminEmail: ['', [Validators.required, Validators.email]],
    locAdminFullName: ['', [Validators.required, Validators.maxLength(200)]],
    locAdminPassword: ['', [
      Validators.required, Validators.minLength(8),
      Validators.pattern(/[A-Z]/), Validators.pattern(/[a-z]/),
      Validators.pattern(/[0-9]/), Validators.pattern(/[^A-Za-z0-9]/)
    ]],
  });

  /** Created-business summary: shown once, because the support password is not retrievable. */
  protected readonly created = signal<PlatformTenantCreated | null>(null);

  /** Mirrors the selected plan so the picker highlight reacts to clicks. */
  protected readonly selectedPlan = signal<SubscriptionPlan>(SubscriptionPlan.Standard);

  constructor() {
    // Keep the plan-picker highlight in sync with the form value (clicks + patches).
    this.form.controls.plan.valueChanges.subscribe(p => this.selectedPlan.set(p));

    const routeId = this.route.snapshot.paramMap.get('id');
    if (routeId && routeId !== 'new') {
      this.id.set(routeId);
      this.loading.set(true);
      // Edit mode — the owner, location and location-admin blocks aren't rendered, so
      // their validators would otherwise keep the form permanently invalid.
      for (const name of [
        'adminEmail', 'adminFullName', 'adminPassword',
        'locName', 'locCode', 'locAdminEmail', 'locAdminFullName', 'locAdminPassword'
      ]) {
        const c = this.form.get(name)!;
        c.clearValidators();
        c.updateValueAndValidity();
      }

      this.api.get(routeId).subscribe({
        next: t => { this.patchFromDto(t); this.details.set(t); this.loading.set(false); },
        error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
      });
    } else {
      // Auto-generate the slug from the name as the user types.
      this.form.controls.name.valueChanges.subscribe(name => {
        if (this.form.controls.slug.dirty) return;
        this.form.controls.slug.setValue(this.slugify(name ?? ''), { emitEvent: false });
      });
    }
  }

  invalid(name: string): boolean {
    const c = this.form.get(name);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  errorOf(name: string): string {
    const c = this.form.get(name);
    if (!c?.errors) return '';
    if (c.errors['server']) return c.errors['server'];
    if (c.errors['required']) return 'Required.';
    if (c.errors['email']) return 'Invalid email.';
    if (c.errors['minlength']) return `Minimum ${c.errors['minlength'].requiredLength} characters.`;
    if (c.errors['pattern']) {
      if (name === 'slug') return 'Lowercase letters/digits/hyphens only, no leading/trailing hyphen.';
      if (name === 'adminPassword') return 'Need upper, lower, digit, and symbol.';
      if (name === 'locCode') return 'Letters, digits, and hyphens only.';
      return 'Invalid format.';
    }
    if (c.errors['maxlength']) return 'Too long.';
    return 'Invalid.';
  }

  submit(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.saving.set(true);
    const raw = this.form.getRawValue();

    // Update and create return different shapes; widen so one subscribe handles both.
    const obs: Observable<PlatformTenantDetails | PlatformTenantCreated> = this.isEdit()
      ? this.api.update(this.id()!, {
          name: raw.name.trim(),
          plan: raw.plan
        })
      : this.api.create({
          name: raw.name.trim(),
          slug: raw.slug.trim().toLowerCase(),
          businessType: raw.businessType,
          plan: raw.plan,
          adminEmail: raw.adminEmail.trim(),
          adminFullName: raw.adminFullName.trim(),
          adminPassword: raw.adminPassword,
          location: {
            name: raw.locName.trim(),
            code: raw.locCode.trim().toUpperCase(),
            phoneNumber: raw.locPhone?.trim() || null,
            addressLine1: raw.locAddress?.trim() || null,
            city: raw.locCity?.trim() || null,
            country: raw.locCountry?.trim() || null,
            timeZone: raw.locTimeZone?.trim() || 'Asia/Karachi',
            adminEmail: raw.locAdminEmail.trim(),
            adminFullName: raw.locAdminFullName.trim(),
            adminPassword: raw.locAdminPassword
          }
        });

    obs.subscribe({
      next: result => {
        if (this.isEdit()) {
          this.notify.success('Tenant updated.');
          this.router.navigate(['/platform/tenants']);
          return;
        }
        // Hold the page: the support password is shown here and nowhere else.
        this.saving.set(false);
        this.created.set(result as PlatformTenantCreated);
        this.notify.success('Business created.');
      },
      error: err => {
        this.saving.set(false);
        if (!applyServerErrors(this.form, err)) this.notify.error(userMessage(err));
      }
    });
  }

  private slugify(s: string): string {
    return s.toLowerCase().trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  private patchFromDto(t: PlatformTenantDetails): void {
    this.form.patchValue({
      name: t.name,
      slug: t.slug,
      businessType: t.businessType,
      plan: t.plan
    });
  }
}
