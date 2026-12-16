import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { OrdersApi } from '../../core/api/orders.api';
import { ReportsApi } from '../../core/api/reports.api';
import { OrderSummaryDto, SalesSummaryDto, TopProductRow } from '../../core/models';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [DatePipe, DecimalPipe, RouterLink],
  template: `
    @if (auth.user(); as user) {
      <div class="page-header">
        <div>
          <h1>{{ greeting() }}, {{ firstName(user.fullName) }} 👋</h1>
          <p>{{ now | date:'fullDate' }}</p>
        </div>
        <div class="actions">
          <a class="btn" routerLink="/reports">📈 Reports</a>
          <a class="btn btn-primary" routerLink="/pos">🛒 Open POS</a>
        </div>
      </div>

      @if (canSeeSales) {
        <div class="kpi-grid">
          <div class="kpi">
            <div class="kpi-icon">💰</div>
            <span class="kpi-label">Sales today</span>
            <span class="kpi-value">{{ today()?.netRevenue ?? 0 | number:'1.0-2' }}</span>
            <span class="kpi-meta">
              @if (today()?.refundTotal) { after {{ today()!.refundTotal | number:'1.0-2' }} refunded }
              @else { tax included }
            </span>
          </div>
          <div class="kpi">
            <div class="kpi-icon">🧾</div>
            <span class="kpi-label">Bills closed today</span>
            <span class="kpi-value">{{ today()?.orderCount ?? 0 }}</span>
            <span class="kpi-meta">average {{ average() | number:'1.0-2' }}</span>
          </div>
          <div class="kpi">
            <div class="kpi-icon">🍽️</div>
            <span class="kpi-label">Open right now</span>
            <span class="kpi-value">{{ openOrders().length }}</span>
            <span class="kpi-meta">worth {{ openValue() | number:'1.0-2' }}</span>
          </div>
          <div class="kpi">
            <div class="kpi-icon">⭐</div>
            <span class="kpi-label">Best seller today</span>
            <span class="kpi-value" style="font-size:1.1rem;">{{ best()?.name ?? '—' }}</span>
            <span class="kpi-meta">@if (best(); as b) { {{ b.quantitySold | number:'1.0-2' }} sold } @else { nothing sold yet }</span>
          </div>
        </div>
      }

      <div class="quick-grid">
        <a class="quick" routerLink="/pos">
          <div class="quick-ico">🛒</div>
          <div><strong>Point of Sale</strong><div class="muted small">Take an order</div></div>
        </a>
        <a class="quick" routerLink="/kitchen">
          <div class="quick-ico">🍳</div>
          <div><strong>Kitchen Display</strong><div class="muted small">Tickets &amp; stations</div></div>
        </a>
        <a class="quick" routerLink="/catalog/products">
          <div class="quick-ico">📦</div>
          <div><strong>Products</strong><div class="muted small">Menu &amp; inventory items</div></div>
        </a>
        <a class="quick" routerLink="/reports">
          <div class="quick-ico">📈</div>
          <div><strong>Reports</strong><div class="muted small">Sales, tax, P&amp;L</div></div>
        </a>
        <a class="quick" routerLink="/inventory/balances">
          <div class="quick-ico">📊</div>
          <div><strong>Stock Balances</strong><div class="muted small">Current quantities</div></div>
        </a>
        <a class="quick" routerLink="/settings">
          <div class="quick-ico">⚙️</div>
          <div><strong>Business Settings</strong><div class="muted small">Currency, tax, prefixes</div></div>
        </a>
      </div>

    }
  `,
  styles: [`
    :host { display: block; }
    .quick-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0.85rem;
      margin-bottom: 1.5rem;
    }
    .quick {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      padding: 0.95rem 1.15rem;
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-lg);
      text-decoration: none;
      color: var(--c-text);
      box-shadow: var(--shadow-xs);
      transition: all var(--t-fast);
      &:hover {
        border-color: var(--c-primary);
        transform: translateY(-2px);
        box-shadow: var(--shadow-md);
        color: var(--c-text);
      }
    }
    .quick-ico {
      width: 42px; height: 42px;
      display: grid; place-items: center;
      border-radius: var(--radius-md);
      background: var(--c-primary-soft);
      font-size: 1.25rem;
    }
  `]
})
export class DashboardComponent {
  protected readonly auth = inject(AuthService);
  private readonly reports = inject(ReportsApi);
  private readonly orders = inject(OrdersApi);

  protected readonly now = new Date();
  /** Takings are the owner's and manager's business, as they are on the reports page. */
  protected readonly canSeeSales = ['SuperAdmin', 'TenantAdmin', 'BranchManager'].some(r => this.auth.hasRole(r));
  protected readonly today = signal<SalesSummaryDto | null>(null);
  protected readonly best = signal<TopProductRow | null>(null);
  protected readonly openOrders = signal<OrderSummaryDto[]>([]);
  protected readonly openValue = computed(() => this.openOrders().reduce((s, o) => s + o.grandTotalAmount, 0));
  protected readonly average = computed(() => {
    const t = this.today();
    return t?.orderCount ? t.grandTotal / t.orderCount : 0;
  });

  constructor() {
    if (this.canSeeSales) this.loadToday();
  }

  private loadToday(): void {
    // A figure that fails to load stays at zero; the page is still the way into the app.
    const quiet = { error: () => {} };
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    const from = start.toISOString(), to = end.toISOString();
    this.reports.salesSummary(from, to).subscribe({ ...quiet, next: r => this.today.set(r) });
    this.reports.topProducts(from, to, undefined, 1).subscribe({ ...quiet, next: r => this.best.set(r[0] ?? null) });
    this.orders.list({ status: 0, limit: 500 }).subscribe({ ...quiet, next: r => this.openOrders.set(r) });
  }

  protected greeting = computed(() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  });

  protected firstName(fullName: string): string {
    return (fullName ?? '').trim().split(/\s+/)[0] ?? '';
  }
}
