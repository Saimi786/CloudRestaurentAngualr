import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PaymentsApi } from '../../core/api/payments.api';
import { userMessage } from '../../core/errors/problem-details.helper';
import {
  ContactPaymentDto, ContactPaymentMethod,
  CustomerBalanceRowDto, CustomerReceivableDto
} from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

@Component({
  selector: 'app-customer-payments',
  standalone: true,
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>Customer Receipts</h1>
        <p class="muted">
          Record money collected from a customer against their running balance, without
          opening each document.
        </p>
      </div>
      <a class="btn" routerLink="/customers">Customers →</a>
    </div>

    <div class="pay-layout">
      <!-- ============ LEFT: who owes us ============ -->
      <aside class="who-panel">
        <div class="who-head">
          <h2>Owed to us</h2>
          <span class="total-owed mono">{{ grandTotal() | number:'1.2-2' }}</span>
        </div>
        <input type="search" class="who-search" placeholder="Search customer…"
               [ngModel]="search()" (ngModelChange)="search.set($event)" />

        @if (loadingList()) {
          <div class="empty">Loading…</div>
        } @else if (visibleCustomers().length === 0) {
          <div class="empty">
            @if (search()) {
              No customer matches "{{ search() }}".
            } @else {
              Nobody owes anything. Balances appear here when a customer is created with an
              opening balance, or once selling on account is switched on.
            }
          </div>
        } @else {
          <div class="who-list">
            @for (c of visibleCustomers(); track c.customerId) {
              <button type="button" class="who-row"
                      [class.active]="selectedId() === c.customerId"
                      (click)="select(c.customerId)">
                <span class="who-name">{{ c.customerName }}</span>
                <span class="who-sub muted small">
                  {{ c.phone || 'no phone' }}
                  @if (c.received > 0) { · {{ c.received | number:'1.2-2' }} paid so far }
                </span>
                <span class="who-amt mono">{{ c.totalReceivable | number:'1.2-2' }}</span>
              </button>
            }
          </div>
        }
      </aside>

      <!-- ============ RIGHT: the receipt ============ -->
      <section class="pay-panel">
        @if (receivable(); as r) {
          <div class="form-card">
            <div class="card-head">
              <h2>{{ r.customerName }}</h2>
              <span class="card-sub">{{ r.phone || 'No phone on file' }}</span>
            </div>
            <div class="card-body">
              <div class="costing">
                <div class="cost-tile">
                  <span class="tile-label">Still owed</span>
                  <span class="tile-value">{{ r.totalReceivable | number:'1.2-2' }} <em>{{ r.currency }}</em></span>
                </div>
                <div class="cost-tile">
                  <span class="tile-label">Opening balance</span>
                  <span class="tile-value">{{ r.openingBalance | number:'1.2-2' }}</span>
                  <span class="tile-note">what they owed at set-up</span>
                </div>
                <div class="cost-tile">
                  <span class="tile-label">Collected</span>
                  <span class="tile-value">{{ r.received | number:'1.2-2' }}</span>
                  <span class="tile-note">across {{ history().length }} receipt{{ history().length === 1 ? '' : 's' }}</span>
                </div>
                @if (r.creditLimit !== null) {
                  <div class="cost-tile">
                    <span class="tile-label">Credit limit</span>
                    <span class="tile-value">{{ r.creditLimit | number:'1.2-2' }}</span>
                  </div>
                }
              </div>
            </div>
          </div>

          <div class="form-card">
            <div class="card-head">
              <h2>Record a receipt</h2>
              <span class="card-sub">Part payments are fine — the rest stays on their balance.</span>
            </div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field">
                  <label>Amount ({{ r.currency }}) *</label>
                  <div class="amount-row">
                    <input type="number" min="0" step="any" class="amount-input"
                           [ngModel]="amount()" (ngModelChange)="amount.set(+$event || 0)"
                           placeholder="0.00" />
                    <button type="button" class="btn btn-sm" (click)="payAll(r)"
                            [disabled]="r.totalReceivable <= 0">
                      Full {{ r.totalReceivable | number:'1.2-2' }}
                    </button>
                  </div>
                  @if (amount() > r.totalReceivable + 0.001) {
                    <div class="field-error">
                      That's more than the {{ r.totalReceivable | number:'1.2-2' }} they owe.
                    </div>
                  }
                </div>

                <div class="field">
                  <label>Method</label>
                  <div class="method-row">
                    @for (m of methods; track m.value) {
                      <button type="button" class="method-chip"
                              [class.active]="method() === m.value"
                              (click)="method.set(m.value)">{{ m.icon }} {{ m.label }}</button>
                    }
                  </div>
                </div>

                <div class="field">
                  <label>Received on</label>
                  <input type="date" [ngModel]="paidOn()" (ngModelChange)="paidOn.set($event)" />
                </div>

                <div class="field">
                  <label>Reference</label>
                  <input type="text" [ngModel]="reference()" (ngModelChange)="reference.set($event)"
                         placeholder="Receipt book no., transfer ref…" />
                </div>

                <div class="field span-full">
                  <label>Notes</label>
                  <input type="text" [ngModel]="notes()" (ngModelChange)="notes.set($event)" />
                </div>
              </div>

              @if (amount() > 0 && amount() <= r.totalReceivable + 0.001) {
                <div class="settle-note">
                  Leaves <strong>{{ r.totalReceivable - amount() | number:'1.2-2' }} {{ r.currency }}</strong>
                  on {{ r.customerName }}'s balance.
                </div>
              }

              <div class="pay-actions">
                <button type="button" class="btn btn-primary btn-lg"
                        [disabled]="saving() || amount() <= 0 || amount() > r.totalReceivable + 0.001"
                        (click)="submit(r)">
                  {{ saving() ? 'Recording…' : 'Record receipt' }}
                </button>
              </div>
            </div>
          </div>

          @if (history().length > 0) {
            <div class="form-card">
              <div class="card-head">
                <h2>Receipt history</h2>
              </div>
              <div class="card-body" style="padding:0;">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Receipt</th>
                      <th>Date</th>
                      <th>Method</th>
                      <th>Reference</th>
                      <th style="text-align:right;">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (h of history(); track h.id) {
                      <tr>
                        <td class="mono">{{ h.number }}</td>
                        <td>{{ h.paidOn }}</td>
                        <td>{{ h.methodName }}</td>
                        <td class="muted">{{ h.reference || '—' }}</td>
                        <td style="text-align:right;" class="mono">
                          {{ h.amount | number:'1.2-2' }} {{ h.currency }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          }
        } @else {
          <div class="pick-prompt">
            <span class="prompt-ico">🧾</span>
            <strong>Pick a customer on the left</strong>
            <span class="muted small">Their balance and receipt history appear here.</span>
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .small { font-size: 0.78rem; }

    .pay-layout {
      display: grid;
      grid-template-columns: minmax(260px, 340px) minmax(0, 1fr);
      gap: 1rem;
      align-items: start;
      @media (max-width: 900px) { grid-template-columns: 1fr; }
    }

    .who-panel {
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-lg, 12px);
      padding: 0.9rem;
      position: sticky; top: 0.5rem;
      display: flex; flex-direction: column; gap: 0.6rem;
      max-height: calc(100vh - 6rem);
    }
    .who-head {
      display: flex; align-items: baseline; justify-content: space-between;
      h2 { margin: 0; font-size: 0.95rem; }
    }
    .total-owed { font-size: 1.05rem; font-weight: 700; }
    .who-search { width: 100%; }
    .who-list { overflow-y: auto; display: flex; flex-direction: column; gap: 0.25rem; }
    .who-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas: "name amt" "sub amt";
      gap: 0 0.5rem;
      text-align: left; width: 100%;
      padding: 0.5rem 0.6rem;
      border: 1px solid transparent;
      border-radius: var(--radius-md, 8px);
      background: none; cursor: pointer;
      &:hover { background: var(--c-surface-alt); }
      &.active { background: var(--c-surface-alt); border-color: var(--c-primary, #4f46e5); }
    }
    .who-name { grid-area: name; font-weight: 500; }
    .who-sub { grid-area: sub; }
    .who-amt { grid-area: amt; align-self: center; font-weight: 700; }

    .pay-panel { display: flex; flex-direction: column; gap: 1rem; }
    .pick-prompt {
      display: flex; flex-direction: column; align-items: center; gap: 0.25rem;
      padding: 3rem 1rem;
      border: 1px dashed var(--c-border);
      border-radius: var(--radius-lg, 12px);
      background: var(--c-surface-alt);
      .prompt-ico { font-size: 1.8rem; }
    }

    .costing {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 0.75rem;
    }
    .cost-tile {
      display: flex; flex-direction: column; gap: 0.1rem;
      padding: 0.7rem 0.85rem;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md, 8px);
      background: var(--c-surface-alt);
    }
    .tile-label {
      font-size: 0.66rem; font-weight: 700; letter-spacing: 0.08em;
      text-transform: uppercase; color: var(--c-text-muted);
    }
    .tile-value {
      font-size: 1.32rem; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2;
      em { font-style: normal; font-size: 0.72rem; font-weight: 500; color: var(--c-text-muted); }
    }
    .tile-note { font-size: 0.72rem; color: var(--c-text-muted); }

    .amount-row { display: flex; gap: 0.4rem; align-items: center; }
    .amount-input {
      flex: 1; min-width: 0;
      font-size: 1.15rem; font-weight: 700;
      font-variant-numeric: tabular-nums; text-align: right;
    }
    .method-row { display: flex; gap: 0.3rem; flex-wrap: wrap; }
    .method-chip {
      padding: 0.4rem 0.6rem;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-pill, 999px);
      background: var(--c-surface); cursor: pointer;
      font-size: 0.8rem;
      &.active {
        border-color: var(--c-primary, #4f46e5);
        color: var(--c-primary, #4f46e5);
        background: var(--c-surface-alt);
        font-weight: 600;
      }
    }
    .settle-note {
      padding: 0.6rem 0.8rem;
      border-radius: var(--radius-md, 8px);
      background: var(--c-surface-alt);
      border: 1px solid var(--c-border);
      font-size: 0.83rem;
    }
    .pay-actions { display: flex; justify-content: flex-end; }
  `]
})
export class CustomerPaymentsComponent {
  private readonly api = inject(PaymentsApi);
  private readonly notify = inject(NotificationService);
  private readonly route = inject(ActivatedRoute);

  protected readonly customers = signal<CustomerBalanceRowDto[]>([]);
  protected readonly loadingList = signal(true);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly receivable = signal<CustomerReceivableDto | null>(null);
  protected readonly history = signal<ContactPaymentDto[]>([]);
  protected readonly saving = signal(false);
  protected readonly search = signal('');

  protected readonly amount = signal(0);
  protected readonly method = signal<ContactPaymentMethod>(ContactPaymentMethod.Cash);
  protected readonly reference = signal('');
  protected readonly notes = signal('');
  protected readonly paidOn = signal(new Date().toISOString().slice(0, 10));

  protected readonly methods = [
    { value: ContactPaymentMethod.Cash, label: 'Cash', icon: '💵' },
    { value: ContactPaymentMethod.BankTransfer, label: 'Transfer', icon: '🏦' },
    { value: ContactPaymentMethod.Cheque, label: 'Cheque', icon: '📝' },
    { value: ContactPaymentMethod.Card, label: 'Card', icon: '💳' },
    { value: ContactPaymentMethod.Wallet, label: 'Wallet', icon: '📱' }
  ];

  protected readonly visibleCustomers = computed(() => {
    const q = this.search().trim().toLowerCase();
    if (!q) return this.customers();
    return this.customers().filter(c =>
      c.customerName.toLowerCase().includes(q) || (c.phone ?? '').includes(q));
  });

  protected readonly grandTotal = computed(() =>
    this.customers().reduce((sum, c) => sum + c.totalReceivable, 0));

  constructor() { this.loadList(); }

  private loadList(): void {
    this.loadingList.set(true);
    // Include settled customers when sent here to collect from a specific one — they may
    // owe nothing yet, and an empty screen would look broken.
    const deepLinked = this.route.snapshot.queryParamMap.get('customerId');
    this.api.customerBalances(!deepLinked).subscribe({
      next: list => {
        this.customers.set(list);
        this.loadingList.set(false);
        if (deepLinked && !this.selectedId()) this.select(deepLinked);
      },
      error: err => { this.loadingList.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected select(customerId: string): void {
    this.selectedId.set(customerId);
    this.amount.set(0);
    this.reference.set('');
    this.notes.set('');
    this.api.customerReceivable(customerId).subscribe({
      next: r => this.receivable.set(r),
      error: err => this.notify.error(userMessage(err))
    });
    this.api.customerHistory(customerId).subscribe({
      next: h => this.history.set(h),
      error: () => this.history.set([])
    });
  }

  protected payAll(r: CustomerReceivableDto): void {
    this.amount.set(Math.round(r.totalReceivable * 100) / 100);
  }

  protected submit(r: CustomerReceivableDto): void {
    const amount = this.amount();
    if (amount <= 0 || this.saving()) return;

    this.saving.set(true);
    this.api.receiveFromCustomer({
      customerId: r.customerId,
      amount,
      method: this.method(),
      reference: this.reference().trim() || null,
      paidOn: this.paidOn() || null,
      notes: this.notes().trim() || null
    }).subscribe({
      next: payment => {
        this.saving.set(false);
        this.notify.success(
          `${payment.number}: received ${payment.amount.toFixed(2)} from ${r.customerName}.`);
        this.amount.set(0);
        this.reference.set('');
        this.notes.set('');
        this.loadList();
        this.select(r.customerId);
      },
      error: err => {
        this.saving.set(false);
        this.notify.error(userMessage(err));
      }
    });
  }
}
