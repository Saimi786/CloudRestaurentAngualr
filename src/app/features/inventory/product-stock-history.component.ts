import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BranchesApi } from '../../core/api/branches.api';
import { StockApi } from '../../core/api/stock.api';
import { ActiveLocationService } from '../../core/active-location/active-location.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import { BranchDto, ProductStockHistoryDto, StockMovementType } from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

/**
 * Where a stock figure came from: every movement that touched this product, with the
 * level it left behind. Answers "why does the system think we have 4?" without anyone
 * having to read the movements list and add up in their head.
 */
@Component({
  selector: 'app-product-stock-history',
  standalone: true,
  imports: [RouterLink, FormsModule, DecimalPipe, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>Stock history</h1>
        <p class="muted">
          @if (data(); as d) {
            {{ d.productName }}
            @if (d.productSku) { · <span class="mono">{{ d.productSku }}</span> }
            · {{ d.branchName }}
          } @else { Loading… }
        </p>
      </div>
      <div class="actions">
        <select [(ngModel)]="branchFilter" (ngModelChange)="reload()">
          <option value="">All locations</option>
          @for (b of branches(); track b.id) {
            <option [value]="b.id">{{ b.name }}</option>
          }
        </select>
        <a class="btn" routerLink="/catalog/products">← Products</a>
        @if (productId) {
          <a class="btn" [routerLink]="['/catalog/products', productId]">Edit product</a>
        }
      </div>
    </div>

    @if (data(); as d) {
      <div class="summary">
        <section class="sum-card in">
          <h2>Quantities in</h2>
          <div class="sum-row"><span>Purchased</span><span class="mono">{{ d.totalPurchased | number:'1.0-3' }}</span></div>
          <div class="sum-row"><span>Sell return</span><span class="mono">{{ d.totalSaleReturned | number:'1.0-3' }}</span></div>
          <div class="sum-row"><span>Transferred in</span><span class="mono">{{ d.totalTransferredIn | number:'1.0-3' }}</span></div>
          <div class="sum-row"><span>Adjusted up</span><span class="mono">{{ d.totalAdjustedIn | number:'1.0-3' }}</span></div>
          <div class="sum-total"><span>Total in</span><span class="mono">{{ totalIn(d) | number:'1.0-3' }}</span></div>
        </section>

        <section class="sum-card out">
          <h2>Quantities out</h2>
          <div class="sum-row"><span>Sold</span><span class="mono">{{ d.totalSold | number:'1.0-3' }}</span></div>
          <div class="sum-row"><span>Wasted</span><span class="mono">{{ d.totalWasted | number:'1.0-3' }}</span></div>
          <div class="sum-row"><span>Purchase return</span><span class="mono">{{ d.totalPurchaseReturned | number:'1.0-3' }}</span></div>
          <div class="sum-row"><span>Transferred out</span><span class="mono">{{ d.totalTransferredOut | number:'1.0-3' }}</span></div>
          <div class="sum-row"><span>Adjusted down</span><span class="mono">{{ d.totalAdjustedOut | number:'1.0-3' }}</span></div>
          <div class="sum-total"><span>Total out</span><span class="mono">{{ totalOut(d) | number:'1.0-3' }}</span></div>
        </section>

        <section class="sum-card now">
          <h2>On hand</h2>
          <div class="big" [class.negative]="d.currentStock < 0">
            {{ d.currentStock | number:'1.0-3' }} <em>{{ d.unitCode }}</em>
          </div>
          <p class="muted small">
            Live balance, not a sum of this list.
            @if (drift(d) !== 0) {
              <strong class="warn">
                History adds up to {{ totalIn(d) - totalOut(d) | number:'1.0-3' }} —
                {{ drift(d) | number:'1.0-3' }} apart.
              </strong>
            }
          </p>
        </section>
      </div>

      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Type</th>
              <th>Location</th>
              <th class="num" style="text-align:right;">Change</th>
              <th class="num" style="text-align:right;">Stock after</th>
              <th>Reference</th>
              <th>Customer / Supplier</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            @if (d.rows.length === 0) {
              <tr><td colspan="8" class="empty">
                Nothing has moved this product's stock yet.
              </td></tr>
            } @else {
              @for (r of d.rows; track r.id) {
                <tr>
                  <td>{{ r.occurredAt | date:'dd MMM yy, HH:mm' }}</td>
                  <td><span class="type" [class]="typeClass(r.type)">{{ label(r.type) }}</span></td>
                  <td>{{ r.branchName }}</td>
                  <td class="num" style="text-align:right;"
                      [class.pos]="r.quantityChange > 0" [class.neg]="r.quantityChange < 0">
                    {{ r.quantityChange > 0 ? '+' : '' }}{{ r.quantityChange | number:'1.0-3' }}
                  </td>
                  <td class="num" style="text-align:right;"><strong>{{ r.newQuantity | number:'1.0-3' }}</strong></td>
                  <td class="mono">{{ r.reference || '—' }}</td>
                  <td>{{ r.contactName || '—' }}</td>
                  <td class="muted small">{{ r.notes || '' }}</td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
    } @else {
      <div class="panel"><p class="muted">{{ loading() ? 'Loading…' : 'Nothing to show.' }}</p></div>
    }
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .small { font-size: 0.78rem; }

    .summary {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 0.85rem;
      margin-bottom: 1rem;
    }
    .sum-card {
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-top: 3px solid var(--c-border-strong);
      border-radius: var(--radius-lg);
      padding: 0.85rem 1rem;
      box-shadow: var(--shadow-xs);

      h2 {
        margin: 0 0 0.5rem;
        font-size: 0.68rem; font-weight: 800; letter-spacing: 0.08em;
        text-transform: uppercase; color: var(--c-text-muted);
      }
      &.in { border-top-color: var(--c-success); }
      &.out { border-top-color: var(--c-danger); }
      &.now { border-top-color: var(--c-primary); }
    }
    .sum-row {
      display: flex; justify-content: space-between;
      padding: 0.16rem 0; font-size: 0.85rem; color: var(--c-text-muted);
      .mono { color: var(--c-text); font-variant-numeric: tabular-nums; }
    }
    .sum-total {
      display: flex; justify-content: space-between;
      margin-top: 0.35rem; padding-top: 0.4rem;
      border-top: 1px dashed var(--c-border-strong);
      font-weight: 700;
      .mono { font-variant-numeric: tabular-nums; }
    }
    .big {
      font-size: 1.9rem; font-weight: 800; line-height: 1.1;
      font-variant-numeric: tabular-nums;
      em { font-style: normal; font-size: 0.8rem; font-weight: 500; color: var(--c-text-muted); }
      &.negative { color: var(--c-danger); }
    }
    .warn { display: block; margin-top: 0.2rem; color: var(--c-warning-fg); }

    .type {
      display: inline-block;
      font-size: 0.68rem; font-weight: 700;
      padding: 0.1rem 0.45rem; border-radius: var(--radius-pill);
      background: var(--c-surface-alt); color: var(--c-text-muted);
      &.t-in { background: var(--c-success-soft); color: var(--c-success-fg); }
      &.t-out { background: var(--c-danger-soft); color: var(--c-danger-fg); }
      &.t-adj { background: var(--c-warning-soft); color: var(--c-warning-fg); }
    }
    td.pos { color: var(--c-success); font-weight: 600; }
    td.neg { color: var(--c-danger); font-weight: 600; }
  `]
})
export class ProductStockHistoryComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly stockApi = inject(StockApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly location = inject(ActiveLocationService);
  private readonly notify = inject(NotificationService);

  protected readonly data = signal<ProductStockHistoryDto | null>(null);
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly loading = signal(true);
  protected readonly productId = this.route.snapshot.paramMap.get('id') ?? '';
  /** Opens on the outlet you're working in, like the other stock screens. */
  protected branchFilter = this.location.currentId() ?? '';

  constructor() {
    this.branchesApi.list().subscribe({
      next: list => this.branches.set(list),
      error: () => this.branches.set([])
    });
    this.reload();
  }

  protected reload(): void {
    if (!this.productId) { this.loading.set(false); return; }
    this.loading.set(true);
    this.stockApi.history(this.productId, this.branchFilter || undefined).subscribe({
      next: d => { this.data.set(d); this.loading.set(false); },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected totalIn(d: ProductStockHistoryDto): number {
    return d.totalPurchased + d.totalTransferredIn + d.totalSaleReturned + d.totalAdjustedIn;
  }

  protected totalOut(d: ProductStockHistoryDto): number {
    return d.totalSold + d.totalWasted + d.totalTransferredOut
         + d.totalPurchaseReturned + d.totalAdjustedOut;
  }

  /**
   * Gap between the live balance and what the movements add up to. Should be zero; when
   * it isn't, something wrote a balance without a movement and that's worth surfacing
   * rather than hiding.
   */
  protected drift(d: ProductStockHistoryDto): number {
    return Math.round((d.currentStock - (this.totalIn(d) - this.totalOut(d))) * 1000) / 1000;
  }

  protected label(t: StockMovementType): string {
    switch (t) {
      case StockMovementType.Purchase: return 'Purchase';
      case StockMovementType.Adjustment: return 'Adjustment';
      case StockMovementType.Wastage: return 'Wastage';
      case StockMovementType.Sale: return 'Sale';
      case StockMovementType.TransferIn: return 'Transfer in';
      case StockMovementType.TransferOut: return 'Transfer out';
      case StockMovementType.SaleReturn: return 'Sell return';
      case StockMovementType.PurchaseReturn: return 'Purchase return';
      default: return 'Movement';
    }
  }

  protected typeClass(t: StockMovementType): string {
    switch (t) {
      case StockMovementType.Purchase:
      case StockMovementType.TransferIn:
      case StockMovementType.SaleReturn: return 't-in';
      case StockMovementType.Sale:
      case StockMovementType.Wastage:
      case StockMovementType.TransferOut:
      case StockMovementType.PurchaseReturn: return 't-out';
      default: return 't-adj';
    }
  }
}
