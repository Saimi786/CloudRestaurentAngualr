import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { CustomersApi } from '../../core/api/customers.api';
import { PaymentsApi } from '../../core/api/payments.api';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import { CustomerBalanceRowDto, CustomerDto } from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';
import { RowMenuComponent } from '../../shared/row-menu/row-menu.component';

/** A customer plus what they currently owe us. */
interface CustomerRow {
  contact: CustomerDto;
  owed: number;
}

@Component({
  selector: 'app-customers-list',
  standalone: true,
  imports: [RouterLink, FormsModule, DecimalPipe, RowMenuComponent],
  template: `
    <div class="page-header">
      <div>
        <h1>Customers</h1>
        <p class="muted">Loyalty members and walk-in regulars. Search by name, phone, or email.</p>
      </div>
      <div class="actions">
        <input class="search" type="search" placeholder="Search…"
               [(ngModel)]="search" (ngModelChange)="onSearchChange()" />
        <label class="muted" style="display:flex;align-items:center;gap:0.4rem;">
          <input type="checkbox" [(ngModel)]="includeInactive" (ngModelChange)="reload()" />
          Show inactive
        </label>
        @if (auth.hasRole('TenantAdmin')) {
          <a class="btn" routerLink="/imports" [queryParams]="{ type: 'customers' }">⬆ Import</a>
        }
        @if (auth.hasRole('TenantAdmin') || auth.hasRole('BranchManager') || auth.hasRole('Cashier')) {
          <a class="btn btn-primary" routerLink="/customers/new">+ New Customer</a>
        }
      </div>
    </div>

    <div class="toolbar">
      <span class="toolbar-count">
        {{ rows().length }} customer{{ rows().length === 1 ? '' : 's' }}
      </span>
      <span class="toolbar-spacer"></span>
      @if (totalOwed() > 0) {
        <span class="owed-chip">Owed to us <strong>{{ totalOwed() | number:'1.2-2' }}</strong></span>
      }
    </div>

    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Phone</th>
            <th>Email</th>
            <th class="num" style="text-align:right;">Owes</th>
            <th class="num" style="text-align:right;">Loyalty</th>
            <th>Status</th>
            <th style="width:1%;">Action</th>
          </tr>
        </thead>
        <tbody>
          @if (loading()) {
            <tr><td colspan="7" class="empty">Loading…</td></tr>
          } @else if (rows().length === 0) {
            <tr><td colspan="7" class="empty">No customers found.</td></tr>
          } @else {
            @for (r of rows(); track r.contact.id) {
              <tr [class.inactive]="!r.contact.isActive">
                <td>{{ r.contact.fullName }}</td>
                <td class="mono">{{ r.contact.phone || '—' }}</td>
                <td class="mono">{{ r.contact.email || '—' }}</td>
                <td class="num" style="text-align:right;">
                  @if (r.owed > 0) {
                    <strong>{{ r.owed | number:'1.2-2' }}</strong>
                  } @else {
                    <span class="muted">—</span>
                  }
                </td>
                <td class="num" style="text-align:right;">{{ r.contact.totalRewardPoints }}</td>
                <td>
                  <span class="badge" [class.badge-active]="r.contact.isActive"
                        [class.badge-inactive]="!r.contact.isActive">
                    {{ r.contact.isActive ? 'Active' : 'Inactive' }}
                  </span>
                </td>
                <td class="actions">
                  <app-row-menu>
                    <a class="menu-item strong" routerLink="/payments/customers"
                       [queryParams]="{ customerId: r.contact.id }">
                      <span>💰</span> Receive payment
                    </a>
                    <a class="menu-item" [routerLink]="['/customers', r.contact.id, 'statement']">
                      <span>👁️</span> View
                    </a>
                    <a class="menu-item" [routerLink]="['/customers', r.contact.id, 'statement']"
                       fragment="ledger">
                      <span>📒</span> Ledger
                    </a>
                    <a class="menu-item" [routerLink]="['/customers', r.contact.id, 'statement']"
                       fragment="sales">
                      <span>🛒</span> Sales
                    </a>
                    <div class="menu-sep"></div>
                    <a class="menu-item" [routerLink]="['/customers', r.contact.id]">
                      <span>✏️</span> Edit
                    </a>
                    @if ((auth.hasRole('TenantAdmin') || auth.hasRole('BranchManager')) && r.contact.isActive) {
                      <button type="button" class="menu-item danger" (click)="deactivate(r.contact)">
                        <span>🚫</span> Deactivate
                      </button>
                    }
                  </app-row-menu>
                </td>
              </tr>
            }
          }
        </tbody>
      </table>
    </div>
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .owed-chip {
      font-size: 0.8rem; color: var(--c-text-muted);
      padding: 0.25rem 0.6rem;
      border: 1px solid var(--c-border); border-radius: var(--radius-pill);
      background: var(--c-surface);
      strong { color: var(--c-text-strong); font-variant-numeric: tabular-nums; }
    }
    .search {
      padding: 0.4rem 0.6rem;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      font-size: 0.875rem;
      min-width: 240px;
    }
  `]
})
export class CustomersListComponent {
  private readonly api = inject(CustomersApi);
  private readonly notify = inject(NotificationService);
  protected readonly auth = inject(AuthService);

  private readonly paymentsApi = inject(PaymentsApi);
  protected readonly rows = signal<CustomerRow[]>([]);
  protected readonly totalOwed = computed(() =>
    this.rows().reduce((sum, r) => sum + r.owed, 0));
  protected readonly loading = signal(true);
  protected search = '';
  protected includeInactive = false;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() { this.reload(); }

  onSearchChange(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.reload(), 300);
  }

  reload(): void {
    this.loading.set(true);
    forkJoin({
      customers: this.api.list({ search: this.search, includeInactive: this.includeInactive }),
      // What a customer owes is derived from their opening balance less receipts, so it
      // can't be read off the contact row itself.
      balances: this.paymentsApi.customerBalances(false)
    }).subscribe({
      next: r => {
        const owedById = new Map<string, CustomerBalanceRowDto>();
        for (const b of r.balances) owedById.set(b.customerId, b);
        this.rows.set(r.customers.map(c => ({
          contact: c,
          owed: owedById.get(c.id)?.totalReceivable ?? 0
        })));
        this.loading.set(false);
      },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  deactivate(c: CustomerDto): void {
    if (!confirm(`Deactivate customer "${c.fullName}"?`)) return;
    this.api.deactivate(c.id).subscribe({
      next: () => { this.notify.success(`${c.fullName} deactivated.`); this.reload(); },
      error: err => this.notify.error(userMessage(err))
    });
  }
}
