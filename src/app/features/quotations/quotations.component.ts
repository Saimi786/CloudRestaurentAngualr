import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ActiveLocationService } from '../../core/active-location/active-location.service';
import { BranchesApi } from '../../core/api/branches.api';
import { CustomersApi } from '../../core/api/customers.api';
import { ProductsApi } from '../../core/api/products.api';
import { QuotationsApi } from '../../core/api/quotations.api';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import {
  BranchDto,
  CustomerDto,
  ProductDto,
  QuotationLineInput,
  QuotationStatus,
  QuotationSummaryDto
} from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

interface DraftLine {
  productId: string;
  quantity: number;
  unitPrice: number;
  notes: string;
}

/**
 * Priced offers that haven't become sales yet. A quotation takes no sale number, opens
 * no kitchen ticket and moves no stock; converting it opens a sale on the till at the
 * prices that were quoted.
 */
@Component({
  selector: 'app-quotations',
  standalone: true,
  imports: [FormsModule, DecimalPipe, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>Quotations</h1>
        <p class="muted">Price an order for a customer now; turn it into a sale when they accept.</p>
      </div>
      <div class="actions">
        <select [(ngModel)]="statusFilter" (ngModelChange)="reload()">
          <option value="">Any status</option>
          <option value="0">Open</option>
          <option value="1">Converted</option>
          <option value="2">Cancelled</option>
        </select>
        <select [(ngModel)]="branchFilter" (ngModelChange)="reload()">
          <option value="">All locations</option>
          @for (b of branches(); track b.id) {
            <option [value]="b.id">{{ b.name }}</option>
          }
        </select>
        @if (canWrite()) {
          <button type="button" class="btn primary" (click)="toggleForm()">
            {{ showForm() ? 'Close' : '+ New quotation' }}
          </button>
        }
      </div>
    </div>

    @if (showForm()) {
      <section class="panel form-card">
        <h2>{{ editingId() ? 'Edit ' + editingNumber() : 'New quotation' }}</h2>

        <div class="form">
          <label class="field">
            <span>Location</span>
            <!-- Fixed once saved: the number and the prices both belong to the branch. -->
            <select [ngModel]="draftBranchId" (ngModelChange)="onDraftBranchChange($event)" [disabled]="!!editingId()">
              @for (b of branches(); track b.id) {
                <option [value]="b.id">{{ b.name }}</option>
              }
            </select>
          </label>

          <label class="field">
            <span>Customer <em class="opt">optional</em></span>
            <select [(ngModel)]="draftCustomerId">
              <option value="">Walk-in / not yet known</option>
              @for (c of customers(); track c.id) {
                <option [value]="c.id">{{ c.fullName }}</option>
              }
            </select>
          </label>

          <label class="field">
            <span>Valid until <em class="opt">optional</em></span>
            <input type="date" [(ngModel)]="draftValidUntil" />
          </label>

          <label class="field">
            <span>Notes <em class="opt">optional</em></span>
            <input [(ngModel)]="draftNotes" placeholder="e.g. delivery on the 14th, 50% deposit" maxlength="2000" />
          </label>
        </div>

        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:36%">Product</th>
                <th style="width:12%; text-align:right;">Quantity</th>
                <th style="width:16%; text-align:right;">Unit price</th>
                <th style="width:20%">Line note</th>
                <th style="width:14%; text-align:right;">Line total</th>
                <th style="width:2%"></th>
              </tr>
            </thead>
            <tbody>
              @for (line of lines(); track $index) {
                <tr>
                  <td>
                    <select [ngModel]="line.productId" (ngModelChange)="setProduct($index, $event)">
                      <option value="">Choose a product…</option>
                      @for (p of sellable(); track p.id) {
                        <option [value]="p.id">{{ p.name }}</option>
                      }
                    </select>
                  </td>
                  <td>
                    <input type="number" min="0" step="any" style="text-align:right;"
                           [ngModel]="line.quantity"
                           (ngModelChange)="patch($index, { quantity: +$event })" />
                  </td>
                  <td>
                    <input type="number" min="0" step="any" style="text-align:right;"
                           [ngModel]="line.unitPrice"
                           (ngModelChange)="patch($index, { unitPrice: +$event })" />
                  </td>
                  <td>
                    <input [ngModel]="line.notes" maxlength="500"
                           (ngModelChange)="patch($index, { notes: $event })" />
                  </td>
                  <td style="text-align:right;">
                    <strong>{{ line.quantity * line.unitPrice | number:'1.2-2' }}</strong>
                  </td>
                  <td>
                    @if (lines().length > 1) {
                      <button type="button" class="link danger" (click)="removeLine($index)">✕</button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="form-foot">
          <button type="button" class="btn" (click)="addLine()">+ Add line</button>
          <label class="discount">
            <span class="muted">Discount</span>
            <input type="number" min="0" step="any" [(ngModel)]="draftDiscount" />
          </label>
          <div class="total">
            <span class="muted">Before tax</span>
            <strong>{{ draftTotal() | number:'1.2-2' }}</strong>
          </div>
          <button type="button" class="btn primary" [disabled]="!canSave() || saving()" (click)="save()">
            {{ saving() ? 'Saving…' : (editingId() ? 'Save changes' : 'Save quotation') }}
          </button>
        </div>

        <p class="muted small">
          Tax is added per product when the quotation is saved, the same way it is on a sale.
          Nothing is reserved: stock is only checked when the quotation is converted.
        </p>
      </section>
    }

    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Number</th>
            <th>Created</th>
            <th>Customer</th>
            <th>Location</th>
            <th>Valid until</th>
            <th>Status</th>
            <th style="text-align:right;">Lines</th>
            <th style="text-align:right;">Total</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          @if (loading()) {
            <tr><td colspan="9" class="empty">Loading…</td></tr>
          } @else if (rows().length === 0) {
            <tr><td colspan="9" class="empty">No quotations yet.</td></tr>
          } @else {
            @for (r of rows(); track r.id) {
              <tr>
                <td class="mono">{{ r.number }}</td>
                <td>{{ r.createdAt | date:'mediumDate' }}</td>
                <td>{{ r.customerName || '—' }}</td>
                <td>{{ r.branchName }}</td>
                <td>{{ r.validUntil || '—' }}</td>
                <td>
                  @if (r.isExpired) {
                    <span class="badge expired">Expired</span>
                  } @else {
                    <span class="badge" [class.open]="r.status === 0" [class.done]="r.status === 1"
                          [class.off]="r.status === 2">{{ r.statusName }}</span>
                  }
                </td>
                <td style="text-align:right;">{{ r.lineCount }}</td>
                <td style="text-align:right;">
                  <strong>{{ r.currency }} {{ r.grandTotalAmount | number:'1.2-2' }}</strong>
                </td>
                <td class="row-actions">
                  @if (r.status === 0 && canWrite()) {
                    <button type="button" class="link" (click)="edit(r)">Edit</button>
                    <button type="button" class="link" [disabled]="busyId() === r.id || r.isExpired"
                            [title]="r.isExpired ? 'Extend the validity date first' : 'Open as a sale on the till'"
                            (click)="convert(r)">Convert to sale</button>
                    <button type="button" class="link danger" [disabled]="busyId() === r.id"
                            (click)="cancel(r)">Cancel</button>
                  } @else if (r.convertedOrderId) {
                    <button type="button" class="link" (click)="openSale(r.convertedOrderId)">View sale</button>
                  }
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
    .small { font-size: 0.78rem; margin-top: 0.6rem; }
    .opt { font-style: normal; font-weight: 400; color: var(--c-text-muted); font-size: 0.75rem; }

    .form-card { margin-bottom: 1.25rem; }
    .form-foot {
      display: flex; align-items: center; gap: 1rem;
      margin-top: 0.85rem; padding-top: 0.85rem;
      border-top: 1px solid var(--c-border);
    }
    .discount {
      margin-left: auto; display: flex; align-items: center; gap: 0.5rem;
      input { width: 7rem; text-align: right; }
    }
    .total {
      display: flex; align-items: baseline; gap: 0.6rem;
      strong { font-size: 1.25rem; font-variant-numeric: tabular-nums; }
    }
    .link {
      background: none; border: 0; cursor: pointer; padding: 0;
      color: var(--c-primary); font-size: 0.85rem;
      &:disabled { color: var(--c-text-subtle); cursor: not-allowed; }
    }
    .link.danger { color: var(--c-danger); }
    .row-actions { display: flex; gap: 0.75rem; justify-content: flex-end; white-space: nowrap; }

    .badge {
      padding: 0.15rem 0.55rem; border-radius: var(--radius-pill);
      font-size: 0.72rem; font-weight: 700;
      background: #e5e7eb; color: #374151;
    }
    .badge.open { background: #dbeafe; color: #1d4ed8; }
    .badge.done { background: #dcfce7; color: #15803d; }
    .badge.off { background: #f3f4f6; color: #6b7280; }
    .badge.expired { background: #fef3c7; color: #92400e; }
  `]
})
export class QuotationsComponent {
  private readonly api = inject(QuotationsApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly customersApi = inject(CustomersApi);
  private readonly productsApi = inject(ProductsApi);
  private readonly location = inject(ActiveLocationService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly rows = signal<QuotationSummaryDto[]>([]);
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly customers = signal<CustomerDto[]>([]);
  protected readonly products = signal<ProductDto[]>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly showForm = signal(false);
  protected readonly busyId = signal<string | null>(null);

  /** Set while an existing quotation is in the form; null when writing a new one. */
  protected readonly editingId = signal<string | null>(null);
  protected readonly editingNumber = signal('');

  /** Only things that are actually sold belong on a quotation — not raw ingredients. */
  protected readonly sellable = computed(() =>
    this.products().filter(p => p.isActive && p.isSold));

  protected readonly lines = signal<DraftLine[]>([this.blankLine()]);
  protected readonly draftTotal = computed(() =>
    this.lines().reduce((sum, l) => sum + (l.quantity || 0) * (l.unitPrice || 0), 0));

  protected branchFilter = this.location.currentId() ?? '';
  protected statusFilter = '';
  protected draftBranchId = this.location.currentId() ?? '';
  protected draftCustomerId = '';
  protected draftValidUntil = '';
  protected draftNotes = '';
  protected draftDiscount = 0;

  constructor() {
    this.branchesApi.list().subscribe({
      next: list => {
        this.branches.set(list);
        if (!this.draftBranchId && list.length) this.draftBranchId = list[0].id;
        this.loadProducts();
      },
      error: () => this.branches.set([])
    });
    this.customersApi.list().subscribe({
      next: l => this.customers.set(l), error: () => this.customers.set([])
    });
    this.reload();
  }

  protected canWrite(): boolean {
    return this.auth.hasRole('TenantAdmin') || this.auth.hasRole('BranchManager')
        || this.auth.hasRole('Cashier');
  }

  protected reload(): void {
    this.loading.set(true);
    this.api.list({
      branchId: this.branchFilter || undefined,
      status: this.statusFilter === '' ? undefined : Number(this.statusFilter) as QuotationStatus
    }).subscribe({
      next: list => { this.rows.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  /** Prices are per branch, so the product list is fetched for the quotation's branch. */
  private loadProducts(): void {
    this.productsApi.list({ branchId: this.draftBranchId || undefined }).subscribe({
      next: l => this.products.set(l), error: () => this.products.set([])
    });
  }

  protected onDraftBranchChange(branchId: string): void {
    this.draftBranchId = branchId;
    this.loadProducts();
  }

  protected toggleForm(): void {
    this.showForm.update(v => !v);
    if (this.showForm()) this.resetDraft();
  }

  protected edit(row: QuotationSummaryDto): void {
    this.api.get(row.id).subscribe({
      next: q => {
        this.editingId.set(q.id);
        this.editingNumber.set(q.number);
        this.draftBranchId = q.branchId;
        this.draftCustomerId = q.customerId ?? '';
        this.draftValidUntil = q.validUntil ?? '';
        this.draftNotes = q.notes ?? '';
        this.draftDiscount = q.discountAmount;
        this.lines.set(q.lines.map(l => ({
          productId: l.productId, quantity: l.quantity,
          unitPrice: l.unitPrice, notes: l.notes ?? ''
        })));
        this.loadProducts();
        this.showForm.set(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  protected setProduct(index: number, productId: string): void {
    const product = this.products().find(p => p.id === productId);
    this.patch(index, {
      productId,
      // Start from today's price at this branch; the user then types the offer over it.
      unitPrice: product?.effectivePriceAmount ?? product?.basePriceAmount ?? 0,
      quantity: this.lines()[index].quantity || 1
    });
  }

  protected patch(index: number, changes: Partial<DraftLine>): void {
    this.lines.update(list => list.map((l, i) => i === index ? { ...l, ...changes } : l));
  }

  protected addLine(): void {
    this.lines.update(list => [...list, this.blankLine()]);
  }

  protected removeLine(index: number): void {
    this.lines.update(list => list.filter((_, i) => i !== index));
  }

  protected canSave(): boolean {
    return !!this.draftBranchId && this.validLines().length > 0;
  }

  protected save(): void {
    if (!this.canSave()) return;
    const body = {
      customerId: this.draftCustomerId || null,
      validUntil: this.draftValidUntil || null,
      notes: this.draftNotes.trim() || null,
      discountAmount: Number(this.draftDiscount) || 0,
      lines: this.validLines()
    };
    const id = this.editingId();
    this.saving.set(true);
    (id ? this.api.update(id, body) : this.api.create(this.draftBranchId, body)).subscribe({
      next: saved => {
        this.saving.set(false);
        this.showForm.set(false);
        this.notify.success(
          `${saved.number} ${id ? 'updated' : 'saved'} — ${saved.currency} ${saved.grandTotalAmount.toFixed(2)} including tax.`);
        this.resetDraft();
        this.reload();
      },
      error: err => { this.saving.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected convert(row: QuotationSummaryDto): void {
    if (!confirm(`Convert ${row.number} into a sale? It opens on the till, ready to be paid.`)) return;
    this.busyId.set(row.id);
    this.api.convert(row.id).subscribe({
      next: result => {
        this.busyId.set(null);
        this.notify.success(`${row.number} is now sale ${result.orderNumber ?? ''}.`);
        this.openSale(result.orderId);
      },
      error: err => { this.busyId.set(null); this.notify.error(userMessage(err)); }
    });
  }

  protected cancel(row: QuotationSummaryDto): void {
    if (!confirm(`Cancel ${row.number}? It can't be reopened.`)) return;
    this.busyId.set(row.id);
    this.api.cancel(row.id).subscribe({
      next: () => { this.busyId.set(null); this.notify.info(`${row.number} cancelled.`); this.reload(); },
      error: err => { this.busyId.set(null); this.notify.error(userMessage(err)); }
    });
  }

  /** The till knows how to show any ticket — open to be paid, or closed to be reprinted. */
  protected openSale(orderId: string): void {
    this.router.navigate(['/pos'], { queryParams: { order: orderId } });
  }

  private validLines(): QuotationLineInput[] {
    return this.lines()
      .filter(l => l.productId && l.quantity > 0)
      .map(l => ({
        productId: l.productId,
        quantity: l.quantity,
        unitPrice: l.unitPrice >= 0 ? l.unitPrice : 0,
        notes: l.notes.trim() || null
      }));
  }

  private resetDraft(): void {
    this.editingId.set(null);
    this.editingNumber.set('');
    this.lines.set([this.blankLine()]);
    this.draftCustomerId = '';
    this.draftValidUntil = '';
    this.draftNotes = '';
    this.draftDiscount = 0;
    const branch = this.location.currentId() ?? this.branches()[0]?.id ?? '';
    if (branch !== this.draftBranchId) {
      this.draftBranchId = branch;
      this.loadProducts();
    }
  }

  private blankLine(): DraftLine {
    return { productId: '', quantity: 1, unitPrice: 0, notes: '' };
  }
}
