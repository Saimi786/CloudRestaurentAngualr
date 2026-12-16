import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { CustomersApi } from '../../core/api/customers.api';
import { PaymentsApi } from '../../core/api/payments.api';
import { PurchaseOrdersApi } from '../../core/api/purchase-orders.api';
import { userMessage } from '../../core/errors/problem-details.helper';
import {
  CustomerDto, PurchaseOrderSummaryDto, SupplierPayableDto, SupplierStatementDto
} from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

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
          <span class="tile-label">{{ (payable()?.totalPayable ?? 0) < 0 ? 'They owe us' : 'Currently owed' }}</span>
          <span class="tile-value">
            {{ owed() | number:'1.2-2' }} <em>{{ payable()?.currency }}</em>
          </span>
          <span class="tile-note">across {{ payable()?.bills?.length ?? 0 }} open bill{{ (payable()?.bills?.length ?? 0) === 1 ? '' : 's' }}</span>
        </div>
        <div class="cost-tile">
          <span class="tile-label">Billed all time</span>
          <span class="tile-value">{{ statement()?.totalBilled | number:'1.2-2' }}</span>
        </div>
        <div class="cost-tile">
          <span class="tile-label">Paid all time</span>
          <span class="tile-value">{{ statement()?.totalPaid | number:'1.2-2' }}</span>
          @if (statement()?.totalReturned) {
            <span class="tile-note">plus {{ statement()?.totalReturned | number:'1.2-2' }} of goods sent back</span>
          }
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
                @if (!statement()?.rows?.length) {
                  <tr><td colspan="6" class="empty">Nothing bought from this supplier yet.</td></tr>
                } @else {
                  @for (r of statement()?.rows; track $index) {
                    <tr>
                      <td>{{ r.date || '—' }}</td>
                      <td class="mono">{{ r.reference }}</td>
                      <td>
                        <span class="kind" [class.k-bill]="r.kind === 'Bill'"
                              [class.k-pay]="r.kind === 'Payment' || r.kind === 'Return'">{{ r.kind }}</span>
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
  protected readonly statement = signal<SupplierStatementDto | null>(null);
  protected readonly owed = computed(() => Math.abs(this.payable()?.totalPayable ?? 0));
  protected readonly purchases = signal<PurchaseOrderSummaryDto[]>([]);

  protected readonly overdueCount = computed(() =>
    (this.payable()?.bills ?? []).filter(b => b.isOverdue).length);

  constructor() {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) { this.loading.set(false); return; }

    forkJoin({
      contact: this.customersApi.get(id),
      payable: this.paymentsApi.supplierPayable(id),
      statement: this.paymentsApi.supplierStatement(id),
      purchases: this.poApi.list({ supplierId: id })
    }).subscribe({
      next: r => {
        this.contact.set(r.contact);
        this.payable.set(r.payable);
        this.statement.set(r.statement);
        this.purchases.set(r.purchases);
        this.loading.set(false);
      },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }
}
