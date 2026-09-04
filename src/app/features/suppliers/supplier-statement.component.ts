import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { CustomersApi } from '../../core/api/customers.api';
import { PaymentsApi } from '../../core/api/payments.api';
import { PurchaseOrdersApi } from '../../core/api/purchase-orders.api';
import { userMessage } from '../../core/errors/problem-details.helper';
import {
  ContactPaymentDto, CustomerDto, PurchaseOrderSummaryDto, SupplierPayableDto
} from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

/**
 * One line of the running account with a supplier. Bills increase what we owe, payments
 * reduce it, and the balance column carries forward — the shape of a statement anyone in
 * accounts will recognise.
 */
interface LedgerRow {
  date: string;
  reference: string;
  kind: 'Opening' | 'Bill' | 'Payment';
  detail: string;
  charge: number;   // increases what we owe
  paid: number;     // reduces it
  balance: number;
}

@Component({
  selector: 'app-supplier-statement',
  standalone: true,
  imports: [RouterLink, DecimalPipe, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ contact()?.supplierBusinessName || contact()?.fullName || 'Supplier' }}</h1>
        <p class="muted">Everything bought from, and paid to, this supplier.</p>
      </div>
      <div class="actions">
        <a class="btn" routerLink="/suppliers">← Suppliers</a>
        @if (contact(); as c) {
          <a class="btn" [routerLink]="['/suppliers', c.id]">Edit</a>
          <a class="btn btn-primary" routerLink="/payments/suppliers" [queryParams]="{ supplierId: c.id }">
            Pay supplier
          </a>
        }
      </div>
    </div>

    @if (loading()) {
      <div class="panel"><p class="muted">Loading…</p></div>
    } @else {
      <!-- Balance summary -->
      <div class="costing">
        <div class="cost-tile">
          <span class="tile-label">Currently owed</span>
          <span class="tile-value">
            {{ payable()?.totalPayable | number:'1.2-2' }} <em>{{ payable()?.currency }}</em>
          </span>
          <span class="tile-note">across {{ payable()?.bills?.length ?? 0 }} open bill{{ (payable()?.bills?.length ?? 0) === 1 ? '' : 's' }}</span>
        </div>
        <div class="cost-tile">
          <span class="tile-label">Billed all time</span>
          <span class="tile-value">{{ totalBilled() | number:'1.2-2' }}</span>
        </div>
        <div class="cost-tile">
          <span class="tile-label">Paid all time</span>
          <span class="tile-value">{{ totalPaid() | number:'1.2-2' }}</span>
          <span class="tile-note">{{ payments().length }} payment{{ payments().length === 1 ? '' : 's' }}</span>
        </div>
        <div class="cost-tile">
          <span class="tile-label">Overdue bills</span>
          <span class="tile-value" [class.bad]="overdueCount() > 0">{{ overdueCount() }}</span>
          <span class="tile-note">past their due date</span>
        </div>
      </div>

      <!-- Contact card -->
      @if (contact(); as c) {
        <section class="form-card">
          <div class="card-head"><h2>Details</h2></div>
          <div class="card-body">
            <dl class="detail-grid">
              <div><dt>Business</dt><dd>{{ c.supplierBusinessName || '—' }}</dd></div>
              <div><dt>Contact</dt><dd>{{ c.fullName }}</dd></div>
              <div><dt>Phone</dt><dd>{{ c.phone || '—' }}</dd></div>
              <div><dt>Email</dt><dd>{{ c.email || '—' }}</dd></div>
              <div><dt>Tax number</dt><dd class="mono">{{ c.taxNumber || '—' }}</dd></div>
              <div><dt>Opening balance</dt><dd class="mono">{{ c.openingBalanceAmount | number:'1.2-2' }}</dd></div>
            </dl>
          </div>
        </section>
      }

      <!-- Ledger -->
      <section class="form-card" id="ledger">
        <div class="card-head">
          <h2>Ledger</h2>
          <span class="card-sub">Oldest first, with the balance carried forward.</span>
        </div>
        <div class="card-body" style="padding:0;">
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reference</th>
                  <th>Detail</th>
                  <th class="num" style="text-align:right;">Billed</th>
                  <th class="num" style="text-align:right;">Paid</th>
                  <th class="num" style="text-align:right;">Balance</th>
                </tr>
              </thead>
              <tbody>
                @if (ledger().length === 0) {
                  <tr><td colspan="6" class="empty">Nothing bought from this supplier yet.</td></tr>
                } @else {
                  @for (r of ledger(); track $index) {
                    <tr>
                      <td>{{ r.date || '—' }}</td>
                      <td class="mono">{{ r.reference }}</td>
                      <td>
                        <span class="kind" [class.k-bill]="r.kind === 'Bill'"
                              [class.k-pay]="r.kind === 'Payment'">{{ r.kind }}</span>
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
        </div>
      </section>

      <!-- Purchases -->
      <section class="form-card">
        <div class="card-head">
          <h2>Purchases</h2>
          <span class="card-sub">Orders raised against this supplier.</span>
        </div>
        <div class="card-body" style="padding:0;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Number</th><th>Status</th><th>Expected</th>
                <th style="text-align:right;">Total</th><th>Created</th>
              </tr>
            </thead>
            <tbody>
              @if (purchases().length === 0) {
                <tr><td colspan="5" class="empty">No purchase orders yet.</td></tr>
              } @else {
                @for (p of purchases(); track p.id) {
                  <tr>
                    <td><a class="mono" [routerLink]="['/purchase-orders', p.id]">{{ p.number }}</a></td>
                    <td><span class="badge">{{ p.statusName }}</span></td>
                    <td>{{ p.expectedDate || '—' }}</td>
                    <td style="text-align:right;" class="mono">{{ p.grandTotalAmount | number:'1.2-2' }} {{ p.currency }}</td>
                    <td class="muted">{{ p.createdAt | date:'short' }}</td>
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
      &.bad { color: var(--c-danger); }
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
      &.k-bill { background: var(--c-warning-soft); color: var(--c-warning-fg); }
      &.k-pay { background: var(--c-success-soft); color: var(--c-success-fg); }
    }
  `]
})
export class SupplierStatementComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly customersApi = inject(CustomersApi);
  private readonly paymentsApi = inject(PaymentsApi);
  private readonly poApi = inject(PurchaseOrdersApi);
  private readonly notify = inject(NotificationService);

  protected readonly loading = signal(true);
  protected readonly contact = signal<CustomerDto | null>(null);
  protected readonly payable = signal<SupplierPayableDto | null>(null);
  protected readonly payments = signal<ContactPaymentDto[]>([]);
  protected readonly purchases = signal<PurchaseOrderSummaryDto[]>([]);

  protected readonly totalPaid = computed(() =>
    this.payments().reduce((s, p) => s + p.amount, 0));

  /** Open bills only — a settled bill leaves no trace on the payable endpoint. */
  protected readonly totalBilled = computed(() =>
    (this.payable()?.bills ?? []).reduce((s, b) => s + b.amount, 0));

  protected readonly overdueCount = computed(() =>
    (this.payable()?.bills ?? []).filter(b => b.isOverdue).length);

  /**
   * Bills and payments interleaved by date with a carried-forward balance. Built here
   * rather than server-side because both halves are already fetched for the tiles.
   */
  protected readonly ledger = computed<LedgerRow[]>(() => {
    const p = this.payable();
    if (!p) return [];

    const entries: Omit<LedgerRow, 'balance'>[] = [];

    if (p.openingBalance > 0) {
      entries.push({
        date: '', reference: '—', kind: 'Opening',
        detail: 'Balance carried over at set-up',
        charge: p.openingBalance, paid: 0
      });
    }

    for (const b of p.bills) {
      entries.push({
        date: b.billDate,
        reference: b.number,
        kind: 'Bill',
        detail: b.supplierBillReference ? `their #${b.supplierBillReference}` : 'Goods received',
        charge: b.amount,
        paid: 0
      });
    }

    for (const pay of this.payments()) {
      entries.push({
        date: pay.paidOn,
        reference: pay.number,
        kind: 'Payment',
        detail: pay.methodName + (pay.reference ? ` · ${pay.reference}` : ''),
        charge: 0,
        paid: pay.amount
      });
    }

    // Opening first, then by date; undated entries keep their relative order.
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
      payable: this.paymentsApi.supplierPayable(id),
      payments: this.paymentsApi.supplierHistory(id),
      purchases: this.poApi.list({ supplierId: id })
    }).subscribe({
      next: r => {
        this.contact.set(r.contact);
        this.payable.set(r.payable);
        this.payments.set(r.payments);
        this.purchases.set(r.purchases);
        this.loading.set(false);
      },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }
}
