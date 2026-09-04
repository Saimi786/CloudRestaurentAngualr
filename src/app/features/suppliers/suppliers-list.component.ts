import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { CustomersApi } from '../../core/api/customers.api';
import { PaymentsApi } from '../../core/api/payments.api';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import { ContactType, CustomerDto, SupplierBalanceRowDto } from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';
import { RowMenuComponent } from '../../shared/row-menu/row-menu.component';

/** A supplier plus what we currently owe them. */
interface SupplierRow {
  contact: CustomerDto;
  owed: number;
  openBills: number;
  overdue: number;
  currency: string;
}

@Component({
  selector: 'app-suppliers-list',
  standalone: true,
  imports: [RouterLink, FormsModule, DecimalPipe, RowMenuComponent],
  template: `
    <div class="page-header">
      <div>
        <h1>Suppliers</h1>
        <p class="muted">Vendors you buy from, and what you owe each of them.</p>
      </div>
      <div class="actions">
        <input class="search" type="search" placeholder="Search name, phone or email…"
               [(ngModel)]="search" (ngModelChange)="onSearchChange()" />
        <label>
          <input type="checkbox" [(ngModel)]="onlyOwing" (ngModelChange)="applyFilter()" />
          Only with a balance
        </label>
        @if (auth.hasRole('TenantAdmin')) {
          <a class="btn btn-primary" routerLink="/suppliers/new">+ New Supplier</a>
        }
      </div>
    </div>

    <div class="toolbar">
      <span class="toolbar-count">
        {{ visible().length }} supplier{{ visible().length === 1 ? '' : 's' }}
      </span>
      <span class="toolbar-spacer"></span>
      @if (totalOwed() > 0) {
        <span class="owed-chip">Total payable <strong>{{ totalOwed() | number:'1.2-2' }}</strong></span>
      }
    </div>

    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Business</th>
            <th>Contact</th>
            <th>Phone</th>
            <th>Email</th>
            <th>Tax #</th>
            <th class="num" style="text-align:right;">Owed</th>
            <th>Status</th>
            <th style="width:1%;">Action</th>
          </tr>
        </thead>
        <tbody>
          @if (loading()) {
            <tr><td colspan="8" class="empty">Loading…</td></tr>
          } @else if (visible().length === 0) {
            <tr><td colspan="8" class="empty">
              @if (search() || onlyOwing) { No supplier matches this filter. }
              @else { No suppliers yet. Add the vendors you buy from. }
            </td></tr>
          } @else {
            @for (r of visible(); track r.contact.id) {
              <tr [class.inactive]="!r.contact.isActive">
                <td>{{ r.contact.supplierBusinessName || r.contact.fullName }}</td>
                <td>{{ r.contact.fullName }}</td>
                <td>{{ r.contact.phone || '—' }}</td>
                <td>{{ r.contact.email || '—' }}</td>
                <td class="mono">{{ r.contact.taxNumber || '—' }}</td>
                <td class="num" style="text-align:right;">
                  @if (r.owed > 0) {
                    <strong>{{ r.owed | number:'1.2-2' }}</strong>
                    @if (r.overdue > 0) {
                      <span class="pill pill-danger">{{ r.overdue }} overdue</span>
                    } @else if (r.openBills > 0) {
                      <span class="bill-count">{{ r.openBills }} bill{{ r.openBills === 1 ? '' : 's' }}</span>
                    }
                  } @else {
                    <span class="muted">settled</span>
                  }
                </td>
                <td>
                  <span class="badge" [class.badge-active]="r.contact.isActive"
                        [class.badge-inactive]="!r.contact.isActive">
                    {{ r.contact.isActive ? 'Active' : 'Inactive' }}
                  </span>
                </td>

                <!-- One menu rather than a row of competing buttons. -->
                <td class="actions">
                  <app-row-menu>
                    <a class="menu-item strong" routerLink="/payments/suppliers"
                       [queryParams]="{ supplierId: r.contact.id }">
                      <span>💸</span> Pay
                    </a>
                    <a class="menu-item" [routerLink]="['/suppliers', r.contact.id, 'statement']">
                      <span>👁️</span> View
                    </a>
                    <a class="menu-item" [routerLink]="['/suppliers', r.contact.id, 'statement']"
                       fragment="ledger">
                      <span>📒</span> Ledger
                    </a>
                    <a class="menu-item" routerLink="/purchase-orders"
                       [queryParams]="{ supplierId: r.contact.id }">
                      <span>📥</span> Purchases
                    </a>
                    <a class="menu-item" routerLink="/supplier-bills"
                       [queryParams]="{ supplierId: r.contact.id }">
                      <span>🧾</span> Bills
                    </a>
                    <div class="menu-sep"></div>
                    <a class="menu-item" [routerLink]="['/suppliers', r.contact.id]">
                      <span>✏️</span> Edit
                    </a>
                    @if (r.contact.isActive) {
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

    <p class="muted small" style="margin-top:1rem;">
      Suppliers and customers share one Contacts table, so a vendor you also sell to can be
      typed as <strong>Both</strong> and will appear in each list.
    </p>
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .small { font-size: 0.78rem; }

    .owed-chip {
      font-size: 0.8rem; color: var(--c-text-muted);
      padding: 0.25rem 0.6rem;
      border: 1px solid var(--c-border); border-radius: var(--radius-pill);
      background: var(--c-surface);
      strong { color: var(--c-text-strong); font-variant-numeric: tabular-nums; }
    }

    .pill {
      display: inline-block; margin-left: 0.35rem;
      font-size: 0.64rem; font-weight: 700;
      padding: 0.05rem 0.4rem;
      border-radius: var(--radius-pill);
      border: 1px solid currentColor;
    }
    .pill-danger { color: var(--c-danger); }
    /* Needs its own left margin — it butts straight against the amount otherwise. */
    .bill-count { margin-left: 0.4rem; font-size: 0.72rem; color: var(--c-text-muted); }

    /* Menu chrome lives in <app-row-menu>. */
  `]
})
export class SuppliersListComponent {
  private readonly api = inject(CustomersApi);
  private readonly paymentsApi = inject(PaymentsApi);
  private readonly notify = inject(NotificationService);
  protected readonly auth = inject(AuthService);

