import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BranchesApi } from '../../core/api/branches.api';
import { StockApi } from '../../core/api/stock.api';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import { BranchDto, StockBalanceDto } from '../../core/models';
import { ActiveLocationService } from '../../core/active-location/active-location.service';
import { NotificationService } from '../../core/notifications/notification.service';

@Component({
  selector: 'app-stock-balances',
  standalone: true,
  imports: [RouterLink, FormsModule, DecimalPipe, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>Stock Balances</h1>
        <p class="muted">Current quantity of stock-tracked products at each branch, in the product's primary unit.</p>
      </div>
      <div class="actions">
        <input class="search" type="search" placeholder="Search SKU or name…"
               [(ngModel)]="search" (ngModelChange)="onSearchChange()" />
        <select [(ngModel)]="branchFilter" (ngModelChange)="reload()">
          <option value="">All branches</option>
          @for (b of branches(); track b.id) {
            <option [value]="b.id">{{ b.name }}</option>
          }
        </select>
        @if (auth.hasRole('TenantAdmin') || auth.hasRole('BranchManager') || auth.hasRole('InventoryManager')) {
          <a class="btn btn-primary" routerLink="/inventory/movements/new">+ Record Movement</a>
        }
      </div>
    </div>

    @if (productName(); as name) {
      <div class="filter-chip">
        Showing <strong>{{ name }}</strong> only
        <a [routerLink]="[]" [queryParams]="{}">clear</a>
      </div>
    }

    <table class="data-table">
      <thead>
        <tr>
          <th>Branch</th>
          <th>SKU</th>
          <th>Product</th>
          <th style="text-align:right;">Quantity</th>
          <th>Last Movement</th>
        </tr>
      </thead>
      <tbody>
        @if (loading()) {
          <tr><td colspan="5" class="empty">Loading…</td></tr>
        } @else if (rows().length === 0) {
          <tr><td colspan="5" class="empty">No stock balances. Enable "Stock Tracked" on a Product, then record a Purchase movement.</td></tr>
        } @else {
          @for (b of rows(); track b.id) {
            <tr>
              <td>{{ b.branchName }}</td>
              <td class="mono">
                @if (b.productSku) {
                  {{ b.productSku }}
                } @else if (b.productBarcode) {
                  <span class="code-alt" title="Primary barcode — this product has no SKU">{{ b.productBarcode }}</span>
                } @else {
                  —
                }
              </td>
              <td>{{ b.productName }}</td>
              <td class="mono" style="text-align:right;" [class.negative]="b.quantity < 0">
                {{ b.quantity | number:'1.0-3' }} {{ b.productUnitCode }}
              </td>
              <td class="muted">{{ b.lastMovementAt | date:'short' }}</td>
            </tr>
          }
        }
      </tbody>
    </table>
  `,
  styles: [`
    .filter-chip {
      display: inline-flex; align-items: center; gap: 0.5rem;
      margin-bottom: 0.75rem; padding: 0.35rem 0.75rem;
      border-radius: var(--radius-pill);
      background: var(--c-primary-soft); color: var(--c-primary-active);
      font-size: 0.82rem;
    }
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .negative { color: #b91c1c; font-weight: 600; }
    /* SKU is optional, so the barcode stands in — shown dimmer to signal it isn't a SKU. */
    .code-alt { color: var(--c-text-muted); }
    select, .search {
      padding: 0.4rem 0.6rem;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      font-size: 0.875rem;
      background: #fff;
    }
    .search { min-width: 200px; }
  `]
})
export class StockBalancesComponent {
  private readonly api = inject(StockApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly notify = inject(NotificationService);
  private readonly route = inject(ActivatedRoute);
  /** Set when arriving from a product's Actions menu. */
  protected readonly productId = signal<string | null>(null);
  protected readonly productName = signal<string | null>(null);
  /** The outlet chosen in the top bar; the list opens on it rather than on everything. */
  private readonly location = inject(ActiveLocationService);
  protected readonly auth = inject(AuthService);

  protected readonly rows = signal<StockBalanceDto[]>([]);
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly loading = signal(true);
  // Defaults to the location you're working in. Showing every branch's rows mixed
  // together was accurate but unreadable, and rarely what anyone wanted.
  protected branchFilter = this.location.currentId() ?? '';
  protected search = '';
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Deep-linked from Products → Actions.
    this.route.queryParamMap.subscribe(q => {
      this.productId.set(q.get('productId'));
      // Carried in the link so the chip can name it even when there are no rows.
      this.productName.set(q.get('productId') ? (q.get('name') ?? 'this product') : null);
      this.reload();
    });

    this.branchesApi.list().subscribe(list => this.branches.set(list));
    this.reload();
  }

  onSearchChange(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.reload(), 300);
  }

  reload(): void {
    this.loading.set(true);
    this.api.balances({
      branchId: this.branchFilter || undefined,
      productId: this.productId() ?? undefined,
      search: this.search || undefined
    }).subscribe({
      next: list => {
        this.rows.set(list);
        if (this.productId() && !this.productName()) {
          this.productName.set(list[0]?.productName ?? 'this product');
        }
        this.loading.set(false);
      },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }
}
