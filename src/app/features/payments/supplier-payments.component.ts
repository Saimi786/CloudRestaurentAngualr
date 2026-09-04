import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PaymentsApi } from '../../core/api/payments.api';
import { userMessage } from '../../core/errors/problem-details.helper';
import {
  ContactPaymentDto, ContactPaymentMethod, PayableBillDto,
  SupplierBalanceRowDto, SupplierPayableDto
} from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

/** What a given payment amount would settle, bill by bill. */
interface AllocationPreview {
  bill: PayableBillDto;
  amount: number;
  settles: boolean;
}

@Component({
  selector: 'app-supplier-payments',
  standalone: true,
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>Pay Suppliers</h1>
        <p class="muted">
          Record one payment against a supplier — it settles their oldest bills first, so a
          part payment simply leaves the rest outstanding.
        </p>
      </div>
      <a class="btn" routerLink="/supplier-bills">Supplier bills →</a>
    </div>

    <div class="pay-layout">
      <!-- ============ LEFT: who we owe ============ -->
      <aside class="who-panel">
        <div class="who-head">
          <h2>We owe</h2>
          <span class="total-owed mono">{{ grandTotal() | number:'1.2-2' }}</span>
        </div>
        <input type="search" class="who-search" placeholder="Search supplier…"
               [ngModel]="search()" (ngModelChange)="search.set($event)" />

        @if (loadingList()) {
          <div class="empty">Loading…</div>
        } @else if (visibleSuppliers().length === 0) {
          <div class="empty">
            @if (search()) {
              No supplier matches "{{ search() }}".
            } @else {
              Nothing outstanding — every supplier bill is paid.
            }
          </div>
        } @else {
          <div class="who-list">
            @for (s of visibleSuppliers(); track s.supplierId) {
              <button type="button" class="who-row"
                      [class.active]="selectedId() === s.supplierId"
                      (click)="select(s.supplierId)">
                <span class="who-name">
                  {{ s.supplierName }}
                  @if (s.overdueBillCount > 0) {
                    <span class="pill pill-danger">{{ s.overdueBillCount }} overdue</span>
                  }
                </span>
                <span class="who-sub muted small">
                  {{ s.openBillCount }} open bill{{ s.openBillCount === 1 ? '' : 's' }}
                  @if (s.openingBalance > 0) { · opening {{ s.openingBalance | number:'1.2-2' }} }
                </span>
                <span class="who-amt mono">{{ s.totalPayable | number:'1.2-2' }}</span>
              </button>
            }
          </div>
        }
      </aside>

      <!-- ============ RIGHT: the payment ============ -->
      <section class="pay-panel">
        @if (payable(); as p) {
          <div class="form-card">
            <div class="card-head">
              <h2>{{ p.supplierName }}</h2>
              <span class="card-sub">Everything still owed to this supplier.</span>
            </div>
            <div class="card-body">
              <div class="costing">
                <div class="cost-tile">
                  <span class="tile-label">Total owed</span>
                  <span class="tile-value">{{ p.totalPayable | number:'1.2-2' }} <em>{{ p.currency }}</em></span>
                </div>
                <div class="cost-tile">
                  <span class="tile-label">Open bills</span>
                  <span class="tile-value">{{ p.billsOutstanding | number:'1.2-2' }}</span>
                  <span class="tile-note">{{ p.bills.length }} bill{{ p.bills.length === 1 ? '' : 's' }}</span>
                </div>
                @if (p.openingBalance > 0) {
                  <div class="cost-tile">
                    <span class="tile-label">Opening balance</span>
                    <span class="tile-value">{{ p.openingBalance | number:'1.2-2' }}</span>
                    <span class="tile-note">carried over, not on a bill</span>
                  </div>
                }
              </div>

              @if (p.bills.length > 0) {
                <div class="bills">
                  <div class="bill-head">
                    <span>Bill</span>
                    <span>Dated</span>
                    <span class="ta-r">Amount</span>
                    <span class="ta-r">Paid</span>
                    <span class="ta-r">Outstanding</span>
                    <span class="ta-r">This payment</span>
                  </div>
                  @for (row of preview(); track row.bill.billId) {
                    <div class="bill-row" [class.settling]="row.amount > 0" [class.overdue]="row.bill.isOverdue">
                      <span class="bill-no">
                        <strong>{{ row.bill.number }}</strong>
                        @if (row.bill.supplierBillReference) {
                          <span class="muted small">their #{{ row.bill.supplierBillReference }}</span>
                        }
                      </span>
                      <span class="muted small">
                        {{ row.bill.billDate }}
                        @if (row.bill.isOverdue) { <span class="pill pill-danger">overdue</span> }
                      </span>
                      <span class="ta-r mono">{{ row.bill.amount | number:'1.2-2' }}</span>
                      <span class="ta-r mono muted">{{ row.bill.paidAmount | number:'1.2-2' }}</span>
                      <span class="ta-r mono">{{ row.bill.outstanding | number:'1.2-2' }}</span>
                      <span class="ta-r mono alloc">
                        @if (row.amount > 0) {
                          {{ row.amount | number:'1.2-2' }}
                          @if (row.settles) { <span class="pill pill-ok">clears</span> }
                        } @else {
                          <span class="muted">—</span>
                        }
                      </span>
                    </div>
                  }
                </div>
              } @else {
                <p class="muted small" style="margin:0;">
                  No open bills. The balance above is the opening figure carried over when this
                  supplier was created; paying it here reduces that.
                </p>
              }
            </div>
          </div>

          <div class="form-card">
            <div class="card-head">
              <h2>Record a payment</h2>
              <span class="card-sub">
                Pay any part of the balance — the rest stays outstanding against the bills.
              </span>
            </div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field">
                  <label>Amount ({{ p.currency }}) *</label>
                  <div class="amount-row">
                    <input type="number" min="0" step="any" class="amount-input"
                           [ngModel]="amount()" (ngModelChange)="amount.set(+$event || 0)"
                           placeholder="0.00" />
                    <button type="button" class="btn btn-sm" (click)="payAll(p)"
                            [disabled]="p.totalPayable <= 0">Full {{ p.totalPayable | number:'1.2-2' }}</button>
                  </div>
                  @if (amount() > p.totalPayable + 0.001) {
                    <div class="field-error">
                      That's more than the {{ p.totalPayable | number:'1.2-2' }} owed.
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
                  <label>Paid on</label>
                  <input type="date" [ngModel]="paidOn()" (ngModelChange)="paidOn.set($event)" />
                  <small>When the money actually left, not when it was keyed in.</small>
                </div>

                <div class="field">
                  <label>Reference</label>
                  <input type="text" [ngModel]="reference()" (ngModelChange)="reference.set($event)"
                         placeholder="Cheque no., transfer ref…" />
                </div>

                <div class="field span-full">
                  <label>Notes</label>
                  <input type="text" [ngModel]="notes()" (ngModelChange)="notes.set($event)"
                         placeholder="Anything worth remembering about this payment" />
                </div>
              </div>

              @if (amount() > 0 && amount() <= p.totalPayable + 0.001) {
                <div class="settle-note">
                  Settles <strong>{{ allocatedTotal() | number:'1.2-2' }}</strong>
                  across {{ touchedBills() }} bill{{ touchedBills() === 1 ? '' : 's' }}.
                  Leaves <strong>{{ p.totalPayable - amount() | number:'1.2-2' }} {{ p.currency }}</strong> owing.
                </div>
              }

              <div class="pay-actions">
                <button type="button" class="btn btn-primary btn-lg"
                        [disabled]="saving() || amount() <= 0 || amount() > p.totalPayable + 0.001"
                        (click)="submit(p)">
                  {{ saving() ? 'Recording…' : 'Record payment' }}
                </button>
              </div>
            </div>
          </div>

          @if (history().length > 0) {
            <div class="form-card">
              <div class="card-head">
                <h2>Payment history</h2>
                <span class="card-sub">What has already been paid to {{ p.supplierName }}.</span>
              </div>
              <div class="card-body" style="padding:0;">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Payment</th>
                      <th>Date</th>
                      <th>Method</th>
                      <th>Reference</th>
                      <th>Applied to</th>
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
                        <td class="muted small">
                          @if (h.allocations.length > 0) {
                            @for (a of h.allocations; track a.billId) {
                              <span class="alloc-chip">{{ a.billNumber }} · {{ a.amount | number:'1.2-2' }}</span>
                            }
                          } @else {
                            opening balance
                          }
                        </td>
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
            <span class="prompt-ico">💸</span>
            <strong>Pick a supplier on the left</strong>
            <span class="muted small">Their open bills and total owed appear here.</span>
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .ta-r { text-align: right; }
    .small { font-size: 0.78rem; }

    .pay-layout {
      display: grid;
      grid-template-columns: minmax(260px, 340px) minmax(0, 1fr);
      gap: 1rem;
      align-items: start;
      @media (max-width: 900px) { grid-template-columns: 1fr; }
    }

    /* ---- who we owe ---- */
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
      &.active {
        background: var(--c-surface-alt);
        border-color: var(--c-primary, #4f46e5);
      }
    }
    .who-name { grid-area: name; font-weight: 500; display: flex; align-items: center; gap: 0.35rem; }
    .who-sub { grid-area: sub; }
    .who-amt { grid-area: amt; align-self: center; font-weight: 700; }

    /* ---- payment panel ---- */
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

    /* ---- bills with live allocation ---- */
    .bills { border: 1px solid var(--c-border); border-radius: var(--radius-md, 8px); overflow: hidden; }
    .bill-head, .bill-row {
      display: grid;
      grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) 6rem 6rem 7rem 8rem;
      gap: 0.5rem; align-items: center;
      padding: 0.5rem 0.7rem;
    }
    .bill-head {
      background: var(--c-surface-alt);
      border-bottom: 1px solid var(--c-border);
      font-size: 0.66rem; font-weight: 700; letter-spacing: 0.06em;
      text-transform: uppercase; color: var(--c-text-muted);
    }
    .bill-row {
      border-bottom: 1px solid var(--c-divider);
      &:last-child { border-bottom: none; }
      &.settling { background: rgba(21, 128, 61, 0.05); }
    }
    .bill-no { display: flex; flex-direction: column; min-width: 0; }
    .alloc { font-weight: 700; }

    .pill {
      display: inline-block; font-size: 0.64rem; font-weight: 700;
      padding: 0.05rem 0.4rem; border-radius: var(--radius-pill, 999px);
      border: 1px solid currentColor;
    }
    .pill-danger { color: var(--c-danger, #b91c1c); }
    .pill-ok { color: var(--c-success, #15803d); margin-left: 0.3rem; }

    /* ---- the form ---- */
    .amount-row { display: flex; gap: 0.4rem; align-items: center; }
    .amount-input {
      flex: 1; min-width: 0;
      font-size: 1.15rem; font-weight: 700;
      font-variant-numeric: tabular-nums;
      text-align: right;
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
    .alloc-chip {
      display: inline-block; margin-right: 0.3rem;
      padding: 0.02rem 0.3rem;
      border: 1px solid var(--c-border); border-radius: 4px;
      background: var(--c-surface-alt);
    }
  `]
})
export class SupplierPaymentsComponent {
  private readonly api = inject(PaymentsApi);
  private readonly notify = inject(NotificationService);
  private readonly route = inject(ActivatedRoute);

  protected readonly suppliers = signal<SupplierBalanceRowDto[]>([]);
  protected readonly loadingList = signal(true);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly payable = signal<SupplierPayableDto | null>(null);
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

  protected readonly visibleSuppliers = computed(() => {
    const q = this.search().trim().toLowerCase();
    if (!q) return this.suppliers();
    return this.suppliers().filter(s => s.supplierName.toLowerCase().includes(q));
  });

  protected readonly grandTotal = computed(() =>
    this.suppliers().reduce((sum, s) => sum + s.totalPayable, 0));

  /**
   * Mirrors the server's oldest-first allocation so the user sees exactly which bills
   * their number will settle before they commit to it.
   */
  protected readonly preview = computed<AllocationPreview[]>(() => {
    const p = this.payable();
    if (!p) return [];
    let left = this.amount();
    return p.bills.map(bill => {
      const take = Math.max(0, Math.min(left, bill.outstanding));
      left -= take;
      return { bill, amount: take, settles: take >= bill.outstanding - 0.0001 && take > 0 };
    });
  });

  protected readonly allocatedTotal = computed(() =>
    this.preview().reduce((sum, r) => sum + r.amount, 0));

  protected readonly touchedBills = computed(() =>
    this.preview().filter(r => r.amount > 0).length);

  constructor() { this.loadList(); }

  private loadList(): void {
    this.loadingList.set(true);
    // Include settled suppliers when we were sent here to pay a specific one — they may
    // have nothing outstanding yet, and an empty screen would look broken.
    const deepLinked = this.route.snapshot.queryParamMap.get('supplierId');
    this.api.supplierBalances(!deepLinked).subscribe({
      next: list => {
        this.suppliers.set(list);
        this.loadingList.set(false);
        if (deepLinked && !this.selectedId()) this.select(deepLinked);
      },
      error: err => { this.loadingList.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected select(supplierId: string): void {
    this.selectedId.set(supplierId);
    this.amount.set(0);
    this.reference.set('');
    this.notes.set('');
    this.api.supplierPayable(supplierId).subscribe({
      next: p => this.payable.set(p),
      error: err => this.notify.error(userMessage(err))
    });
    this.api.supplierHistory(supplierId).subscribe({
      next: h => this.history.set(h),
      error: () => this.history.set([])
    });
  }

  protected payAll(p: SupplierPayableDto): void {
    this.amount.set(Math.round(p.totalPayable * 100) / 100);
  }

  protected submit(p: SupplierPayableDto): void {
    const amount = this.amount();
    if (amount <= 0 || this.saving()) return;

    this.saving.set(true);
    this.api.paySupplier({
      supplierId: p.supplierId,
      amount,
      method: this.method(),
      reference: this.reference().trim() || null,
      paidOn: this.paidOn() || null,
      notes: this.notes().trim() || null,
      // Server allocates oldest-first, which is what the preview above showed.
      allocations: null
    }).subscribe({
      next: payment => {
        this.saving.set(false);
        this.notify.success(
          `${payment.number}: paid ${payment.amount.toFixed(2)} to ${p.supplierName}.`);
        this.amount.set(0);
        this.reference.set('');
        this.notes.set('');
        this.loadList();
        this.select(p.supplierId);
      },
      error: err => {
        this.saving.set(false);
        this.notify.error(userMessage(err));
      }
    });
  }
}
