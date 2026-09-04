import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActiveLocationService } from '../../core/active-location/active-location.service';
import { BranchesApi } from '../../core/api/branches.api';
import { ProductsApi } from '../../core/api/products.api';
import { PurchaseReturnsApi } from '../../core/api/purchase-returns.api';
import { CustomersApi } from '../../core/api/customers.api';
import { UnitsApi } from '../../core/api/units.api';
import { userMessage } from '../../core/errors/problem-details.helper';
import {
  BranchDto,
  ContactType,
  CustomerDto,
  ProductDto,
  PurchaseReturnLineInput,
  PurchaseReturnListItemDto,
  UnitDto
} from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

interface DraftLine {
  productId: string;
  unitId: string;
  quantity: number;
  unitCost: number;
}

/**
 * Sending goods back to a supplier. The mirror image of receiving them: stock leaves the
 * branch and the value comes off what we owe, settled as credit against their open bills
 * rather than as cash, because nothing left the till.
 */
@Component({
  selector: 'app-purchase-returns',
  standalone: true,
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="page-header">
      <div>
        <h1>Purchase returns</h1>
        <p class="muted">Goods sent back to a supplier — short-dated, damaged, or wrong item.</p>
      </div>
      <div class="actions">
        <select [(ngModel)]="branchFilter" (ngModelChange)="reload()">
          <option value="">All locations</option>
          @for (b of branches(); track b.id) {
            <option [value]="b.id">{{ b.name }}</option>
          }
        </select>
        <button type="button" class="btn primary" (click)="toggleForm()">
          {{ showForm() ? 'Close' : '+ New return' }}
        </button>
      </div>
    </div>

    @if (showForm()) {
      <section class="panel form-card">
        <h2>New return</h2>

        <div class="form">
          <label class="field">
            <span>Location</span>
            <select [(ngModel)]="draftBranchId">
              @for (b of branches(); track b.id) {
                <option [value]="b.id">{{ b.name }}</option>
              }
            </select>
          </label>

          <label class="field">
            <span>Supplier</span>
            <select [(ngModel)]="draftSupplierId">
              <option value="">Choose a supplier…</option>
              @for (s of suppliers(); track s.id) {
                <option [value]="s.id">{{ s.supplierBusinessName || s.fullName }}</option>
              }
            </select>
          </label>

          <label class="field">
            <span>Their credit note / RMA <em class="opt">optional</em></span>
            <input [(ngModel)]="draftReference" placeholder="e.g. CN-4471" maxlength="100" />
          </label>

          <label class="field">
            <span>Reason <em class="opt">optional</em></span>
            <input [(ngModel)]="draftReason" placeholder="e.g. damaged in transit" maxlength="1000" />
          </label>
        </div>

        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:38%">Product</th>
                <th style="width:16%">Unit</th>
                <th class="num" style="width:14%; text-align:right;">Quantity</th>
                <th class="num" style="width:16%; text-align:right;">Unit cost</th>
                <th class="num" style="width:14%; text-align:right;">Line total</th>
                <th style="width:2%"></th>
              </tr>
            </thead>
            <tbody>
              @for (line of lines(); track $index) {
                <tr>
                  <td>
                    <select [ngModel]="line.productId" (ngModelChange)="setProduct($index, $event)">
                      <option value="">Choose a product…</option>
                      @for (p of trackedProducts(); track p.id) {
                        <option [value]="p.id">{{ p.name }}</option>
                      }
                    </select>
                  </td>
                  <td>
                    <select [ngModel]="line.unitId" (ngModelChange)="patch($index, { unitId: $event })">
                      @for (u of unitsFor(line.productId); track u.id) {
                        <option [value]="u.id">{{ u.code }}</option>
                      }
                    </select>
                  </td>
                  <td class="num">
                    <input type="number" min="0" step="any" style="text-align:right;"
                           [ngModel]="line.quantity"
                           (ngModelChange)="patch($index, { quantity: +$event })" />
                  </td>
                  <td class="num">
                    <input type="number" min="0" step="any" style="text-align:right;"
                           [ngModel]="line.unitCost"
                           (ngModelChange)="patch($index, { unitCost: +$event })" />
                  </td>
                  <td class="num" style="text-align:right;">
                    <strong>{{ line.quantity * line.unitCost | number:'1.2-2' }}</strong>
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
          <div class="total">
            <span class="muted">Credit to claim</span>
            <strong>{{ draftTotal() | number:'1.2-2' }}</strong>
          </div>
          <button type="button" class="btn primary" [disabled]="!canSave() || saving()" (click)="save()">
            {{ saving() ? 'Recording…' : 'Record return' }}
          </button>
        </div>

        <p class="muted small">
          Stock leaves this location and the value is credited against the supplier's oldest
          open bills. Anything the open bills can't absorb stays as credit on the return.
        </p>
      </section>
    }

    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Number</th>
            <th>Date</th>
            <th>Supplier</th>
            <th>Location</th>
            <th>Reference</th>
            <th class="num" style="text-align:right;">Lines</th>
            <th class="num" style="text-align:right;">Value</th>
            <th class="num" style="text-align:right;">Unapplied</th>
          </tr>
        </thead>
        <tbody>
          @if (loading()) {
            <tr><td colspan="8" class="empty">Loading…</td></tr>
          } @else if (rows().length === 0) {
            <tr><td colspan="8" class="empty">Nothing has gone back to a supplier yet.</td></tr>
          } @else {
            @for (r of rows(); track r.id) {
              <tr>
                <td class="mono">{{ r.number }}</td>
                <td>{{ r.returnedOn }}</td>
                <td>{{ r.supplierName }}</td>
                <td>{{ r.branchName }}</td>
                <td class="mono">{{ r.reference || '—' }}</td>
                <td class="num" style="text-align:right;">{{ r.lineCount }}</td>
                <td class="num" style="text-align:right;">
                  <strong>{{ r.totalAmount | number:'1.2-2' }}</strong>
                </td>
                <td class="num" style="text-align:right;">
                  @if (r.unallocatedAmount > 0) {
                    <span class="warn">{{ r.unallocatedAmount | number:'1.2-2' }}</span>
                  } @else { — }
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
    .warn { color: var(--c-warning-fg); font-weight: 600; }

    .form-card { margin-bottom: 1.25rem; }
    .form-foot {
      display: flex; align-items: center; gap: 1rem;
      margin-top: 0.85rem; padding-top: 0.85rem;
      border-top: 1px solid var(--c-border);
    }
    .total {
      margin-left: auto; display: flex; align-items: baseline; gap: 0.6rem;
      strong { font-size: 1.25rem; font-variant-numeric: tabular-nums; }
    }
    .link.danger {
      background: none; border: 0; cursor: pointer;
      color: var(--c-danger); font-size: 0.9rem;
    }
  `]
})
export class PurchaseReturnsComponent {
  private readonly api = inject(PurchaseReturnsApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly customersApi = inject(CustomersApi);
  private readonly productsApi = inject(ProductsApi);
  private readonly unitsApi = inject(UnitsApi);
  private readonly location = inject(ActiveLocationService);
  private readonly notify = inject(NotificationService);

  protected readonly rows = signal<PurchaseReturnListItemDto[]>([]);
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly suppliers = signal<CustomerDto[]>([]);
  protected readonly products = signal<ProductDto[]>([]);
  protected readonly units = signal<UnitDto[]>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly showForm = signal(false);

  /** Only stock-tracked products can go back — there is no stock to send otherwise. */
  protected readonly trackedProducts = computed(() =>
    this.products().filter(p => p.isStockTracked && p.isActive));

  protected readonly lines = signal<DraftLine[]>([this.blankLine()]);
  protected readonly draftTotal = computed(() =>
    this.lines().reduce((sum, l) => sum + (l.quantity || 0) * (l.unitCost || 0), 0));

  protected branchFilter = this.location.currentId() ?? '';
  protected draftBranchId = this.location.currentId() ?? '';
  protected draftSupplierId = '';
  protected draftReference = '';
  protected draftReason = '';

  constructor() {
    this.branchesApi.list().subscribe({
      next: list => {
        this.branches.set(list);
        if (!this.draftBranchId && list.length) this.draftBranchId = list[0].id;
      },
      error: () => this.branches.set([])
    });
    // Suppliers are contacts of type Supplier; Both counts too, since such a contact
    // sells to us as well as buys from us.
    this.customersApi.list({ type: ContactType.Supplier }).subscribe({
      next: l => this.suppliers.set(l), error: () => this.suppliers.set([])
    });
    this.productsApi.list().subscribe({ next: l => this.products.set(l), error: () => this.products.set([]) });
    this.unitsApi.list().subscribe({ next: l => this.units.set(l), error: () => this.units.set([]) });
    this.reload();
  }

  protected reload(): void {
    this.loading.set(true);
    this.api.list({ branchId: this.branchFilter || undefined }).subscribe({
      next: list => { this.rows.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected toggleForm(): void {
    this.showForm.update(v => !v);
    if (this.showForm()) this.resetDraft();
  }

  /** Units a quantity may be entered in: anything in the product's own unit group. */
  protected unitsFor(productId: string): UnitDto[] {
    const product = this.products().find(p => p.id === productId);
    if (!product) return this.units();
    const own = this.units().find(u => u.id === product.unitId);
    return own ? this.units().filter(u => u.groupId === own.groupId) : this.units();
  }

  protected setProduct(index: number, productId: string): void {
    const product = this.products().find(p => p.id === productId);
    this.patch(index, {
      productId,
      // Default to the product's own unit and last known cost, which is nearly always right.
      unitId: product?.unitId ?? '',
      unitCost: product?.costPriceAmount ?? 0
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
    return !!this.draftBranchId
        && !!this.draftSupplierId
        && this.validLines().length > 0;
  }

  protected save(): void {
    if (!this.canSave()) return;
    this.saving.set(true);
    this.api.record({
      branchId: this.draftBranchId,
      supplierId: this.draftSupplierId,
      purchaseOrderId: null,
      returnedOn: null,
      reference: this.draftReference.trim() || null,
      reason: this.draftReason.trim() || null,
      lines: this.validLines()
    }).subscribe({
      next: created => {
        this.saving.set(false);
        this.showForm.set(false);
        const left = created.unallocatedAmount > 0
          ? ` ${created.unallocatedAmount.toFixed(2)} is left as credit — they have no open bill to take it off.`
          : '';
        this.notify.success(`${created.number} recorded.${left}`);
        this.resetDraft();
        this.reload();
      },
      error: err => { this.saving.set(false); this.notify.error(userMessage(err)); }
    });
  }

  private validLines(): PurchaseReturnLineInput[] {
    return this.lines()
      .filter(l => l.productId && l.unitId && l.quantity > 0)
      .map(l => ({
        productId: l.productId,
        unitId: l.unitId,
        quantity: l.quantity,
        unitCost: l.unitCost || 0
      }));
  }

  private resetDraft(): void {
    this.lines.set([this.blankLine()]);
    this.draftSupplierId = '';
    this.draftReference = '';
    this.draftReason = '';
    this.draftBranchId = this.location.currentId() ?? this.branches()[0]?.id ?? '';
  }

  private blankLine(): DraftLine {
    return { productId: '', unitId: '', quantity: 0, unitCost: 0 };
  }
}
