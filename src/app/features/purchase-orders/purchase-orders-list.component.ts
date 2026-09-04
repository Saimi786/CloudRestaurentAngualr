import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PurchaseOrdersApi } from '../../core/api/purchase-orders.api';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import { PurchaseOrderStatus, PurchaseOrderSummaryDto } from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

/**
 * The three states a buyer actually thinks in. "Pending" is everything still owed to us
 * by a supplier; "Received" is everything that landed; "Cancelled" is the bin. Draft sits
 * in Pending because it's work in progress, not history.
 */
type Tab = 'pending' | 'received' | 'cancelled' | 'all';

@Component({
  selector: 'app-purchase-orders-list',
  standalone: true,
  imports: [RouterLink, FormsModule, DatePipe, DecimalPipe],
  template: `
    <div class="page-header">
      <div>
        <h1>Purchase Orders</h1>
        <p class="muted">Buy stock from suppliers. Goes Draft → Sent → (Partial)Received → Closed.</p>
      </div>
      <div class="actions">
        <input type="search" class="search" placeholder="Search PO # or supplier…"
               [ngModel]="searchTerm()" (ngModelChange)="searchTerm.set($event)" />
        @if (auth.hasRole('TenantAdmin') || auth.hasRole('BranchManager') || auth.hasRole('InventoryManager')) {
          <a class="btn btn-primary" routerLink="/purchase-orders/new">+ New PO</a>
        }
      </div>
    </div>

    @if (supplierName(); as name) {
      <div class="filter-chip">
        Showing purchases from <strong>{{ name }}</strong>
        <a routerLink="/purchase-orders" [queryParams]="{}">clear</a>
      </div>
    }

    <div class="tabs" role="tablist">
      @for (t of tabs; track t.key) {
        <button type="button" role="tab" class="tab"
                [class.active]="tab() === t.key"
                [attr.aria-selected]="tab() === t.key"
                (click)="tab.set(t.key)">
          {{ t.label }}
          <span class="tab-count">{{ countOf(t.key) }}</span>
        </button>
      }
    </div>

    <table class="data-table">
      <thead>
        <tr>
          <th>Number</th>
          <th>Supplier</th>
          <th>Status</th>
          <th>Progress</th>
          <th>Expected</th>
          <th style="text-align:right;">Total</th>
          <th>Created</th>
        </tr>
      </thead>
      <tbody>
        @if (loading()) {
          <tr><td colspan="7" class="empty">Loading…</td></tr>
        } @else if (visible().length === 0) {
          <tr><td colspan="7" class="empty">{{ emptyText() }}</td></tr>
        } @else {
          @for (r of visible(); track r.id) {
            <tr [class.overdue]="isOverdue(r)">
              <td>
                <a [routerLink]="['/purchase-orders', r.id]" class="mono">{{ r.number }}</a>
              </td>
              <td>{{ r.supplierName }}</td>
              <td>
                <span class="badge" [class]="statusClass(r.status)">{{ r.statusName }}</span>
              </td>
              <td>
                @if (r.status === PurchaseOrderStatus.PartialReceived) {
                  <span class="pill pill-warn">Partly received</span>
                } @else if (r.status === PurchaseOrderStatus.Sent) {
                  <span class="pill">Awaiting delivery</span>
                } @else if (r.status === PurchaseOrderStatus.Draft) {
                  <span class="pill pill-muted">Not sent</span>
                } @else {
                  <span class="muted">—</span>
                }
              </td>
              <td>
                {{ r.expectedDate || '—' }}
                @if (isOverdue(r)) { <span class="pill pill-danger">overdue</span> }
              </td>
              <td style="text-align:right;" class="mono">{{ r.grandTotalAmount | number:'1.2-2' }} {{ r.currency }}</td>
              <td class="muted">{{ r.createdAt | date:'short' }}</td>
            </tr>
          }
        }
      </tbody>
    </table>

    <p class="muted" style="margin-top:1rem;">
      <a routerLink="/supplier-bills">View supplier bills →</a>
    </p>
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .search { min-width: 220px; }

    .filter-chip {
      display: inline-flex; align-items: center; gap: 0.5rem;
      margin-bottom: 0.75rem;
      padding: 0.35rem 0.75rem;
      border-radius: var(--radius-pill);
      background: var(--c-primary-soft);
      color: var(--c-primary-active);
      font-size: 0.82rem;
    }

    .tabs {
      display: flex; gap: 0.25rem; flex-wrap: wrap;
      border-bottom: 1px solid var(--c-border);
      margin-bottom: 0.9rem;
    }
    .tab {
      display: inline-flex; align-items: center; gap: 0.4rem;
      padding: 0.5rem 0.9rem;
      border: none; background: none; cursor: pointer;
      font-size: 0.88rem; font-weight: 500;
      color: var(--c-text-muted);
      border-bottom: 2px solid transparent;
      margin-bottom: -1px;

      &:hover { color: var(--c-text); }
      &.active {
        color: var(--c-primary, #4f46e5);
        border-bottom-color: var(--c-primary, #4f46e5);
      }
    }
    .tab-count {
      font-size: 0.7rem; font-weight: 700;
      padding: 0.05rem 0.4rem;
      border-radius: var(--radius-pill, 999px);
      background: var(--c-surface-alt);
      border: 1px solid var(--c-border);
      font-variant-numeric: tabular-nums;
    }

    .pill {
      display: inline-block;
      font-size: 0.68rem; font-weight: 600;
      padding: 0.1rem 0.45rem;
      border-radius: var(--radius-pill, 999px);
      background: var(--c-surface-alt);
      border: 1px solid var(--c-border);
      color: var(--c-text-muted);
    }
    .pill-warn { color: var(--c-warning, #b45309); border-color: currentColor; }
    .pill-danger { color: var(--c-danger, #b91c1c); border-color: currentColor; margin-left: 0.35rem; }
    .pill-muted { opacity: 0.75; }
    tr.overdue td { background: rgba(185, 28, 28, 0.04); }
  `]
})
export class PurchaseOrdersListComponent {
  private readonly api = inject(PurchaseOrdersApi);
  private readonly notify = inject(NotificationService);
  protected readonly auth = inject(AuthService);
  protected readonly PurchaseOrderStatus = PurchaseOrderStatus;

