import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ActiveLocationService } from '../../core/active-location/active-location.service';
import { BranchesApi } from '../../core/api/branches.api';
import { StockApi } from '../../core/api/stock.api';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import { BranchDto, LowStockRowDto } from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

/**
 * What needs ordering: stock-tracked products at or below the reorder point set on the
 * product. Empty shelves come first, then whatever is furthest below its point.
 */
@Component({
  selector: 'app-low-stock',
  standalone: true,
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>Low Stock</h1>
        <p class="muted">Stock-tracked products at or below their reorder point.</p>
      </div>
      <div class="actions">
        <select [(ngModel)]="branchFilter" (ngModelChange)="reload()">
          <option value="">All branches</option>
          @for (b of branches(); track b.id) {
            <option [value]="b.id">{{ b.name }}</option>
          }
        </select>
        @if (canPurchase()) {
          <a class="btn btn-primary" routerLink="/purchase-orders/new">+ Purchase Order</a>
        }
      </div>
    </div>

    @if (!loading() && rows().length > 0) {
      <div class="summary">
        <span class="pill out">{{ outCount() }} out of stock</span>
        <span class="pill low">{{ rows().length - outCount() }} running low</span>
      </div>
    }

    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Branch</th>
            <th>SKU</th>
            <th>Product</th>
            <th style="text-align:right;">On hand</th>
            <th style="text-align:right;">Reorder point</th>
            <th style="text-align:right;">Short by</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          @if (loading()) {
            <tr><td colspan="7" class="empty">Loading…</td></tr>
          } @else if (rows().length === 0) {
            <tr>
              <td colspan="7" class="empty">
                Nothing is low. Products only appear here once they are stock-tracked and
                have a reorder point — set one on the product's Inventory step.
              </td>
            </tr>
          } @else {
            @for (r of rows(); track r.branchId + r.productId) {
              <tr>
                <td>{{ r.branchName }}</td>
                <td class="mono">{{ r.productSku || '—' }}</td>
                <td>
                  {{ r.productName }}
                  @if (r.isOutOfStock) { <span class="tag out">Out</span> }
                </td>
                <td class="mono" style="text-align:right;" [class.negative]="r.quantity <= 0">
                  {{ r.quantity | number:'1.0-3' }} {{ r.productUnitCode }}
                </td>
                <td class="mono" style="text-align:right;">
                  {{ r.reorderPoint | number:'1.0-3' }} {{ r.productUnitCode }}
                </td>
                <td class="mono" style="text-align:right;">
                  <strong>{{ r.shortfall | number:'1.0-3' }}</strong>
                </td>
                <td style="text-align:right;">
                  <a [routerLink]="['/catalog/products', r.productId, 'stock-history']">History</a>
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
    .negative { color: #b91c1c; font-weight: 600; }
    .summary { display: flex; gap: 0.5rem; margin-bottom: 0.75rem; }
    .pill {
      padding: 0.3rem 0.75rem; border-radius: var(--radius-pill);
      font-size: 0.82rem; font-weight: 600;
    }
    .pill.out, .tag.out { background: #fee2e2; color: #b91c1c; }
    .pill.low { background: #fef3c7; color: #92400e; }
    .tag {
      margin-left: 0.4rem; padding: 0.1rem 0.45rem; border-radius: 4px;
      font-size: 0.7rem; font-weight: 700; text-transform: uppercase;
    }
    select {
      padding: 0.4rem 0.6rem; border: 1px solid #d1d5db; border-radius: 6px;
      font-size: 0.875rem; background: #fff;
    }
  `]
})
export class LowStockComponent {
  private readonly api = inject(StockApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly notify = inject(NotificationService);
  private readonly location = inject(ActiveLocationService);
  private readonly auth = inject(AuthService);

  protected readonly rows = signal<LowStockRowDto[]>([]);
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly loading = signal(true);
  protected readonly outCount = computed(() => this.rows().filter(r => r.isOutOfStock).length);

  // Opens on the outlet you're working in, like the other stock screens.
  protected branchFilter = this.location.currentId() ?? '';

  constructor() {
    this.branchesApi.list().subscribe({ next: l => this.branches.set(l), error: () => this.branches.set([]) });
    this.reload();
  }

  protected canPurchase(): boolean {
    return this.auth.hasRole('TenantAdmin') || this.auth.hasRole('BranchManager')
        || this.auth.hasRole('InventoryManager');
  }

  protected reload(): void {
    this.loading.set(true);
    this.api.lowStock(this.branchFilter || undefined).subscribe({
      next: list => { this.rows.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }
}
