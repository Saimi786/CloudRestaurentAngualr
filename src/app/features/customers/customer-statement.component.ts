import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CustomersApi } from '../../core/api/customers.api';
import { OrdersApi } from '../../core/api/orders.api';
import { PaymentsApi } from '../../core/api/payments.api';
import { userMessage } from '../../core/errors/problem-details.helper';
import {
  ContactPaymentDto, CustomerDto, CustomerReceivableDto, OrderSummaryDto
} from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

/** One line of the running account with a customer. */
interface LedgerRow {
  date: string;
  reference: string;
  kind: 'Opening' | 'Credit sale' | 'Receipt';
  detail: string;
  charge: number;   // increases what they owe
  paid: number;     // reduces it
  balance: number;
}

@Component({
  selector: 'app-customer-statement',
  standalone: true,
  imports: [RouterLink, DecimalPipe, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ contact()?.fullName || 'Customer' }}</h1>
        <p class="muted">Everything sold to, and collected from, this customer.</p>
      </div>
      <div class="actions">
        <a class="btn" routerLink="/customers">← Customers</a>
        @if (contact(); as c) {
          <a class="btn" [routerLink]="['/customers', c.id]">Edit</a>
          <a class="btn btn-primary" routerLink="/payments/customers" [queryParams]="{ customerId: c.id }">
            Receive payment
          </a>
        }
      </div>
    </div>

    @if (loading()) {
      <div class="panel"><p class="muted">Loading…</p></div>
    } @else {
      <div class="costing">
        <div class="cost-tile">
          <span class="tile-label">Currently owed</span>
          <span class="tile-value">
            {{ receivable()?.totalReceivable | number:'1.2-2' }} <em>{{ receivable()?.currency }}</em>
          </span>
          <span class="tile-note">by this customer</span>
        </div>
        <div class="cost-tile">
          <span class="tile-label">Credit sales</span>
          <span class="tile-value">{{ receivable()?.creditSalesOutstanding | number:'1.2-2' }}</span>
          <span class="tile-note">{{ (receivable()?.creditSales?.length ?? 0) }} sale{{ (receivable()?.creditSales?.length ?? 0) === 1 ? '' : 's' }}, before payments collected</span>
        </div>
        <div class="cost-tile">
          <span class="tile-label">Collected</span>
          <span class="tile-value">{{ receivable()?.received | number:'1.2-2' }}</span>
          <span class="tile-note">{{ receipts().length }} receipt{{ receipts().length === 1 ? '' : 's' }}</span>
        </div>
        <div class="cost-tile">
          <span class="tile-label">Loyalty points</span>
          <span class="tile-value">{{ contact()?.totalRewardPoints ?? 0 }}</span>
          <span class="tile-note">{{ contact()?.totalRewardPointsUsed ?? 0 }} redeemed all time</span>
        </div>
        <div class="cost-tile">
          <span class="tile-label">Orders</span>
          <span class="tile-value">{{ orders().length }}</span>
          <span class="tile-note">{{ orderTotal() | number:'1.2-2' }} spent</span>
        </div>
      </div>

      @if (contact(); as c) {
        <section class="form-card">
          <div class="card-head"><h2>Details</h2></div>
          <div class="card-body">
            <dl class="detail-grid">
              <div><dt>Name</dt><dd>{{ c.fullName }}</dd></div>
              <div><dt>Phone</dt><dd>{{ c.phone || '—' }}</dd></div>
              <div><dt>Email</dt><dd>{{ c.email || '—' }}</dd></div>
              <div><dt>Tax number</dt><dd class="mono">{{ c.taxNumber || '—' }}</dd></div>
              <div><dt>Opening balance</dt><dd class="mono">{{ c.openingBalanceAmount | number:'1.2-2' }}</dd></div>
              <div>
                <dt>Credit limit</dt>
                <dd class="mono">
                  @if (receivable()?.creditLimit !== null && receivable()?.creditLimit !== undefined) {
                    {{ receivable()?.creditLimit | number:'1.2-2' }}
                  } @else { none }
                </dd>
              </div>
            </dl>
          </div>
        </section>
      }

      <section class="form-card" id="ledger">
        <div class="card-head">
          <h2>Ledger</h2>
          <span class="card-sub">Oldest first, with the balance carried forward.</span>
        </div>
        <div class="card-body" style="padding:0;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Detail</th>
                <th class="num" style="text-align:right;">Charged</th>
                <th class="num" style="text-align:right;">Received</th>
                <th class="num" style="text-align:right;">Balance</th>
              </tr>
            </thead>
            <tbody>
              @if (ledger().length === 0) {
                <tr><td colspan="6" class="empty">
                  Nothing outstanding — every sale was settled at the till.
                </td></tr>
              } @else {
                @for (r of ledger(); track $index) {
                  <tr>
                    <td>{{ r.date || '—' }}</td>
                    <td class="mono">{{ r.reference }}</td>
                    <td>
                      <span class="kind"
                            [class.k-charge]="r.kind === 'Opening' || r.kind === 'Credit sale'"
                            [class.k-pay]="r.kind === 'Receipt'">{{ r.kind }}</span>
                      {{ r.detail }}
                    </td>
                    <td class="num" style="text-align:right;">
                      @if (r.charge > 0) { {{ r.charge | number:'1.2-2' }} } @else { — }
                    </td>
                    <td class="num" style="text-align:right;">
                      @if (r.paid > 0) { {{ r.paid | number:'1.2-2' }} } @else { — }
                    </td>
                    <td class="num" style="text-align:right;"><strong>{{ r.balance | number:'1.2-2' }}</strong></td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      </section>

      <section class="form-card" id="sales">
        <div class="card-head">
          <h2>Sales</h2>
          <span class="card-sub">Orders rung up against this customer.</span>
        </div>
        <div class="card-body" style="padding:0;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Order</th><th>Type</th><th>Status</th>
                <th class="num" style="text-align:right;">Total</th><th>When</th>
              </tr>
            </thead>
            <tbody>
              @if (orders().length === 0) {
                <tr><td colspan="5" class="empty">No orders yet.</td></tr>
              } @else {
                @for (o of orders(); track o.id) {
                  <tr>
                    <td class="mono">{{ o.orderNumber || 'draft' }}</td>
                    <td>{{ o.typeName }}</td>
                    <td><span class="badge">{{ o.statusName }}</span></td>
                    <td class="num" style="text-align:right;">{{ o.grandTotalAmount | number:'1.2-2' }} {{ o.currency }}</td>
                    <td class="muted">{{ o.openedAt | date:'short' }}</td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      </section>
    }
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }

    .costing {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .cost-tile {
      display: flex; flex-direction: column; gap: 0.1rem;
      padding: 0.75rem 0.9rem;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-lg);
      background: var(--c-surface);
      box-shadow: var(--shadow-xs);
    }
    .tile-label {
      font-size: 0.66rem; font-weight: 700; letter-spacing: 0.08em;
      text-transform: uppercase; color: var(--c-text-muted);
    }
    .tile-value {
      font-size: 1.35rem; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2;
      em { font-style: normal; font-size: 0.72rem; font-weight: 500; color: var(--c-text-muted); }
    }
    .tile-note { font-size: 0.72rem; color: var(--c-text-muted); }

    .form-card + .form-card { margin-top: 1rem; }

    .detail-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 0.85rem 1.25rem;
      margin: 0;
      dt { font-size: 0.68rem; font-weight: 700; letter-spacing: 0.06em;
           text-transform: uppercase; color: var(--c-text-muted); }
      dd { margin: 0.15rem 0 0; font-size: 0.9rem; }
    }

    .kind {
      display: inline-block;
      font-size: 0.64rem; font-weight: 800;
      padding: 0.05rem 0.4rem; margin-right: 0.4rem;
      border-radius: var(--radius-pill);
      background: var(--c-surface-alt); color: var(--c-text-muted);
      &.k-charge { background: var(--c-warning-soft); color: var(--c-warning-fg); }
      &.k-pay { background: var(--c-success-soft); color: var(--c-success-fg); }
    }
  `]
})
export class CustomerStatementComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly customersApi = inject(CustomersApi);
  private readonly paymentsApi = inject(PaymentsApi);
  private readonly ordersApi = inject(OrdersApi);
  private readonly notify = inject(NotificationService);

  protected readonly loading = signal(true);
  protected readonly contact = signal<CustomerDto | null>(null);
  protected readonly receivable = signal<CustomerReceivableDto | null>(null);
  protected readonly receipts = signal<ContactPaymentDto[]>([]);
  protected readonly orders = signal<OrderSummaryDto[]>([]);

  protected readonly orderTotal = computed(() =>
    this.orders().reduce((s, o) => s + o.grandTotalAmount, 0));

  /**
   * Opening balance, credit sales and receipts interleaved oldest-first with the balance
   * carried forward. A sale settled at the till never appears here — only what was taken
   * away on account.
   */
  protected readonly ledger = computed<LedgerRow[]>(() => {
    const r = this.receivable();
    if (!r) return [];

    const entries: Omit<LedgerRow, 'balance'>[] = [];

    if (r.openingBalance > 0) {
      entries.push({
        date: '', reference: '—', kind: 'Opening',
        detail: 'Balance carried over at set-up',
        charge: r.openingBalance, paid: 0
      });
    }

    for (const c of r.creditSales ?? []) {
      entries.push({
        date: (c.closedAt ?? '').slice(0, 10),
        reference: c.orderNumber ?? '—',
        kind: 'Credit sale',
        detail: c.paid > 0 || c.returned
          ? `${c.total.toFixed(2)} sale`
            + (c.paid > 0 ? `, ${c.paid.toFixed(2)} paid at the till` : '')
            + (c.returned ? `, ${c.returned.toFixed(2)} returned` : '')
          : 'Taken on account',
        charge: c.outstanding,
        paid: 0
      });
    }

    for (const p of this.receipts()) {
      entries.push({
        date: p.paidOn,
        reference: p.number,
        kind: 'Receipt',
        detail: p.methodName + (p.reference ? ` · ${p.reference}` : ''),
        charge: 0,
        paid: p.amount
      });
    }

    entries.sort((a, b) => {
      if (a.kind === 'Opening') return -1;
      if (b.kind === 'Opening') return 1;
      return (a.date || '').localeCompare(b.date || '');
    });

    let running = 0;
    return entries.map(e => {
      running += e.charge - e.paid;
      return { ...e, balance: running };
    });
  });

  constructor() {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) { this.loading.set(false); return; }

    forkJoin({
      contact: this.customersApi.get(id),
      receivable: this.paymentsApi.customerReceivable(id),
      receipts: this.paymentsApi.customerHistory(id),
      // A cashier may not be allowed to list orders; the rest of the page is still useful.
      orders: this.ordersApi.list({ customerId: id, limit: 50 }).pipe(catchError(() => of([])))
    }).subscribe({
      next: r => {
        this.contact.set(r.contact);
        this.receivable.set(r.receivable);
        this.receipts.set(r.receipts);
        this.orders.set(r.orders);
        this.loading.set(false);
      },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }
}
