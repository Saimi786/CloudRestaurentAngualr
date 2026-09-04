import { CommonModule } from '@angular/common';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BranchesApi } from '../../core/api/branches.api';
import { CustomersApi } from '../../core/api/customers.api';
import { ProductsApi } from '../../core/api/products.api';
import { PurchaseOrdersApi } from '../../core/api/purchase-orders.api';
import { UnitsApi } from '../../core/api/units.api';
import { applyServerErrors, userMessage } from '../../core/errors/problem-details.helper';
import {
  BranchDto, ContactPaymentMethod, ContactType, CustomerDto, ProductDto,
  PurchaseOrderDto, PurchaseOrderLineInput, PurchaseOrderStatus,
  PurchaseRecordMode, ReceiveLineInput, UnitDto
} from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

interface DraftLine {
  productId: string;
  unitId: string;
  orderedQuantity: number;
  unitCost: number;
  notes: string;
  /** New shelf price, blank to leave the product's price alone. */
  sellingPrice: number | null;
}

@Component({
  selector: 'app-purchase-order-edit',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ isEdit() ? 'PO ' + po()?.number : 'New Purchase Order' }}</h1>
        @if (po(); as p) {
          <p class="muted">
            <span class="badge" [class.badge-active]="p.status === PurchaseOrderStatus.Sent || p.status === PurchaseOrderStatus.PartialReceived">{{ p.statusName }}</span>
            · {{ p.supplierName }} · {{ p.branchName }}
          </p>
        } @else {
          <p class="muted">
            @if (mode() === PurchaseRecordMode.Received) {
              Buying stock that's already here — record it, and inventory updates as you save.
            } @else {
              Ordering stock for later. Nothing moves into inventory until you receive it.
            }
          </p>
        }
      </div>
      <a class="btn" routerLink="/purchase-orders">← Back</a>
    </div>

    <!-- ============================================================
         CREATE
         ============================================================ -->
    @if (!isEdit()) {
      <form class="form-stack po-form" [formGroup]="form" (ngSubmit)="create()">

        <!-- ---------- 1 · Order details ---------- -->
        <section class="form-card">
          <div class="card-head">
            <h2><span class="step-num">1</span> Order details</h2>
            <span class="card-sub">Who you're buying from, and where the stock lands when it arrives.</span>
          </div>
          <div class="card-body">
            <!-- The single question that decides how much work this screen does. A
                 cash-and-carry run is one form; stock on a lead time stays staged. -->
            <div class="mode-picker">
              <button type="button" class="mode-opt" [class.on]="mode() === PurchaseRecordMode.Received"
                      (click)="mode.set(PurchaseRecordMode.Received)">
                <span class="mo-ico">📦</span>
                <span class="mo-text">
                  <strong>Goods are here</strong>
                  <small>Receive now — stock goes in and the bill is raised</small>
                </span>
              </button>
              <button type="button" class="mode-opt" [class.on]="mode() === PurchaseRecordMode.Ordered"
                      (click)="mode.set(PurchaseRecordMode.Ordered)">
                <span class="mo-ico">🕐</span>
                <span class="mo-text">
                  <strong>Ordered, arriving later</strong>
                  <small>Saved as a draft to receive when it turns up</small>
                </span>
              </button>
            </div>

            <div class="form-grid">
              <div class="field" [class.invalid]="invalid('branchId')">
                <label>Deliver to branch *</label>
                <select formControlName="branchId">
                  <option value="">— select —</option>
                  @for (b of branches(); track b.id) {
                    <option [value]="b.id">{{ b.name }}</option>
                  }
                </select>
                @if (invalid('branchId')) { <div class="field-error">Pick the branch receiving this stock.</div> }
              </div>

              <div class="field" [class.invalid]="invalid('supplierId')">
                <label>Supplier *</label>
                <div class="with-add">
                  <select formControlName="supplierId">
                    <option value="">— select —</option>
                    @for (s of suppliers(); track s.id) {
                      <option [value]="s.id">{{ s.supplierBusinessName || s.fullName }}</option>
                    }
                  </select>
                  <button type="button" class="add-btn" (click)="openSupplierModal()"
                          title="Add a supplier without leaving this order" aria-label="Add supplier">+</button>
                </div>
                @if (invalid('supplierId')) { <div class="field-error">Pick a supplier, or add one with +.</div> }
              </div>

              <div class="field">
                <label>Expected date</label>
                <input type="date" formControlName="expectedDate" />
                <small>When the supplier promised delivery.</small>
              </div>

              <div class="field">
                <label>Currency</label>
                <input formControlName="currency" maxlength="3" style="text-transform:uppercase;" />
              </div>

              <div class="field span-full">
                <label>Notes / reference</label>
                <input formControlName="notes" placeholder="Quotation number, agreed terms, who approved it…" />
              </div>
            </div>
          </div>
        </section>

        <!-- ---------- 2 · Items ---------- -->
        <section class="form-card">
          <div class="card-head">
            <h2><span class="step-num">2</span> Items</h2>
            <span class="card-sub">
              Scan a barcode or start typing a name or SKU — matches appear as you type.
            </span>
          </div>
          <div class="card-body">

            <!-- Scan / search. A USB scanner types the code and sends Enter, which is
                 exactly what a person typing a code does, so one handler covers both. -->
            <div class="scan-wrap">
              <div class="scan-box" [class.open]="showResults()">
                <span class="scan-ico">🔍</span>
                <input #scanInput
                       type="search"
                       class="scan-input"
                       placeholder="Scan barcode, or search by name / SKU…"
                       autocomplete="off"
                       [ngModel]="search()"
                       [ngModelOptions]="{standalone:true}"
                       (ngModelChange)="onSearchChange($event)"
                       (keydown.enter)="$event.preventDefault(); onEnter()"
                       (keydown.arrowdown)="$event.preventDefault(); move(1)"
                       (keydown.arrowup)="$event.preventDefault(); move(-1)"
                       (keydown.escape)="clearSearch()" />
                @if (search()) {
                  <button type="button" class="scan-clear" (click)="clearSearch()" aria-label="Clear">×</button>
                }
              </div>

              @if (showResults()) {
                <ul class="results" role="listbox">
                  @for (p of matches(); track p.id; let i = $index) {
                    <li role="option"
                        [attr.aria-selected]="i === highlight()"
                        [class.active]="i === highlight()"
                        (mouseenter)="highlight.set(i)"
                        (click)="addProduct(p)">
                      <span class="r-name">{{ p.name }}</span>
                      <span class="r-meta">
                        @if (p.sku) { <code>{{ p.sku }}</code> }
                        @if (primaryBarcode(p); as bc) { <code class="bc">{{ bc }}</code> }
                        <span class="r-unit">{{ unitCode(p.unitId) }}</span>
                      </span>
                      <span class="r-cost">
                        @if (p.costPriceAmount) {
                          {{ p.costPriceAmount | number:'1.2-2' }}
                        } @else {
                          <em>no cost</em>
                        }
                      </span>
                    </li>
                  }
                  @if (matches().length === 0) {
                    <li class="no-hit">
                      No purchasable product matches "{{ search() }}".
                      <a routerLink="/catalog/products/new">Create it</a>
                    </li>
                  }
                </ul>
              }
            </div>

            <!-- Lines -->
            @if (lines().length === 0) {
              <div class="empty-lines">
                <span class="empty-ico">📥</span>
                <strong>No items yet</strong>
                <span class="muted small">Scan or search above to add the first one.</span>
              </div>
            } @else {
              <div class="row-list">
                <div class="row-head">
                  <span class="c-num">#</span>
                  <span>Item</span>
                  <span>Unit</span>
                  <span class="ta-r">Qty</span>
                  <span class="ta-r">Unit cost</span>
                  <span class="ta-r">Sells for</span>
                  <span class="ta-r">Margin</span>
                  <span class="ta-r">Line total</span>
                  <span></span>
                </div>

                @for (l of lines(); track $index; let i = $index) {
                  <div class="row">
                    <span class="c-num">{{ i + 1 }}</span>

                    <div class="cell-item">
                      <strong>{{ productName(l.productId) }}</strong>
                      @if (productOf(l.productId); as p) {
                        <span class="item-sub">
                          @if (p.sku) { <code>{{ p.sku }}</code> }
                          @if (!p.isStockTracked) { <span class="tag">not stocked</span> }
                        </span>
                      }
                    </div>

                    <select [ngModel]="l.unitId" [ngModelOptions]="{standalone:true}"
                            (ngModelChange)="patchLine(i, 'unitId', $event)">
                      @for (u of unitsFor(l.productId); track u.id) {
                        <option [value]="u.id">{{ u.code }}</option>
                      }
                    </select>

                    <input type="number" min="0.0001" step="any" class="ta-r"
                           [ngModel]="l.orderedQuantity" [ngModelOptions]="{standalone:true}"
                           (ngModelChange)="patchLine(i, 'orderedQuantity', $event)" />

                    <input type="number" min="0" step="any" class="ta-r"
                           [ngModel]="l.unitCost" [ngModelOptions]="{standalone:true}"
                           (ngModelChange)="patchLine(i, 'unitCost', $event)" />

                    <!-- Buying at a new cost is when you decide the new shelf price, so
                         it's editable right here rather than on the product screen. -->
                    <input type="number" min="0" step="any" class="ta-r retail"
                           [placeholder]="currentPrice(l.productId) | number:'1.0-2'"
                           [ngModel]="l.sellingPrice" [ngModelOptions]="{standalone:true}"
                           (ngModelChange)="patchLine(i, 'sellingPrice', $event)"
                           [title]="'Currently ' + (currentPrice(l.productId) | number:'1.2-2')" />

                    <span class="ta-r margin"
                          [class.thin]="marginPct(l) !== null && (marginPct(l) ?? 0) < 15"
                          [class.good]="(marginPct(l) ?? 0) >= 40">
                      @if (marginPct(l) !== null) {
                        {{ marginPct(l) | number:'1.0-1' }}%
                      } @else { — }
                    </span>

                    <span class="ta-r line-total">{{ l.orderedQuantity * l.unitCost | number:'1.2-2' }}</span>

                    <button type="button" class="row-x" (click)="removeLine(i)"
                            [attr.aria-label]="'Remove ' + productName(l.productId)">×</button>

                    <input class="row-note" type="text" placeholder="Line note (optional)"
                           [ngModel]="l.notes" [ngModelOptions]="{standalone:true}"
                           (ngModelChange)="patchLine(i, 'notes', $event)" />
                  </div>
                }
              </div>

              <div class="row-foot">
                <span class="muted small">
                  {{ lines().length }} item{{ lines().length === 1 ? '' : 's' }} ·
                  {{ totalQuantity() | number:'1.0-3' }} total qty
                </span>
                <button type="button" class="btn btn-sm" (click)="focusSearch()">+ Add another item</button>
              </div>
            }

            @if (missingCost() > 0) {
              <p class="warn-note">
                {{ missingCost() }} line{{ missingCost() === 1 ? ' has' : 's have' }} no unit cost —
                the order total below understates what you'll actually be billed.
              </p>
            }
          </div>
        </section>

        <!-- ---------- 3 · Bill & payment (only when the goods are here) ---------- -->
        @if (mode() === PurchaseRecordMode.Received) {
          <section class="form-card">
            <div class="card-head">
              <h2><span class="step-num">3</span> Supplier bill &amp; payment</h2>
              <span class="card-sub">
                Off the invoice that came with the goods. Pay all of it, part of it, or
                nothing — whatever is left stays outstanding against the supplier.
              </span>
            </div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field">
                  <label>Supplier invoice #</label>
                  <input formControlName="supplierBillReference" placeholder="As printed on their invoice" />
                </div>
                <div class="field">
                  <label>Bill date</label>
                  <input type="date" formControlName="billDate" />
                </div>
                <div class="field">
                  <label>Payment due</label>
                  <input type="date" formControlName="dueDate" />
                  <small>Leave blank for cash purchases.</small>
                </div>
              </div>

              <div class="pay-now">
                <div class="form-grid">
                  <div class="field">
                    <label>Paying now ({{ currencyCode() }})</label>
                    <div class="amount-row">
                      <input type="number" min="0" step="any" class="amount-input"
                             formControlName="payNowAmount" placeholder="0.00" />
                      <button type="button" class="btn btn-sm" (click)="payFull()"
                              [disabled]="totalAmount() <= 0">
                        Full {{ totalAmount() | number:'1.2-2' }}
                      </button>
                      @if (payNow() > 0) {
                        <button type="button" class="btn btn-sm" (click)="payNothing()">Clear</button>
                      }
                    </div>
                    @if (payNow() > totalAmount() + 0.001) {
                      <div class="field-error">
                        More than the {{ totalAmount() | number:'1.2-2' }} this purchase comes to.
                      </div>
                    }
                  </div>

                  <div class="field span-2">
                    <label>Method</label>
                    <div class="method-row">
                      @for (m of payMethods; track m.value) {
                        <button type="button" class="method-chip"
                                [class.active]="payMethodValue() === m.value"
                                [disabled]="payNow() <= 0"
                                (click)="form.controls.payMethod.setValue(m.value)">
                          {{ m.icon }} {{ m.label }}
                        </button>
                      }
                    </div>
                  </div>

                  <div class="field span-full">
                    <label>Payment reference</label>
                    <input formControlName="payReference" placeholder="Cheque no., transfer ref…" />
                  </div>
                </div>

                @if (payNow() > 0 && payNow() <= totalAmount() + 0.001) {
                  <p class="settle-note">
                    Leaves <strong>{{ totalAmount() - payNow() | number:'1.2-2' }} {{ currencyCode() }}</strong>
                    owing to this supplier.
                  </p>
                }
              </div>
            </div>
          </section>
        }

        <!-- ---------- 4 · Totals ---------- -->
        <section class="form-card">
          <div class="card-head">
            <h2><span class="step-num">4</span> Order total</h2>
            <span class="card-sub">What you expect the supplier to invoice.</span>
          </div>
          <div class="card-body">
            <div class="costing">
              <div class="cost-tile">
                <span class="tile-label">Items</span>
                <span class="tile-value">{{ lines().length }}</span>
                <span class="tile-note">distinct products</span>
              </div>
              <div class="cost-tile">
                <span class="tile-label">Total quantity</span>
                <span class="tile-value">{{ totalQuantity() | number:'1.0-3' }}</span>
                <span class="tile-note">across all units</span>
              </div>
              <div class="cost-tile">
                <span class="tile-label">Order value</span>
                <span class="tile-value">{{ totalAmount() | number:'1.2-2' }} <em>{{ currencyCode() }}</em></span>
                <span class="tile-note">before tax</span>
              </div>
            </div>
          </div>
        </section>

        <div class="sticky-actions">
          <span class="muted small" style="margin-right:auto;">
            @if (mode() === PurchaseRecordMode.Received) {
              Stock goes in, the bill is raised@if (payNow() > 0) { and {{ payNow() | number:'1.2-2' }} is paid }.
            } @else {
              Saved as a <strong>draft</strong> — send it, then receive when it arrives.
            }
          </span>
          <a class="btn" routerLink="/purchase-orders">Cancel</a>
          <button type="submit" class="btn btn-primary" [disabled]="saving() || lines().length === 0">
            {{ saving()
                ? 'Saving…'
                : (mode() === PurchaseRecordMode.Received ? 'Record purchase' : 'Create draft') }}
          </button>
        </div>
      </form>
    }

    <!-- ============================================================
         VIEW / RECEIVE
         ============================================================ -->
    @if (po(); as p) {
      <div class="form-stack po-form">
        <section class="form-card">
          <div class="card-head">
            <h2>Items</h2>
            <span class="card-sub">
              @if (canReceive(p)) {
                Enter what physically arrived. Receiving moves stock in and raises a supplier bill.
              } @else {
                Ordered lines on {{ p.number }}.
              }
            </span>
          </div>
          <div class="card-body">
            @if (canReceive(p)) {
              <div class="receive-bar">
                <button type="button" class="btn btn-sm btn-primary" (click)="receiveAll(p)">
                  Everything arrived
                </button>
                <button type="button" class="btn btn-sm" (click)="clearReceive()">Clear</button>
                <span class="muted small" style="margin-left:auto;">
                  {{ enteredLineCount() }} of {{ outstandingLineCount(p) }} outstanding line{{ outstandingLineCount(p) === 1 ? '' : 's' }} entered
                  @if (enteredValue(p) > 0) { · <strong>{{ enteredValue(p) | number:'1.2-2' }} {{ p.currency }}</strong> }
                </span>
              </div>
            }

            <div class="row-list">
              <div class="row-head recv-head">
                <span>Item</span>
                <span class="ta-r">Ordered</span>
                <span class="ta-r">Already in</span>
                <span class="ta-r">Remaining</span>
                @if (canReceive(p)) { <span class="ta-r">Receiving now</span> }
                <span class="ta-r">Line total</span>
              </div>

              @for (l of p.lines; track l.id) {
                <div class="row recv-row" [class.done]="remaining(l) <= 0">
                  <div class="cell-item">
                    <strong>{{ l.productName }}</strong>
                    <span class="item-sub">
                      @if (l.productSku) { <code>{{ l.productSku }}</code> }
                      <span>{{ l.unitCode }} · {{ l.unitCost | number:'1.2-2' }} each</span>
                    </span>
                    <!-- How much of this line has landed, at a glance. -->
                    <span class="bar"><i [style.width.%]="pct(l)"></i></span>
                  </div>

                  <span class="ta-r mono">{{ l.orderedQuantity | number:'1.0-3' }}</span>
                  <span class="ta-r mono">{{ l.receivedQuantity | number:'1.0-3' }}</span>
                  <span class="ta-r mono" [class.all-in]="remaining(l) <= 0">
                    @if (remaining(l) > 0) {
                      {{ remaining(l) | number:'1.0-3' }}
                    } @else {
                      ✓
                    }
                  </span>

                  @if (canReceive(p)) {
                    <span class="recv-input">
                      @if (remaining(l) > 0) {
                        <input type="number" min="0" [max]="remaining(l)" step="any" placeholder="0"
                               [ngModel]="receiveQty[l.id]" [ngModelOptions]="{standalone:true}"
                               (ngModelChange)="setReceive(l.id, $event, remaining(l))" />
                        <button type="button" class="mini" title="Fill the full remaining quantity"
                                (click)="fillLine(l)">all</button>
                      } @else {
                        <span class="muted small">complete</span>
                      }
                    </span>
                  }

                  <span class="ta-r mono">{{ l.lineTotal | number:'1.2-2' }}</span>
                </div>
              }
            </div>

            @if (canReceive(p)) {
              <p class="muted small" style="margin:0;">
                Short delivery? Enter only what physically arrived — the order stays open as
                <em>Partially received</em> and you can receive the rest later.
              </p>
            }
          </div>
        </section>

        @if (canReceive(p)) {
          <section class="form-card">
            <div class="card-head">
              <h2>Supplier bill</h2>
              <span class="card-sub">Details off the delivery note or invoice that came with the goods.</span>
            </div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field">
                  <label>Supplier invoice #</label>
                  <input [(ngModel)]="receiveBillRef" placeholder="As printed on their invoice" />
                </div>
                <div class="field">
                  <label>Bill date</label>
                  <input type="date" [(ngModel)]="receiveBillDate" />
                </div>
                <div class="field">
                  <label>Due date</label>
                  <input type="date" [(ngModel)]="receiveDueDate" />
                </div>
              </div>
            </div>
          </section>
        }

        <section class="form-card">
          <div class="card-body">
            <div class="costing">
              <div class="cost-tile">
                <span class="tile-label">Subtotal</span>
                <span class="tile-value">{{ p.subtotalAmount | number:'1.2-2' }}</span>
              </div>
              <div class="cost-tile">
                <span class="tile-label">Tax</span>
                <span class="tile-value">{{ p.taxAmount | number:'1.2-2' }}</span>
              </div>
              <div class="cost-tile">
                <span class="tile-label">Grand total</span>
                <span class="tile-value">{{ p.grandTotalAmount | number:'1.2-2' }} <em>{{ p.currency }}</em></span>
              </div>
            </div>
          </div>
        </section>

        <div class="sticky-actions">
          @if (p.status === PurchaseOrderStatus.Draft) {
            <button class="btn btn-danger" (click)="cancel(p)">Cancel order</button>
            <button class="btn btn-primary" (click)="send(p)">Send to supplier</button>
          }
          @if (canReceive(p)) {
            <button class="btn btn-primary" (click)="receive(p)" [disabled]="receiving()">
              {{ receiving() ? 'Receiving…' : 'Receive entered qtys' }}
            </button>
          }
        </div>
      </div>
    }

    <!-- Quick "new supplier" modal — opened from the + beside the Supplier dropdown,
         so a missing supplier never costs the user the order they're drafting. -->
    @if (supplierModalOpen()) {
      <div class="modal-overlay" (click)="closeSupplierModal()">
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h2>New supplier</h2>
            <button type="button" class="modal-x" (click)="closeSupplierModal()" aria-label="Close">×</button>
          </div>
          <div class="modal-body">
            <div class="field" [class.invalid]="!!supplierError()">
              <label>Business name *</label>
              <input type="text" placeholder="e.g. Metro Cash &amp; Carry"
                     [value]="newSupplier().businessName"
                     (input)="patchNewSupplier('businessName', $any($event.target).value)"
                     (keydown.enter)="$event.preventDefault(); saveNewSupplier()" />
            </div>
            <div class="field">
              <label>Contact person</label>
              <input type="text" placeholder="Who you deal with (optional)"
                     [value]="newSupplier().fullName"
                     (input)="patchNewSupplier('fullName', $any($event.target).value)" />
            </div>
            <div class="field">
              <label>Phone</label>
              <input type="text" placeholder="+92 300 1234567"
                     [value]="newSupplier().phone"
                     (input)="patchNewSupplier('phone', $any($event.target).value)" />
            </div>
            @if (supplierError()) { <div class="field-error">{{ supplierError() }}</div> }
            <p class="muted" style="margin:0;font-size:0.78rem;">
              Saved as a contact of type Supplier. Add tax number, addresses and credit limit
              later from <strong>Suppliers</strong>.
            </p>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" (click)="closeSupplierModal()" [disabled]="savingSupplier()">Cancel</button>
            <button type="button" class="btn btn-primary" (click)="saveNewSupplier()"
                    [disabled]="savingSupplier() || !newSupplier().businessName.trim()">
              {{ savingSupplier() ? 'Saving…' : 'Create & select' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .po-form { max-width: 1080px; }
    .ta-r { text-align: right; }
    .small { font-size: 0.78rem; }

    .step-num {
      display: inline-flex; align-items: center; justify-content: center;
      width: 1.35rem; height: 1.35rem;
      border-radius: 50%;
      background: var(--c-primary, #4f46e5); color: #fff;
      font-size: 0.72rem; font-weight: 700;
    }

    /* ---- scan / search ---------------------------------------------------- */
    .scan-wrap { position: relative; }
    .scan-box {
      display: flex; align-items: center; gap: 0.5rem;
      padding: 0.15rem 0.6rem;
      border: 1.5px solid var(--c-border);
      border-radius: var(--radius-md, 8px);
      background: var(--c-surface-alt);
      transition: border-color 0.15s, box-shadow 0.15s;

      &:focus-within {
        border-color: var(--c-primary, #4f46e5);
        background: var(--c-surface);
        box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.12);
      }
      &.open { border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
    }
    .scan-ico { font-size: 1rem; opacity: 0.65; }
    .scan-input {
      flex: 1; min-width: 0;
      border: none !important;
      background: transparent !important;
      box-shadow: none !important;
      padding: 0.55rem 0 !important;
      font-size: 0.95rem;
      &:focus { outline: none; }
    }
    .scan-clear {
      border: none; background: none; cursor: pointer;
      font-size: 1.15rem; line-height: 1; color: var(--c-text-muted);
    }

    .results {
      position: absolute; z-index: 30; left: 0; right: 0;
      margin: 0; padding: 0; list-style: none;
      max-height: 300px; overflow-y: auto;
      background: var(--c-surface);
      border: 1.5px solid var(--c-primary, #4f46e5);
      border-top: none;
      border-radius: 0 0 var(--radius-md, 8px) var(--radius-md, 8px);
      box-shadow: var(--shadow-md, 0 12px 28px rgba(15, 23, 42, 0.14));

      li {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto 5.5rem;
        gap: 0.6rem;
        align-items: center;
        padding: 0.5rem 0.75rem;
        cursor: pointer;
        border-bottom: 1px solid var(--c-divider);
        &:last-child { border-bottom: none; }
        &.active { background: var(--c-surface-alt); }
      }
      .r-name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .r-meta { display: flex; align-items: center; gap: 0.35rem; }
      .r-meta code {
        font-size: 0.68rem; padding: 0.05rem 0.3rem;
        background: var(--c-surface-alt); border: 1px solid var(--c-border);
        border-radius: 4px; color: var(--c-text-muted);
      }
      .r-meta code.bc { font-family: ui-monospace, monospace; }
      .r-unit { font-size: 0.7rem; color: var(--c-text-subtle); }
      .r-cost {
        text-align: right; font-variant-numeric: tabular-nums; font-size: 0.85rem;
        em { font-style: normal; font-size: 0.7rem; color: var(--c-text-subtle); }
      }
      .no-hit { display: block; color: var(--c-text-muted); font-size: 0.85rem; cursor: default; }
    }

    /* ---- line list -------------------------------------------------------- */
    .row-list { border: 1px solid var(--c-border); border-radius: var(--radius-md, 8px); overflow: hidden; }

    .row-head, .row {
      display: grid;
      grid-template-columns: 2rem minmax(0, 1fr) 5.2rem 5rem 6rem 6.2rem 4.2rem 6.4rem 2.25rem;
      gap: 0.5rem;
      align-items: center;
    }
    .row-head {
      padding: 0.45rem 0.7rem;
      background: var(--c-surface-alt);
      border-bottom: 1px solid var(--c-border);
      font-size: 0.68rem; font-weight: 700; letter-spacing: 0.06em;
      text-transform: uppercase; color: var(--c-text-muted);
    }
    .row {
      padding: 0.5rem 0.7rem;
      border-bottom: 1px solid var(--c-divider);
      &:last-child { border-bottom: none; }
      &:hover { background: var(--c-surface-alt); }
      input, select { width: 100%; }
    }
    .c-num {
      font-size: 0.72rem; font-weight: 700; color: var(--c-text-subtle);
      font-variant-numeric: tabular-nums; text-align: center;
    }
    .cell-item {
      display: flex; flex-direction: column; gap: 0.1rem; min-width: 0;
      strong { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
    .item-sub {
      display: flex; gap: 0.3rem; align-items: center;
      font-size: 0.68rem; color: var(--c-text-muted);
      code {
        padding: 0.02rem 0.28rem; background: var(--c-surface-alt);
        border: 1px solid var(--c-border); border-radius: 4px;
      }
      .tag { color: var(--c-warning, #b45309); }
    }
    .line-total { font-variant-numeric: tabular-nums; font-weight: 600; }
    .retail::placeholder { color: var(--c-text-subtle); font-style: italic; }
    .margin {
      font-variant-numeric: tabular-nums; font-size: 0.8rem; font-weight: 600;
      color: var(--c-text-muted);
      &.thin { color: var(--c-danger); }
      &.good { color: var(--c-success); }
    }
    .row-x {
      border: none; background: none; cursor: pointer;
      font-size: 1.1rem; line-height: 1; color: var(--c-text-muted);
      &:hover { color: var(--c-danger, #b91c1c); }
    }
    /* Note sits on its own line under the inputs so the grid stays readable. */
    .row-note {
      grid-column: 2 / -1;
      font-size: 0.75rem !important;
      padding: 0.2rem 0.4rem !important;
      background: transparent !important;
      border: none !important;
      border-bottom: 1px dashed var(--c-border) !important;
      border-radius: 0 !important;
    }

    .row-foot {
      display: flex; align-items: center; justify-content: space-between; gap: 0.75rem;
    }

    .empty-lines {
      display: flex; flex-direction: column; align-items: center; gap: 0.2rem;
      padding: 2rem 1rem;
      border: 1px dashed var(--c-border);
      border-radius: var(--radius-md, 8px);
      background: var(--c-surface-alt);
      .empty-ico { font-size: 1.6rem; }
    }

    .warn-note { margin: 0; font-size: 0.78rem; color: var(--c-warning, #b45309); }

    /* ---- received-vs-ordered picker ---- */
    .mode-picker {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 0.6rem;
      margin-bottom: 0.35rem;
    }
    .mode-opt {
      display: flex; align-items: center; gap: 0.65rem;
      padding: 0.7rem 0.85rem;
      border: 1.5px solid var(--c-border);
      border-radius: var(--radius-md, 8px);
      background: var(--c-surface); cursor: pointer;
      font: inherit; text-align: left;
      transition: border-color var(--t-fast), background var(--t-fast);

      .mo-ico { font-size: 1.3rem; }
      .mo-text { display: flex; flex-direction: column; }
      strong { font-size: 0.9rem; }
      small { font-size: 0.73rem; color: var(--c-text-muted); }

      &:hover { border-color: var(--c-border-strong); }
      &.on {
        border-color: var(--c-primary);
        background: var(--c-primary-soft);
        strong { color: var(--c-primary-active); }
      }
    }

    .pay-now {
      border-top: 1px dashed var(--c-border);
      padding-top: 0.85rem;
      display: flex; flex-direction: column; gap: 0.6rem;
    }
    .amount-row { display: flex; gap: 0.4rem; align-items: center; }
    .amount-input {
      flex: 1; min-width: 0;
      font-size: 1.05rem; font-weight: 700; text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .method-row { display: flex; gap: 0.3rem; flex-wrap: wrap; }
    .method-chip {
      padding: 0.4rem 0.6rem;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-pill, 999px);
      background: var(--c-surface); cursor: pointer;
      font: inherit; font-size: 0.8rem;
      &.active {
        border-color: var(--c-primary); color: var(--c-primary-active);
        background: var(--c-surface-alt); font-weight: 600;
      }
      &:disabled { opacity: 0.45; cursor: not-allowed; }
    }
    .settle-note {
      margin: 0; font-size: 0.83rem;
      padding: 0.55rem 0.75rem;
      border-radius: var(--radius-md, 8px);
      background: var(--c-surface-alt);
      border: 1px solid var(--c-border);
    }

    /* ---- receive view ------------------------------------------------------ */
    .receive-bar { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }

    .recv-head, .recv-row {
      grid-template-columns: minmax(0, 1fr) 5.5rem 5.5rem 5.5rem 9rem 7rem;
    }
    .recv-row.done { opacity: 0.62; }
    .recv-row .all-in { color: var(--c-success, #15803d); font-weight: 700; }
    .recv-input { display: flex; gap: 0.3rem; align-items: center; justify-content: flex-end; }
    .recv-input input { text-align: right; }
    .mini {
      flex: 0 0 auto;
      border: 1px solid var(--c-border); background: var(--c-surface);
      border-radius: 5px; cursor: pointer;
      font-size: 0.66rem; font-weight: 700; text-transform: uppercase;
      padding: 0.25rem 0.35rem; color: var(--c-text-muted);
      &:hover { color: var(--c-primary, #4f46e5); border-color: var(--c-primary, #4f46e5); }
    }
    /* Fill bar showing how much of the line has already been received. */
    .bar {
      display: block; height: 3px; margin-top: 0.25rem;
      background: var(--c-surface-alt); border-radius: 2px; overflow: hidden;
      i { display: block; height: 100%; background: var(--c-success, #15803d); }
    }

    @media (max-width: 900px) {
      .recv-head { display: none; }
      .recv-row { grid-template-columns: minmax(0, 1fr) 9rem; row-gap: 0.3rem; }
    }

    /* ---- totals tiles (same language as the recipe costing panel) ---------- */
    .costing {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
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

    /* ---- supplier quick-add ---------------------------------------------- */
    .with-add { display: flex; gap: 0.4rem; align-items: stretch; }
    .with-add select { flex: 1; min-width: 0; }
    .add-btn {
      flex: 0 0 auto; width: 2.2rem;
      border: 1px solid var(--c-border);
      background: var(--c-surface);
      color: var(--c-primary, #4f46e5);
      border-radius: 6px; font-size: 1rem; font-weight: 600; cursor: pointer;
      &:hover { background: var(--c-surface-alt); }
      &:focus-visible { outline: 2px solid var(--c-primary, #4f46e5); outline-offset: 1px; }
    }

    .modal-overlay {
      position: fixed; inset: 0; z-index: 100;
      background: rgba(15, 23, 42, 0.45);
      display: flex; align-items: center; justify-content: center;
      padding: 1rem;
    }
    .modal-card {
      background: var(--c-surface);
      border-radius: var(--radius-lg, 12px);
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25);
      width: min(460px, 100%);
      overflow: hidden;
    }
    .modal-head {
      display: flex; align-items: center; justify-content: space-between;
      padding: 0.9rem 1.1rem;
      border-bottom: 1px solid var(--c-divider);
      h2 { margin: 0; font-size: 1rem; }
    }
    .modal-x {
      border: none; background: none; font-size: 1.3rem; line-height: 1;
      cursor: pointer; color: var(--c-text-muted);
    }
    .modal-body { padding: 1.1rem; display: flex; flex-direction: column; gap: 0.8rem; }
    .modal-actions {
      display: flex; justify-content: flex-end; gap: 0.5rem;
      padding: 0.85rem 1.1rem; border-top: 1px solid var(--c-divider);
      background: var(--c-surface-alt);
    }

    @media (max-width: 1080px) {
      .row-head, .row {
        grid-template-columns: 2rem minmax(0, 1fr) 4.6rem 4.4rem 5.4rem 5.6rem 3.6rem 5.8rem 2rem;
        font-size: 0.85rem;
      }
    }
    @media (max-width: 780px) {
      .row-head { display: none; }
      .row {
        grid-template-columns: 2rem minmax(0, 1fr) 2.25rem;
        row-gap: 0.35rem;
        select, input { grid-column: 2 / 3; }
        .line-total { grid-column: 2 / 3; text-align: left; }
      }
    }
  `]
})
export class PurchaseOrderEditComponent {
  private readonly api = inject(PurchaseOrdersApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly customersApi = inject(CustomersApi);
  private readonly productsApi = inject(ProductsApi);
  private readonly unitsApi = inject(UnitsApi);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);

  private readonly scanInput = viewChild<ElementRef<HTMLInputElement>>('scanInput');

  protected readonly PurchaseOrderStatus = PurchaseOrderStatus;
  protected readonly id = signal<string | null>(null);
  protected readonly isEdit = computed(() => this.id() !== null);
  protected readonly po = signal<PurchaseOrderDto | null>(null);
  protected readonly saving = signal(false);
  protected readonly receiving = signal(false);

  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly suppliers = signal<CustomerDto[]>([]);
  protected readonly products = signal<ProductDto[]>([]);
  protected readonly units = signal<UnitDto[]>([]);

  protected readonly lines = signal<DraftLine[]>([]);

  protected readonly form = this.fb.nonNullable.group({
    branchId: ['', Validators.required],
    supplierId: ['', Validators.required],
    expectedDate: [''],
    currency: ['PKR', [Validators.required, Validators.pattern(/^[A-Z]{3}$/)]],
    notes: [''],
    supplierBillReference: [''],
    billDate: [''],
    dueDate: [''],
    payNowAmount: [0],
    payMethod: [ContactPaymentMethod.Cash as ContactPaymentMethod],
    payReference: ['']
  });

  /** Most purchases at a small restaurant are cash-and-carry, so that's the default. */
  protected readonly mode = signal<PurchaseRecordMode>(PurchaseRecordMode.Received);
  protected readonly PurchaseRecordMode = PurchaseRecordMode;

  protected readonly payMethods = [
    { value: ContactPaymentMethod.Cash, label: 'Cash', icon: '💵' },
    { value: ContactPaymentMethod.BankTransfer, label: 'Transfer', icon: '🏦' },
    { value: ContactPaymentMethod.Cheque, label: 'Cheque', icon: '📝' },
    { value: ContactPaymentMethod.Card, label: 'Card', icon: '💳' }
  ];

  /** The form isn't a signal, so read it through the value stream for the template. */
  private readonly formValue = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.getRawValue())),
    { initialValue: this.form.getRawValue() });

  protected payNow(): number { return Number(this.formValue().payNowAmount) || 0; }
  protected payMethodValue(): ContactPaymentMethod { return this.formValue().payMethod; }

  protected payFull(): void {
    this.form.controls.payNowAmount.setValue(Math.round(this.totalAmount() * 100) / 100);
  }
  protected payNothing(): void { this.form.controls.payNowAmount.setValue(0); }

  // ---------------------------------------------------------------- lookups
  private readonly productsById = computed(() => {
    const m = new Map<string, ProductDto>();
    for (const p of this.products()) m.set(p.id, p);
    return m;
  });
  private readonly unitsById = computed(() => {
    const m = new Map<string, UnitDto>();
    for (const u of this.units()) m.set(u.id, u);
    return m;
  });

  /** Only things the business actually buys belong on a purchase order. */
  private readonly purchasable = computed(() =>
    this.products().filter(p => p.isActive && p.isPurchased));

  protected productOf(id: string): ProductDto | null { return this.productsById().get(id) ?? null; }
  protected productName(id: string): string { return this.productsById().get(id)?.name ?? '—'; }
  protected unitCode(id: string): string { return this.unitsById().get(id)?.code ?? ''; }
  protected primaryBarcode(p: ProductDto): string | null {
    return p.barcodes?.find(b => b.isPrimary)?.code ?? p.barcode ?? null;
  }

  /**
   * Units offerable on a line: only those in the product's own unit group, since a
   * conversion across groups is meaningless — you cannot receive 3 litres of something
   * measured in pieces. (The old form listed every unit in the tenant.)
   */
  protected unitsFor(productId: string): UnitDto[] {
    const product = this.productsById().get(productId);
    if (!product) return this.units();
    const groupId = this.unitsById().get(product.unitId)?.groupId;
    if (!groupId) return this.units();
    return this.units().filter(u => u.groupId === groupId && u.isActive);
  }

  // ---------------------------------------------------------------- search / scan
  protected readonly search = signal('');
  protected readonly highlight = signal(0);

  protected readonly matches = computed(() => {
    const q = this.search().trim().toLowerCase();
    if (q.length < 1) return [];
    return this.purchasable().filter(p =>
      p.name.toLowerCase().includes(q) ||
      (p.sku ?? '').toLowerCase().includes(q) ||
      (p.barcode ?? '').toLowerCase().includes(q) ||
      (p.barcodes ?? []).some(b => b.code.toLowerCase().includes(q))
    ).slice(0, 12);
  });

  protected readonly showResults = computed(() => this.search().trim().length > 0);

  protected onSearchChange(value: string): void {
    this.search.set(value ?? '');
    this.highlight.set(0);
  }

  protected clearSearch(): void {
    this.search.set('');
    this.highlight.set(0);
  }

  protected move(delta: number): void {
    const n = this.matches().length;
    if (n === 0) return;
    this.highlight.update(h => (h + delta + n) % n);
  }

  protected focusSearch(): void {
    this.scanInput()?.nativeElement.focus();
  }

  /**
   * Enter in the search box. A USB barcode scanner types the code and appends a carriage
   * return, so this is the scan path too: take the highlighted match when the substring
   * search already found something, otherwise ask the server to resolve the exact code —
   * a scanned barcode that appears in no product name won't substring-match locally.
   */
  protected onEnter(): void {
    const code = this.search().trim();
    if (!code) return;

    const hits = this.matches();
    if (hits.length > 0) {
      this.addProduct(hits[Math.min(this.highlight(), hits.length - 1)]);
      return;
    }

    this.productsApi.getByBarcode(code).subscribe({
      next: p => {
        if (!p) { this.notify.info(`No product found for "${code}".`); return; }
        if (!p.isPurchased) {
          this.notify.info(`"${p.name}" isn't marked as purchased, so it can't go on a PO.`);
          return;
        }
        // A scan can resolve something the loaded list didn't contain.
        if (!this.productsById().has(p.id)) this.products.update(list => [...list, p]);
        this.addProduct(p);
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  /** Adds the product, or bumps the existing line — scanning a case twice means two. */
  protected addProduct(p: ProductDto): void {
    const existing = this.lines().findIndex(l => l.productId === p.id);
    if (existing >= 0) {
      this.patchLine(existing, 'orderedQuantity', (this.lines()[existing].orderedQuantity || 0) + 1);
    } else {
      this.lines.update(list => [...list, {
        productId: p.id,
        unitId: p.unitId,
        orderedQuantity: 1,
        // Last known cost is the best first guess; the buyer overwrites it when the
        // supplier quotes something else.
        unitCost: p.costPriceAmount ?? 0,
        notes: '',
        // Blank means "leave the shelf price alone"; the placeholder shows what it is.
        sellingPrice: null
      }]);
    }
    this.clearSearch();
    this.focusSearch();
  }

  /**
   * Lines are replaced through the signal rather than mutated in place: `totalAmount` is
   * a computed, and a computed only recalculates when a signal it read actually changes.
   * Mutating a line object through [(ngModel)] left the totals frozen.
   */
  protected patchLine(index: number, key: keyof DraftLine, value: unknown): void {
    this.lines.update(list => list.map((l, i) => {
      if (i !== index) return l;
      if (key === 'orderedQuantity' || key === 'unitCost') {
        return { ...l, [key]: Number(value) || 0 };
      }
      if (key === 'sellingPrice') {
        // Empty means "don't touch the price", which is different from zero.
        const n = value === '' || value === null || value === undefined ? null : Number(value);
        return { ...l, sellingPrice: n === null || Number.isNaN(n) ? null : n };
      }
      return { ...l, [key]: String(value ?? '') };
    }));
  }

  /** The product's current shelf price — shown as the placeholder on the retail cell. */
  protected currentPrice(productId: string): number {
    return this.productsById().get(productId)?.basePriceAmount ?? 0;
  }

  /**
   * Margin on the price that will actually apply: what was typed, or the product's
   * existing price. Null when either side is missing, since a percentage off nothing
   * says nothing.
   */
  protected marginPct(l: DraftLine): number | null {
    const price = l.sellingPrice ?? this.currentPrice(l.productId);
    if (!price || price <= 0 || !l.unitCost || l.unitCost <= 0) return null;
    return ((price - l.unitCost) / price) * 100;
  }

  protected removeLine(i: number): void {
    this.lines.update(list => list.filter((_, ix) => ix !== i));
  }

  // ---------------------------------------------------------------- totals
  protected readonly totalAmount = computed(() =>
    this.lines().reduce((s, l) => s + (l.orderedQuantity || 0) * (l.unitCost || 0), 0));

  protected readonly totalQuantity = computed(() =>
    this.lines().reduce((s, l) => s + (l.orderedQuantity || 0), 0));

  protected readonly missingCost = computed(() =>
    this.lines().filter(l => !l.unitCost || l.unitCost <= 0).length);

  protected currencyCode(): string {
    return (this.form.controls.currency.value || 'PKR').toUpperCase();
  }

  protected invalid(name: 'branchId' | 'supplierId'): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || c.dirty);
  }

  // ---------------------------------------------------------------- inline "new supplier"
  protected readonly supplierModalOpen = signal(false);
  protected readonly savingSupplier = signal(false);
  protected readonly supplierError = signal<string | null>(null);
  protected readonly newSupplier = signal({ businessName: '', fullName: '', phone: '' });

  protected patchNewSupplier(key: 'businessName' | 'fullName' | 'phone', value: string): void {
    this.newSupplier.update(v => ({ ...v, [key]: value }));
    this.supplierError.set(null);
  }

  protected openSupplierModal(): void {
    this.newSupplier.set({ businessName: '', fullName: '', phone: '' });
    this.supplierError.set(null);
    this.supplierModalOpen.set(true);
  }

  protected closeSupplierModal(): void {
    if (this.savingSupplier()) return;
    this.supplierModalOpen.set(false);
  }

  protected saveNewSupplier(): void {
    const v = this.newSupplier();
    const business = v.businessName.trim();
    if (!business) { this.supplierError.set('Business name is required.'); return; }
    if (this.savingSupplier()) return;

    this.savingSupplier.set(true);
    // The contact's own name falls back to the business name — a one-man vegetable
    // supplier has no separate "contact person", and FullName is required server-side.
    this.customersApi.create({
      fullName: v.fullName.trim() || business,
      supplierBusinessName: business,
      phone: v.phone.trim() || null,
      email: null,
      notes: null,
      type: ContactType.Supplier
    }).subscribe({
      next: created => {
        this.savingSupplier.set(false);
        this.supplierModalOpen.set(false);
        this.suppliers.update(list => [...list, created]);
        this.form.controls.supplierId.setValue(created.id);
        this.form.controls.supplierId.markAsDirty();
        this.notify.success(`Supplier "${created.supplierBusinessName || created.fullName}" added.`);
      },
      error: err => {
        this.savingSupplier.set(false);
        this.supplierError.set(userMessage(err));
      }
    });
  }

  // ---------------------------------------------------------------- lifecycle
  protected receiveQty: Record<string, number> = {};
  protected receiveBillRef = '';
  protected receiveBillDate = '';
  protected receiveDueDate = '';

  constructor() {
    this.branchesApi.list().subscribe(list => {
      this.branches.set(list);
      // One branch is the common case — pre-select it rather than making the user pick.
      if (list.length === 1) this.form.controls.branchId.setValue(list[0].id);
    });
    this.productsApi.list({}).subscribe(list => this.products.set(list));
    this.unitsApi.list().subscribe(list => this.units.set(list));

    // Pull both Supplier and Both contact types
    this.customersApi.list({ type: ContactType.Supplier }).subscribe(a => {
      this.customersApi.list({ type: ContactType.Both }).subscribe(b => {
        const byId = new Map<string, CustomerDto>();
        a.concat(b).forEach(c => byId.set(c.id, c));
        this.suppliers.set([...byId.values()]);
      });
    });

    const routeId = this.route.snapshot.paramMap.get('id');
    if (routeId && routeId !== 'new') {
      this.id.set(routeId);
      this.loadPo(routeId);
    }
  }

  // ---------------------------------------------------------------- receiving
  /** Still owed on this line. */
  protected remaining(l: { orderedQuantity: number; receivedQuantity: number }): number {
    return Math.max(0, l.orderedQuantity - l.receivedQuantity);
  }

  protected pct(l: { orderedQuantity: number; receivedQuantity: number }): number {
    if (!l.orderedQuantity) return 0;
    return Math.min(100, (l.receivedQuantity / l.orderedQuantity) * 100);
  }

  /** Never let someone receive more than was ordered — the API rejects it anyway. */
  protected setReceive(lineId: string, value: unknown, max: number): void {
    const n = Number(value);
    this.receiveQty[lineId] = !n || n < 0 ? 0 : Math.min(n, max);
  }

  protected fillLine(l: { id: string; orderedQuantity: number; receivedQuantity: number }): void {
    this.receiveQty[l.id] = this.remaining(l);
  }

  /** The common case: the whole delivery turned up exactly as ordered. */
  protected receiveAll(p: PurchaseOrderDto): void {
    for (const l of p.lines) {
      const rem = this.remaining(l);
      if (rem > 0) this.receiveQty[l.id] = rem;
    }
  }

  protected clearReceive(): void { this.receiveQty = {}; }

  protected enteredLineCount(): number {
    return Object.values(this.receiveQty).filter(q => q > 0).length;
  }

  protected outstandingLineCount(p: PurchaseOrderDto): number {
    return p.lines.filter(l => this.remaining(l) > 0).length;
  }

  /** Value of what's about to be received, so the bill total isn't a surprise. */
  protected enteredValue(p: PurchaseOrderDto): number {
    return p.lines.reduce((sum, l) => sum + (this.receiveQty[l.id] || 0) * l.unitCost, 0);
  }

  loadPo(id: string): void {
    this.api.get(id).subscribe({
      next: p => { this.po.set(p); this.receiveQty = {}; },
      error: err => this.notify.error(userMessage(err))
    });
  }

  canReceive(p: PurchaseOrderDto): boolean {
    return p.status === PurchaseOrderStatus.Sent || p.status === PurchaseOrderStatus.PartialReceived;
  }

  create(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const validLines = this.lines().filter(l => l.productId && l.unitId && l.orderedQuantity > 0);
    if (validLines.length === 0) { this.notify.error('Add at least one item.'); return; }

    const raw = this.form.getRawValue();
    const received = this.mode() === PurchaseRecordMode.Received;
    const pay = received ? (Number(raw.payNowAmount) || 0) : 0;

    if (pay > this.totalAmount() + 0.001) {
      this.notify.error('The payment is more than this purchase comes to.');
      return;
    }

    this.saving.set(true);
    this.api.record({
      branchId: raw.branchId,
      supplierId: raw.supplierId,
      expectedDate: raw.expectedDate || null,
      currency: raw.currency.toUpperCase(),
      notes: raw.notes || null,
      lines: validLines.map(l => ({
        productId: l.productId, unitId: l.unitId,
        orderedQuantity: Number(l.orderedQuantity),
        unitCost: Number(l.unitCost),
        notes: l.notes || null,
        // Only sent when the buyer actually typed a new price, and only applied on
        // receipt — an order that hasn't arrived shouldn't move shelf prices.
        newSellingPrice: received && l.sellingPrice && l.sellingPrice > 0 ? l.sellingPrice : null
      } as PurchaseOrderLineInput)),
      mode: this.mode(),
      supplierBillReference: received ? (raw.supplierBillReference || null) : null,
      billDate: received ? (raw.billDate || null) : null,
      dueDate: received ? (raw.dueDate || null) : null,
      payNowAmount: pay > 0 ? pay : null,
      payMethod: pay > 0 ? raw.payMethod : null,
      payReference: pay > 0 ? (raw.payReference || null) : null
    }).subscribe({
      next: p => {
        this.notify.success(received
          ? `${p.number} recorded — stock in${pay > 0 ? `, ${pay.toFixed(2)} paid` : ''}.`
          : `Created ${p.number}.`);
        // Back to the list: buyers usually raise several in a row, and the one they
        // just made is the top row there anyway.
        this.router.navigate(['/purchase-orders']);
      },
      error: err => {
        this.saving.set(false);
        if (!applyServerErrors(this.form, err)) this.notify.error(userMessage(err));
      }
    });
  }

  send(p: PurchaseOrderDto): void {
    if (!confirm(`Send ${p.number} to ${p.supplierName}?`)) return;
    this.api.send(p.id).subscribe({
      next: () => { this.notify.success('Sent.'); this.loadPo(p.id); },
      error: err => this.notify.error(userMessage(err))
    });
  }

  cancel(p: PurchaseOrderDto): void {
    if (!confirm(`Cancel ${p.number}?`)) return;
    this.api.cancel(p.id).subscribe({
      next: () => { this.notify.success('Cancelled.'); this.loadPo(p.id); },
      error: err => this.notify.error(userMessage(err))
    });
  }

  receive(p: PurchaseOrderDto): void {
    const lines: ReceiveLineInput[] = Object.entries(this.receiveQty)
      .filter(([, q]) => q > 0)
      .map(([lineId, quantity]) => ({ lineId, quantity: Number(quantity) }));
    if (lines.length === 0) { this.notify.error('Enter quantities to receive.'); return; }

    this.receiving.set(true);
    this.api.receive(p.id, {
      supplierBillReference: this.receiveBillRef.trim() || null,
      billDate: this.receiveBillDate || null,
      dueDate: this.receiveDueDate || null,
      lines
    }).subscribe({
      next: updated => {
        this.receiving.set(false);
        this.po.set(updated);
        this.receiveQty = {};
        this.notify.success(`Received. Status: ${updated.statusName}.`);
      },
      error: err => {
        this.receiving.set(false);
        this.notify.error(userMessage(err));
      }
    });
  }
}