  private readonly route = inject(ActivatedRoute);
  protected readonly rows = signal<PurchaseOrderSummaryDto[]>([]);
  protected readonly loading = signal(true);
  /** Set when arriving from a supplier's Actions menu. */
  private readonly supplierId = signal<string | null>(null);
  protected readonly supplierName = signal<string | null>(null);
  protected readonly tab = signal<Tab>('pending');

  protected readonly tabs: { key: Tab; label: string }[] = [
    { key: 'pending', label: 'Pending' },
    { key: 'received', label: 'Received' },
    { key: 'cancelled', label: 'Cancelled' },
    { key: 'all', label: 'All' }
  ];

  /**
   * Everything is fetched once and split client-side. The API filters by a single status
   * and "Pending" spans three of them, and a tenant's PO list is small enough that one
   * round trip beats three — it also makes the tab counts free.
   */
  private inTab(r: PurchaseOrderSummaryDto, tab: Tab): boolean {
    switch (tab) {
      case 'pending':
        return r.status === PurchaseOrderStatus.Draft
            || r.status === PurchaseOrderStatus.Sent
            || r.status === PurchaseOrderStatus.PartialReceived;
      case 'received':
        return r.status === PurchaseOrderStatus.Closed;
      case 'cancelled':
        return r.status === PurchaseOrderStatus.Cancelled;
      case 'all':
        return true;
    }
  }

  protected countOf(tab: Tab): number {
    return this.rows().filter(r => this.inTab(r, tab)).length;
  }

  protected readonly searchTerm = signal('');

  protected readonly visible = computed(() => {
    const q = this.searchTerm().trim().toLowerCase();
    return this.rows()
      .filter(r => this.inTab(r, this.tab()))
      .filter(r => !q
        || r.number.toLowerCase().includes(q)
        || r.supplierName.toLowerCase().includes(q));
  });

  protected emptyText(): string {
    switch (this.tab()) {
      case 'pending': return 'Nothing on order. Raise a PO when you need stock.';
      case 'received': return 'No fully received orders yet.';
      case 'cancelled': return 'No cancelled orders.';
      default: return 'No purchase orders.';
    }
  }

  /** Past its promised date and still not fully in. */
  protected isOverdue(r: PurchaseOrderSummaryDto): boolean {
    if (!r.expectedDate) return false;
    if (r.status !== PurchaseOrderStatus.Sent && r.status !== PurchaseOrderStatus.PartialReceived) return false;
    return r.expectedDate < new Date().toISOString().slice(0, 10);
  }

  constructor() {
    // Deep-linked from Suppliers → Actions → Purchases.
    this.route.queryParamMap.subscribe(q => {
      this.supplierId.set(q.get('supplierId'));
      this.supplierName.set(null);
      this.reload();
    });
  }

  reload(): void {
    this.loading.set(true);
    const supplierId = this.supplierId();
    this.api.list(supplierId ? { supplierId } : {}).subscribe({
      next: list => {
        this.rows.set(list);
        // The filter only means something to the user if it's named.
        if (supplierId) this.supplierName.set(list[0]?.supplierName ?? 'this supplier');
        // A filtered view should land on the tab that actually has rows.
        if (supplierId && this.countOf('pending') === 0 && this.countOf('all') > 0) {
          this.tab.set('all');
        }
        this.loading.set(false);
      },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  statusClass(s: PurchaseOrderStatus): string {
    switch (s) {
      case PurchaseOrderStatus.Draft: return 'badge-inactive';
      case PurchaseOrderStatus.Sent: return 'badge-active';
      case PurchaseOrderStatus.PartialReceived: return 'badge-active';
      case PurchaseOrderStatus.Closed: return '';
      case PurchaseOrderStatus.Cancelled: return 'badge-inactive';
    }
  }
}