  protected readonly rows = signal<SupplierRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly search = signal('');
  protected onlyOwing = false;
  private readonly filterTick = signal(0);

  protected readonly visible = computed(() => {
    this.filterTick();
    const list = this.rows();
    return this.onlyOwing ? list.filter(r => r.owed > 0.001) : list;
  });

  protected readonly totalOwed = computed(() =>
    this.rows().reduce((s, r) => s + r.owed, 0));

  private timer: any;

  constructor() { this.reload(); }

  protected onSearchChange(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.reload(), 250);
  }

  protected applyFilter(): void { this.filterTick.update(v => v + 1); }

  protected deactivate(c: CustomerDto): void {
    const name = c.supplierBusinessName || c.fullName;
    // Contacts are never hard-deleted: bills, payments and purchase history point at
    // them, and removing the row would leave that history orphaned.
    if (!confirm(`Deactivate ${name}? They stay on past purchases and bills, but can't be picked for new ones.`)) return;
    this.api.deactivate(c.id).subscribe({
      next: () => { this.notify.success(`${name} deactivated.`); this.reload(); },
      error: err => this.notify.error(userMessage(err))
    });
  }

  reload(): void {
    this.loading.set(true);
    const search = this.search();

    forkJoin({
      suppliers: this.api.list({ search, type: ContactType.Supplier }),
      both: this.api.list({ search, type: ContactType.Both }),
      // Balances are derived from open bills, so they can't be read off the contact row.
      balances: this.paymentsApi.supplierBalances(false)
    }).subscribe({
      next: r => {
        const byId = new Map<string, CustomerDto>();
        for (const c of r.suppliers) byId.set(c.id, c);
        for (const c of r.both) byId.set(c.id, c);

        const balanceById = new Map<string, SupplierBalanceRowDto>();
        for (const b of r.balances) balanceById.set(b.supplierId, b);

        const rows: SupplierRow[] = [...byId.values()].map(c => {
          const b = balanceById.get(c.id);
          return {
            contact: c,
            owed: b?.totalPayable ?? 0,
            openBills: b?.openBillCount ?? 0,
            overdue: b?.overdueBillCount ?? 0,
            currency: b?.currency ?? c.openingBalanceCurrency
          };
        });

        // Whoever we owe the most comes first — that's the list a buyer scans.
        rows.sort((a, b) =>
          b.owed - a.owed ||
          (a.contact.supplierBusinessName ?? a.contact.fullName)
            .localeCompare(b.contact.supplierBusinessName ?? b.contact.fullName));

        this.rows.set(rows);
        this.loading.set(false);
      },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }
}
