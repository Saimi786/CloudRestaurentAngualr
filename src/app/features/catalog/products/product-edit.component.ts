import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { BranchesApi } from '../../../core/api/branches.api';
import { BrandsApi } from '../../../core/api/brands.api';
import { CategoriesApi } from '../../../core/api/categories.api';
import { ModifierGroupsApi } from '../../../core/api/modifier-groups.api';
import { ProductsApi } from '../../../core/api/products.api';
import { SettingsApi } from '../../../core/api/settings.api';
import { TaxRatesApi } from '../../../core/api/tax-rates.api';
import { UnitGroupsApi } from '../../../core/api/unit-groups.api';
import { UnitsApi } from '../../../core/api/units.api';
import { applyServerErrors, userMessage } from '../../../core/errors/problem-details.helper';
import {
  BranchDto,
  BrandDto,
  CategoryDto,
  ModifierGroupSummaryDto,
  ProductBarcodeDto,
  ProductType,
  TaxRateDto,
  UnitDto,
  UnitGroupDto
} from '../../../core/models';
import { NotificationService } from '../../../core/notifications/notification.service';
import { VerticalService } from '../../../core/vertical/vertical.service';

@Component({
  selector: 'app-product-edit',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <header class="pe-header">
      <div class="pe-header-text">
        <a class="pe-breadcrumb" routerLink="/catalog/products">
          <span class="crumb-eyebrow">CATALOG</span>
          <span class="crumb-sep">›</span>
          <span>Products</span>
          <span class="crumb-sep">›</span>
          <span class="crumb-current">{{ isEdit() ? 'Edit' : 'New' }}</span>
        </a>
        <h1>{{ isEdit() ? (form.controls.name.value || 'Edit product') : 'New product' }}</h1>
        <p class="pe-subtitle">
          @if (isEdit()) {
            Update menu item details, pricing, inventory, and POS behaviour.
          } @else {
            Add a menu item or SKU — this is what shows up on the POS, receipts, and inventory reports.
          }
        </p>
      </div>
      <div class="pe-header-actions">
        <a class="btn btn-ghost" routerLink="/catalog/products">← Back to list</a>
      </div>
    </header>

    <form [formGroup]="form" (ngSubmit)="submit()" class="pe-layout">
      <main class="pe-main">

        <!-- 1. Basics -->
        <section class="form-card">
          <div class="card-head step-head">
            <div class="step-num">1</div>
            <div class="step-meta">
              <span class="step-eyebrow">Step 1 · Basics</span>
              <h2 class="step-title">Name and classification</h2>
              <p class="step-sub">How this item is named, classified, and taxed.</p>
            </div>
          </div>
          <div class="card-body">
            <div class="form-grid">
              <div class="field span-full" [class.invalid]="invalid('name')">
                <label>Name</label>
                <input formControlName="name" placeholder="e.g. Cheese Burger" />
                @if (invalid('name')) { <div class="field-error">{{ errorOf('name') }}</div> }
              </div>
            </div>

            <div class="form-grid">
              <div class="field" [class.invalid]="invalid('categoryId')">
                <label>Category</label>
                <div class="input-with-add">
                  <select formControlName="categoryId">
                    <option value="">— select —</option>
                    @for (c of categories(); track c.id) {
                      <option [value]="c.id">{{ c.name }}</option>
                    }
                  </select>
                  <button type="button" class="add-inline-btn" (click)="openCategoryModal()"
                          title="Add new category" aria-label="Add new category">+</button>
                </div>
                @if (invalid('categoryId')) { <div class="field-error">{{ errorOf('categoryId') }}</div> }
              </div>
              <div class="field">
                <label>Type</label>
                <select formControlName="type">
                  <option [value]="0">Goods</option>
                  <option [value]="1">Service</option>
                  <option [value]="2">Combo</option>
                  @if (vertical.can('modifiers')) {
                    <option [value]="3">Modifier</option>
                  }
                </select>
              </div>
            </div>

            <div class="form-grid">
              <div class="field" [class.invalid]="invalid('unitId')">
                <label>Unit</label>
                <div class="input-with-add">
                  <select formControlName="unitId">
                    <option value="">— select —</option>
                    @for (u of units(); track u.id) {
                      <option [value]="u.id">{{ u.code }} — {{ u.name }}</option>
                    }
                  </select>
                  <button type="button" class="add-inline-btn" (click)="openUnitModal()"
                          title="Add new unit" aria-label="Add new unit">+</button>
                </div>
                @if (invalid('unitId')) { <div class="field-error">{{ errorOf('unitId') }}</div> }
              </div>
              <div class="field">
                <label>Brand</label>
                <div class="input-with-add">
                  <select formControlName="brandId">
                    <option value="">— none —</option>
                    @for (b of brands(); track b.id) {
                      <option [value]="b.id">{{ b.name }}</option>
                    }
                  </select>
                  <button type="button" class="add-inline-btn" (click)="openBrandModal()"
                          title="Add new brand" aria-label="Add new brand">+</button>
                </div>
              </div>
              <div class="field">
                <label>Tax Rate</label>
                <select formControlName="taxRateId">
                  <option value="">— default —</option>
                  @for (t of taxRates(); track t.id) {
                    <option [value]="t.id">{{ t.name }} · {{ t.percentage }}%</option>
                  }
                </select>
              </div>
            </div>
          </div>
        </section>

        <!-- 2. Barcodes -->
        <section class="form-card">
          <div class="card-head step-head">
            <div class="step-num">2</div>
            <div class="step-meta">
              <span class="step-eyebrow">Step 2 · Barcodes</span>
              <h2 class="step-title">One product, many codes</h2>
              <p class="step-sub">
                Supplier EAN, in-house label, hand-typed code. The <em>primary</em> code lands on receipts and labels;
                any of them resolves on a POS scan.
                @if (!isEdit()) {
                  <strong> Added codes save automatically when you create the product.</strong>
                }
              </p>
            </div>
          </div>
          <div class="card-body">
            <div class="barcode-add">
              <input type="text"
                     placeholder="Scan or type a barcode then press Enter"
                     [value]="newBarcode()"
                     (input)="newBarcode.set($any($event.target).value)"
                     (keydown.enter)="$event.preventDefault(); addBarcode()" />
              <button type="button" class="btn btn-primary" (click)="addBarcode()" [disabled]="!newBarcode().trim()">
                + Add
              </button>
            </div>

            @if (barcodes().length === 0) {
              <div class="muted" style="padding:0.5rem 0;">No barcodes attached yet.</div>
            } @else {
              <ul class="barcode-list">
                @for (b of barcodes(); track b.code) {
                  <li class="barcode-row" [class.primary]="b.isPrimary">
                    <label class="primary-pick">
                      <input type="radio" name="primary-barcode"
                             [checked]="b.isPrimary"
                             (change)="setPrimary(b.code)" />
                      <span class="badge" [class.badge-active]="b.isPrimary">
                        {{ b.isPrimary ? 'Primary' : 'Make primary' }}
                      </span>
                    </label>
                    <span class="mono">{{ b.code }}</span>
                    <button type="button" class="btn btn-sm btn-danger" (click)="removeBarcode(b.code)">
                      Remove
                    </button>
                  </li>
                }
              </ul>
            }

            @if (isEdit()) {
              <div class="form-actions" style="margin-top:0.75rem;">
                <button type="button" class="btn btn-primary"
                        [disabled]="savingBarcodes() || !barcodesDirty()"
                        (click)="saveBarcodes()">
                  {{ savingBarcodes() ? 'Saving…' : 'Save barcodes' }}
                </button>
                @if (barcodesDirty()) {
                  <button type="button" class="btn" (click)="resetBarcodes()">Discard changes</button>
                }
              </div>
            }
          </div>
        </section>

        <!-- 3. Pricing -->
        <section class="form-card">
          <div class="card-head step-head">
            <div class="step-num">3</div>
            <div class="step-meta">
              <span class="step-eyebrow">Step 3 · Pricing <span class="currency-chip">{{ tenantCurrency() }}</span></span>
              <h2 class="step-title">What it costs and what it sells for</h2>
              <p class="step-sub">Sale price hits the receipt; cost price drives profit reports and stays internal.</p>
            </div>
          </div>
          <div class="card-body">
            <div class="form-grid">
              <div class="field" [class.invalid]="invalid('basePriceAmount')">
                <label>Sale price</label>
                <div class="input-with-suffix">
                  <input type="number" step="0.01" min="0" formControlName="basePriceAmount" />
                  <span class="suffix">{{ tenantCurrency() }}</span>
                </div>
                @if (invalid('basePriceAmount')) { <div class="field-error">{{ errorOf('basePriceAmount') }}</div> }
              </div>
              <div class="field">
                <label>Cost price <span class="opt">optional</span></label>
                <div class="input-with-suffix">
                  <input type="number" step="0.01" min="0" formControlName="costPriceAmount" placeholder="0.00" />
                  <span class="suffix">{{ tenantCurrency() }}</span>
                </div>
              </div>
            </div>
            <p class="card-foot-note">
              Currency is set tenant-wide in <strong>Settings → General</strong>.
            </p>
          </div>
        </section>

        <!-- 4. Inventory & Logistics -->
        <section class="form-card span-2">
          <div class="card-head step-head">
            <div class="step-num">4</div>
            <div class="step-meta">
              <span class="step-eyebrow">Step 4 · Inventory &amp; logistics</span>
              <h2 class="step-title">Stock thresholds, weight, and image</h2>
              <p class="step-sub">Reorder point fires the low-stock alert; the image lands on the POS tile and the receipt.</p>
            </div>
          </div>
          <div class="card-body">
            <div class="form-grid">
              <div class="field">
                <label>Reorder point</label>
                <input type="number" step="0.01" min="0" formControlName="reorderPoint" placeholder="—" />
              </div>
              <div class="field">
                <label>Weight</label>
                <input type="number" step="0.001" min="0" formControlName="weight" placeholder="—" />
              </div>
            </div>

            <div class="form-grid">
              <div class="field span-full">
                <label>Product image</label>
                @if (!isEdit()) {
                  <p class="card-foot-note" style="margin-top:0.25rem;">
                    Save the product first — you can upload an image after it's created.
                  </p>
                } @else {
                  <div class="image-uploader">
                    <div class="thumb">
                      @if (imagePreview()) {
                        <img [src]="imagePreview()!" alt="Product image" />
                      } @else {
                        <span class="placeholder">No image</span>
                      }
                    </div>
                    <div class="upload-actions">
                      <input #fileInput type="file" accept="image/png,image/jpeg,image/webp,image/gif"
                             hidden (change)="onImageChosen($event)" />
                      <button type="button" class="btn" (click)="fileInput.click()" [disabled]="uploadingImage()">
                        {{ uploadingImage() ? 'Uploading…' : (imagePreview() ? 'Replace image' : 'Choose image') }}
                      </button>
                      @if (imagePreview()) {
                        <button type="button" class="btn btn-danger" (click)="removeImage()" [disabled]="uploadingImage()">
                          Remove
                        </button>
                      }
                      <small class="muted">JPG, PNG, WEBP or GIF — up to 5 MB.</small>
                    </div>
                  </div>
                }
              </div>
            </div>

            <div class="form-grid">
              <div class="field span-full" [class.invalid]="invalid('description')">
                <label>Description</label>
                <textarea formControlName="description" rows="3" placeholder="Short menu description shown on the receipt and POS tile (optional)."></textarea>
              </div>
            </div>
          </div>
        </section>

        <!-- 5. Availability -->
        <section class="form-card">
          <div class="card-head step-head">
            <div class="step-num">5</div>
            <div class="step-meta">
              <span class="step-eyebrow">Step 5 · Availability</span>
              <h2 class="step-title">Where this item shows up</h2>
              <p class="step-sub">Toggle the channels and behaviours that apply.</p>
            </div>
          </div>
          <div class="card-body">
            <div class="flag-grid">
              <label class="toggle-pill" [class.on]="form.controls.isTaxable.value">
                <input type="checkbox" formControlName="isTaxable" />
                <span class="dot"></span>
                Taxable
              </label>
              <label class="toggle-pill" [class.on]="form.controls.isSold.value">
                <input type="checkbox" formControlName="isSold" />
                <span class="dot"></span>
                Sold to customers
              </label>
              <label class="toggle-pill" [class.on]="form.controls.isPurchased.value">
                <input type="checkbox" formControlName="isPurchased" />
                <span class="dot"></span>
                Purchased from suppliers
              </label>
              <label class="toggle-pill" [class.on]="form.controls.isStockTracked.value">
                <input type="checkbox" formControlName="isStockTracked" />
                <span class="dot"></span>
                Stock-tracked
              </label>
              @if (form.controls.isStockTracked.value) {
                <label class="toggle-pill" [class.on]="form.controls.allowNegativeStock.value">
                  <input type="checkbox" formControlName="allowNegativeStock" />
                  <span class="dot"></span>
                  Allow selling below zero
                </label>
              }
            </div>
            <!-- Which outlets sell this. Defaults to all, so a new branch never opens
                 with an empty catalogue. -->
            @if (branches().length > 1) {
              <div class="branch-scope">
                <span class="bs-label">Available at</span>
                <div class="bs-options">
                  <label class="bs-radio" [class.on]="form.controls.availableAtAllBranches.value">
                    <input type="radio" [value]="true" formControlName="availableAtAllBranches" />
                    All locations
                  </label>
                  <label class="bs-radio" [class.on]="!form.controls.availableAtAllBranches.value">
                    <input type="radio" [value]="false" formControlName="availableAtAllBranches" />
                    Selected locations
                  </label>
                </div>

                @if (!form.controls.availableAtAllBranches.value) {
                  <div class="bs-branches">
                    @for (b of branches(); track b.id) {
                      <label class="toggle-pill" [class.on]="isBranchOn(b.id)">
                        <input type="checkbox" [checked]="isBranchOn(b.id)"
                               (change)="toggleBranch(b.id, $any($event.target).checked)" />
                        <span class="dot"></span>
                        {{ b.name }}
                      </label>
                    }
                  </div>
                  @if (selectedBranches().length === 0) {
                    <div class="field-error">Pick at least one location.</div>
                  }
                }
              </div>
            }

            @if (form.controls.isStockTracked.value) {
              <p class="card-foot-note">
                Leave <em>Allow selling below zero</em> on so a rush never stops the till — the
                cashier can still ring the item when the delivery hasn't been keyed in yet, and
                stock simply goes negative until it is. Switch it off for items worth protecting:
                the POS then refuses the line once there isn't enough on hand, naming what's short.
              </p>
            }
          </div>
        </section>

        <!-- 6. POS & Kitchen Printing -->
        <section class="form-card">
          <div class="card-head step-head">
            <div class="step-num">6</div>
            <div class="step-meta">
              @if (vertical.can('kot')) {
                <span class="step-eyebrow">Step 6 · POS &amp; kitchen printing</span>
                <h2 class="step-title">How it rings up and prints</h2>
                <p class="step-sub">
                  "Merge" controls whether the POS stacks duplicates; KOT toggles decide which kitchen printer
                  gets the line. Configure devices in <strong>Settings → Printers</strong>.
                </p>
              } @else {
                <span class="step-eyebrow">Step 6 · POS behaviour</span>
                <h2 class="step-title">How it rings up</h2>
                <p class="step-sub">
                  "Merge" controls whether the POS stacks duplicates of this item into one line
                  or lists them separately.
                </p>
              }
            </div>
          </div>
          <div class="card-body">
            <div class="flag-grid">
              <label class="toggle-pill" [class.on]="form.controls.mergeItem.value">
                <input type="checkbox" formControlName="mergeItem" />
                <span class="dot"></span>
                Merge item on POS
              </label>
              @if (vertical.can('kot')) {
                <label class="toggle-pill" [class.on]="form.controls.printOnKot1.value">
                  <input type="checkbox" formControlName="printOnKot1" />
                  <span class="dot"></span>
                  Print on KOT 1
                </label>
                <label class="toggle-pill" [class.on]="form.controls.printOnKot2.value">
                  <input type="checkbox" formControlName="printOnKot2" />
                  <span class="dot"></span>
                  Print on KOT 2
                </label>
              }
            </div>
            <p class="card-foot-note">
              With <em>Merge item</em> off, ringing the same product twice adds two separate rows on the ticket
              instead of incrementing the quantity — useful for items that need individual notes or modifiers.
            </p>
          </div>
        </section>

        <!-- 7. Modifier Groups (edit-only, restaurant vertical only) -->
        @if (isEdit() && vertical.can('modifiers')) {
          <section class="form-card span-2">
            <div class="card-head step-head">
              <div class="step-num">7</div>
              <div class="step-meta">
                <span class="step-eyebrow">Step 7 · Modifier groups</span>
                <h2 class="step-title">Customisations the customer can pick</h2>
                <p class="step-sub">Pick which modifier groups customers can choose from when ordering this item.</p>
              </div>
            </div>
            <div class="card-body">
              @if (loadingGroups()) {
                <span class="muted">Loading…</span>
              } @else if (allGroups().length === 0) {
                <div class="muted">
                  No modifier groups exist.
                  <a routerLink="/catalog/modifier-groups/new">Create one first</a>.
                </div>
              } @else {
                <div class="modgroup-grid">
                  @for (g of allGroups(); track g.id) {
                    <label class="modgroup-row">
                      <input type="checkbox"
                             [checked]="isAttached(g.id)"
                             (change)="toggleGroup(g.id, $any($event.target).checked)" />
                      <span>
                        <strong>{{ g.name }}</strong>
                        <small class="muted">
                          · {{ g.isRequired ? 'required' : 'optional' }}
                          · {{ g.minSelect }}–{{ g.maxSelect }}
                          · {{ g.modifierCount }} options
                        </small>
                      </span>
                    </label>
                  }
                </div>
                <div class="form-actions" style="margin-top:0.75rem;">
                  <button type="button" class="btn btn-primary" [disabled]="savingGroups()" (click)="saveGroups()">
                    {{ savingGroups() ? 'Saving…' : 'Save attachments' }}
                  </button>
                </div>
              }
            </div>
          </section>
        }
      </main>

      <aside class="pe-sidebar">
        <div class="summary-card">
          <div class="summary-thumb">
            @if (imagePreview()) {
              <img [src]="imagePreview()!" alt="Product image" />
            } @else {
              <div class="thumb-fallback">
                <span class="thumb-initial">{{ summaryInitial() }}</span>
              </div>
            }
          </div>

          <div class="summary-body">
            <div class="summary-name">{{ form.controls.name.value || 'Unnamed product' }}</div>
            @if (primaryBarcode(); as pb) {
              <div class="summary-sku mono">{{ pb }}</div>
            }

            <dl class="summary-meta">
              <div>
                <dt>Category</dt>
                <dd>{{ summaryCategory() || '—' }}</dd>
              </div>
              <div>
                <dt>Type</dt>
                <dd>{{ summaryType() }}</dd>
              </div>
            </dl>

            <div class="summary-price-row">
              <div>
                <span class="px-label">Sale</span>
                <span class="px-amount">
                  {{ form.controls.basePriceAmount.value || 0 }}
                  <small>{{ tenantCurrency() }}</small>
                </span>
              </div>
              @if (form.controls.costPriceAmount.value) {
                <div>
                  <span class="px-label">Cost</span>
                  <span class="px-amount cost">
                    {{ form.controls.costPriceAmount.value }}
                    <small>{{ tenantCurrency() }}</small>
                  </span>
                </div>
              }
            </div>

            <div class="summary-flags">
              @for (f of summaryFlags(); track f.label) {
                <span class="mini-pill" [class.on]="f.on">{{ f.label }}</span>
              }
            </div>

            @if (barcodes().length > 0) {
              <div class="summary-extras">
                <strong>{{ barcodes().length }}</strong> barcode{{ barcodes().length === 1 ? '' : 's' }} attached
              </div>
            }
          </div>

          <div class="summary-actions">
            <button type="submit" class="btn btn-primary btn-lg full-w" [disabled]="saving()">
              {{ saving() ? 'Saving…' : (isEdit() ? '✓ Save changes' : '+ Create product') }}
            </button>
            <a class="btn btn-ghost full-w" routerLink="/catalog/products">Cancel</a>
          </div>
        </div>
      </aside>
    </form>

    <!-- Quick "new category" modal — opened from the + beside the Category dropdown. -->
    @if (categoryModalOpen()) {
      <div class="modal-overlay" (click)="closeCategoryModal()">
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h2>New category</h2>
            <button type="button" class="modal-x" (click)="closeCategoryModal()" aria-label="Close">×</button>
          </div>
          <div class="modal-body">
            <div class="field" [class.invalid]="!!categoryError()">
              <label>Category name</label>
              <input #catNameInput type="text" placeholder="e.g. Beverages"
                     [value]="newCategoryName()"
                     (input)="newCategoryName.set($any($event.target).value); categoryError.set(null)"
                     (keydown.enter)="$event.preventDefault(); saveNewCategory()" />
              @if (categoryError()) { <div class="field-error">{{ categoryError() }}</div> }
            </div>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" (click)="closeCategoryModal()" [disabled]="savingCategory()">Cancel</button>
            <button type="button" class="btn btn-primary" (click)="saveNewCategory()"
                    [disabled]="savingCategory() || !newCategoryName().trim()">
              {{ savingCategory() ? 'Saving…' : 'Create & select' }}
            </button>
          </div>
        </div>
      </div>
    }

    <!-- Quick "new brand" modal — opened from the + beside the Brand dropdown. -->
    @if (brandModalOpen()) {
      <div class="modal-overlay" (click)="closeBrandModal()">
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h2>New brand</h2>
            <button type="button" class="modal-x" (click)="closeBrandModal()" aria-label="Close">×</button>
          </div>
          <div class="modal-body">
            <div class="field" [class.invalid]="!!brandError()">
              <label>Brand name</label>
              <input type="text" placeholder="e.g. Coca-Cola"
                     [value]="newBrandName()"
                     (input)="newBrandName.set($any($event.target).value); brandError.set(null)"
                     (keydown.enter)="$event.preventDefault(); saveNewBrand()" />
              @if (brandError()) { <div class="field-error">{{ brandError() }}</div> }
            </div>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" (click)="closeBrandModal()" [disabled]="savingBrand()">Cancel</button>
            <button type="button" class="btn btn-primary" (click)="saveNewBrand()"
                    [disabled]="savingBrand() || !newBrandName().trim()">
              {{ savingBrand() ? 'Saving…' : 'Create & select' }}
            </button>
          </div>
        </div>
      </div>
    }

    <!-- Quick "new unit" modal — a unit needs a group, code, name and conversion factor. -->
    @if (unitModalOpen()) {
      <div class="modal-overlay" (click)="closeUnitModal()">
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <h2>New unit</h2>
            <button type="button" class="modal-x" (click)="closeUnitModal()" aria-label="Close">×</button>
          </div>
          <div class="modal-body">
            <div class="field">
              <label>Unit group</label>
              <select [value]="unitForm().groupId"
                      (change)="patchUnitForm('groupId', $any($event.target).value)">
                <option value="">— select —</option>
                @for (g of unitGroups(); track g.id) {
                  <option [value]="g.id">{{ g.name }}</option>
                }
              </select>
              @if (unitGroups().length === 0) {
                <small class="warn">No unit groups exist yet — create one in Catalog → Unit Groups first.</small>
              } @else {
                <small>Conversion factor is relative to the group's base unit (base = 1).</small>
              }
            </div>
            <div class="form-grid">
              <div class="field">
                <label>Code</label>
                <input type="text" placeholder="KG" style="text-transform:uppercase;"
                       [value]="unitForm().code"
                       (input)="patchUnitForm('code', $any($event.target).value)" />
              </div>
              <div class="field">
                <label>Name</label>
                <input type="text" placeholder="Kilogram"
                       [value]="unitForm().name"
                       (input)="patchUnitForm('name', $any($event.target).value)" />
              </div>
              <div class="field">
                <label>Conversion factor</label>
                <input type="number" min="0.0001" step="any" placeholder="1"
                       [value]="unitForm().conversionFactor"
                       (input)="patchUnitForm('conversionFactor', $any($event.target).value)" />
              </div>
            </div>
            @if (unitError()) { <div class="field-error">{{ unitError() }}</div> }
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" (click)="closeUnitModal()" [disabled]="savingUnit()">Cancel</button>
            <button type="button" class="btn btn-primary" (click)="saveNewUnit()"
                    [disabled]="savingUnit() || unitGroups().length === 0">
              {{ savingUnit() ? 'Saving…' : 'Create & select' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .branch-scope {
      display: flex; flex-direction: column; gap: 0.5rem;
      padding: 0.85rem;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md);
      background: var(--c-surface-alt);
    }
    .bs-label {
      font-size: 0.68rem; font-weight: 700; letter-spacing: 0.07em;
      text-transform: uppercase; color: var(--c-text-muted);
    }
    .bs-options { display: flex; gap: 0.4rem; flex-wrap: wrap; }
    .bs-radio {
      display: inline-flex; align-items: center; gap: 0.4rem;
      padding: 0.4rem 0.75rem;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-pill);
      background: var(--c-surface); cursor: pointer;
      font-size: 0.85rem;
      &.on {
        border-color: var(--c-primary);
        color: var(--c-primary-active);
        font-weight: 600;
        background: var(--c-primary-soft);
      }
    }
    .bs-branches { display: flex; gap: 0.4rem; flex-wrap: wrap; }

    /* ============ Inline "add" affordance (Category +) ============ */
    .input-with-add {
      display: flex;
      gap: 0.4rem;
      align-items: stretch;

      select { flex: 1; min-width: 0; }
    }
    .add-inline-btn {
      flex: 0 0 auto;
      width: 38px;
      min-height: 38px;
      border: 1px solid var(--c-border-strong);
      border-radius: var(--radius-md);
      background: var(--c-surface);
      color: var(--c-primary);
      font-size: 1.25rem;
      font-weight: 600;
      line-height: 1;
      cursor: pointer;
      display: grid;
      place-items: center;
      transition: background var(--t-fast), border-color var(--t-fast), color var(--t-fast);

      &:hover {
        background: var(--c-primary-soft);
        border-color: var(--c-primary);
        color: var(--c-primary-active);
      }
      &:focus-visible { outline: none; box-shadow: var(--shadow-focus); }
    }

    /* ============ Quick-create modal ============ */
    .modal-overlay {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      display: grid;
      place-items: center;
      z-index: 1000;
      padding: 1rem;
      animation: overlay-in 0.12s ease-out;
    }
    @keyframes overlay-in { from { opacity: 0; } to { opacity: 1; } }
    .modal-card {
      background: var(--c-surface);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-xl);
      width: 100%;
      max-width: 420px;
      overflow: hidden;
      animation: modal-pop 0.14s ease-out;
    }
    @keyframes modal-pop {
      from { opacity: 0; transform: translateY(8px) scale(0.98); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
    .modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 1rem 1.25rem;
      border-bottom: 1px solid var(--c-divider);
      h2 { margin: 0; font-size: 1.05rem; }
    }
    .modal-x {
      border: none;
      background: none;
      font-size: 1.5rem;
      line-height: 1;
      cursor: pointer;
      color: var(--c-text-muted);
      padding: 0 0.25rem;
      &:hover { color: var(--c-text); }
    }
    .modal-body { padding: 1.25rem; }
    .modal-body small.warn { color: var(--c-warning-fg); font-weight: 500; }
    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
      padding: 0.85rem 1.25rem;
      border-top: 1px solid var(--c-divider);
      background: var(--c-surface-alt);
    }

    /* ============ Header ============ */
    .pe-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 1rem;
      padding-bottom: 1.25rem;
      margin-bottom: 1.5rem;
      border-bottom: 1px solid var(--c-divider);
    }
    .pe-header-text { min-width: 0; flex: 1; }
    .pe-header-text h1 {
      margin: 0.35rem 0 0.4rem;
      font-size: 1.65rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.15;
      color: var(--c-text);
    }
    .pe-subtitle {
      margin: 0;
      max-width: 56ch;
      color: var(--c-text-subtle);
      line-height: 1.45;
      font-size: 0.92rem;
    }
    .pe-breadcrumb {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font-size: 0.75rem;
      color: var(--c-text-subtle);
      text-decoration: none;
      transition: color var(--t-fast);
      &:hover { color: var(--c-primary); }
    }
    .crumb-eyebrow {
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--c-primary);
    }
    .crumb-sep { color: var(--c-border-strong); }
    .crumb-current { color: var(--c-text); font-weight: 500; }

    /* ============ Two-column layout ============ */
    .pe-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 320px;
      gap: 1.75rem;
      align-items: flex-start;
    }
    .pe-main {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1rem;
      min-width: 0;
      align-items: start;
    }
    /* Cards that need full-width get .span-2 (Inventory & Logistics has the image
       uploader; Modifier Groups appears alone on the last row). */
    .pe-main .form-card.span-2 { grid-column: 1 / -1; }
    @media (max-width: 880px) {
      .pe-main { grid-template-columns: 1fr; }
      .pe-main .form-card.span-2 { grid-column: auto; }
    }
    .pe-sidebar {
      position: sticky;
      top: 1rem;
      align-self: flex-start;
    }
    @media (max-width: 1100px) {
      .pe-layout { grid-template-columns: 1fr; }
      .pe-sidebar { position: static; }
    }

    /* ============ Step-numbered card headers ============ */
    .step-head {
      display: flex;
      align-items: flex-start;
      gap: 0.85rem;
      padding-bottom: 0.85rem;
    }
    .step-num {
      flex-shrink: 0;
      width: 34px;
      height: 34px;
      border-radius: 10px;
      background: linear-gradient(135deg, var(--c-primary), var(--c-primary-hover));
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 0.95rem;
      box-shadow: 0 4px 10px -3px rgba(99,102,241,0.45);
    }
    .step-meta { flex: 1; min-width: 0; }
    .step-eyebrow {
      display: block;
      font-size: 0.7rem;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--c-primary);
      margin-bottom: 0.15rem;
      .currency-chip {
        display: inline-block;
        margin-left: 0.35rem;
        padding: 0.05rem 0.4rem;
        border-radius: 999px;
        font-size: 0.65rem;
        letter-spacing: 0.04em;
        background: var(--c-primary-soft, rgba(99,102,241,0.1));
        color: var(--c-primary);
      }
    }
    .step-title {
      margin: 0 0 0.15rem;
      font-size: 1.05rem;
      font-weight: 600;
      letter-spacing: -0.01em;
      color: var(--c-text);
    }
    .step-sub {
      margin: 0;
      font-size: 0.83rem;
      color: var(--c-text-subtle);
      line-height: 1.45;
    }
    .card-foot-note {
      margin: 0.4rem 0 0;
      font-size: 0.78rem;
      color: var(--c-text-subtle);
      line-height: 1.4;
    }

    /* ============ Input refinements ============ */
    .input-with-suffix {
      position: relative;
      display: flex;
      align-items: center;
      input { padding-right: 3.25rem; }
      .suffix {
        position: absolute;
        right: 0.75rem;
        font-size: 0.78rem;
        font-weight: 600;
        color: var(--c-text-subtle);
        pointer-events: none;
        letter-spacing: 0.04em;
      }
    }
    .opt {
      margin-left: 0.35rem;
      font-size: 0.7rem;
      font-weight: 400;
      color: var(--c-text-subtle);
      text-transform: lowercase;
    }

    /* ============ Sticky summary sidebar ============ */
    .summary-card {
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-xs);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .summary-thumb {
      width: 100%;
      aspect-ratio: 16/10;
      background: var(--c-surface-alt);
      border-bottom: 1px solid var(--c-divider);
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      img { width: 100%; height: 100%; object-fit: cover; }
    }
    .thumb-fallback {
      width: 100%; height: 100%;
      display: flex; align-items: center; justify-content: center;
      background: linear-gradient(135deg, rgba(99,102,241,0.12), rgba(245,158,11,0.12));
    }
    .thumb-initial {
      font-size: 2.6rem;
      font-weight: 700;
      color: var(--c-primary);
      letter-spacing: -0.02em;
    }
    .summary-body { padding: 1rem 1.1rem 0.6rem; display: flex; flex-direction: column; gap: 0.6rem; }
    .summary-name {
      font-size: 1.1rem;
      font-weight: 700;
      letter-spacing: -0.01em;
      line-height: 1.2;
      color: var(--c-text);
    }
    .summary-sku {
      font-size: 0.78rem;
      color: var(--c-text-subtle);
      letter-spacing: 0.04em;
      font-family: ui-monospace, monospace;
    }
    .summary-meta {
      margin: 0.25rem 0 0;
      padding: 0;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.5rem 0.75rem;
      font-size: 0.78rem;
      > div { min-width: 0; }
      dt {
        font-size: 0.65rem;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--c-text-subtle);
        margin-bottom: 0.1rem;
      }
      dd {
        margin: 0;
        font-weight: 500;
        color: var(--c-text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    }
    .summary-price-row {
      margin-top: 0.4rem;
      padding-top: 0.6rem;
      border-top: 1px dashed var(--c-divider);
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem 1.25rem;
      .px-label {
        display: block;
        font-size: 0.65rem;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--c-text-subtle);
        margin-bottom: 0.1rem;
      }
      .px-amount {
        font-size: 1.15rem;
        font-weight: 700;
        color: var(--c-text);
        letter-spacing: -0.01em;
        small { font-size: 0.65rem; font-weight: 500; color: var(--c-text-subtle); margin-left: 0.25rem; }
        &.cost { color: var(--c-text-subtle); font-weight: 600; font-size: 1rem; }
      }
    }
    .summary-flags {
      display: flex;
      flex-wrap: wrap;
      gap: 0.3rem;
      margin-top: 0.25rem;
    }
    .mini-pill {
      font-size: 0.68rem;
      font-weight: 600;
      letter-spacing: 0.02em;
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
      background: var(--c-surface-alt);
      color: var(--c-text-subtle);
      border: 1px solid var(--c-border);
      &.on {
        background: var(--c-success-soft);
        color: var(--c-success-fg, var(--c-success));
        border-color: transparent;
      }
    }
    .summary-extras {
      margin-top: 0.35rem;
      padding-top: 0.5rem;
      border-top: 1px dashed var(--c-divider);
      font-size: 0.78rem;
      color: var(--c-text-subtle);
      strong { color: var(--c-text); }
    }
    .summary-actions {
      padding: 0.85rem 1.1rem 1.1rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      background: linear-gradient(180deg, transparent, var(--c-surface-alt));
      border-top: 1px solid var(--c-divider);
    }
    .full-w { width: 100%; justify-content: center; }

    /* Flag-row: a wrapping row of toggle-pills (defined in global styles.scss). */
    .flag-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 0.55rem;
    }

    /* Modifier-groups picker still lives outside the main form-card; restyle it
       to feel consistent with the new card system. */
    .modgroup-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 0.55rem;
    }
    .modgroup-row {
      display: flex;
      gap: 0.6rem;
      align-items: flex-start;
      padding: 0.65rem 0.85rem;
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md);
      cursor: pointer;
      transition: all var(--t-fast);
      &:hover { background: var(--c-surface-hover); border-color: var(--c-border-strong); }
      input { accent-color: var(--c-primary); margin-top: 0.2rem; }
      small { display: block; margin-top: 0.15rem; color: var(--c-text-subtle); }
    }

    /* Image upload widget. Two-column on desktop (thumb + actions), stacks below 480px. */
    .image-uploader {
      display: grid;
      grid-template-columns: 140px 1fr;
      gap: 1rem;
      align-items: start;
      margin-top: 0.35rem;
    }
    .image-uploader .thumb {
      width: 140px;
      height: 140px;
      border-radius: var(--radius-md);
      border: 1px dashed var(--c-border-strong);
      background: var(--c-surface-alt);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      img { width: 100%; height: 100%; object-fit: cover; }
      .placeholder { color: var(--c-text-subtle); font-size: 0.8rem; }
    }
    .image-uploader .upload-actions {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      align-items: flex-start;
      small { color: var(--c-text-subtle); }
    }
    @media (max-width: 480px) {
      .image-uploader { grid-template-columns: 1fr; }
    }

    .barcode-add {
      display: flex; gap: 0.5rem; align-items: center;
      input {
        flex: 1;
        padding: 0.55rem 0.75rem;
        font-family: ui-monospace, monospace;
        border: 1px solid var(--c-border);
        border-radius: var(--radius-md);
        background: var(--c-surface);
        &:focus { outline: none; border-color: var(--c-primary); box-shadow: 0 0 0 3px rgba(99,102,241,0.12); }
      }
    }
    .barcode-list {
      list-style: none; margin: 0.75rem 0 0; padding: 0;
      display: flex; flex-direction: column; gap: 0.4rem;
    }
    .barcode-row {
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: 0.75rem;
      align-items: center;
      padding: 0.55rem 0.75rem;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md);
      background: var(--c-surface);
      &.primary { border-color: var(--c-success); background: var(--c-success-soft); }
      .mono { font-family: ui-monospace, monospace; font-size: 0.95rem; }
      .primary-pick {
        display: flex; align-items: center; gap: 0.4rem; cursor: pointer;
        input { accent-color: var(--c-success); }
        .badge { font-size: 0.7rem; }
      }
    }
  `]
})
export class ProductEditComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ProductsApi);
  private readonly categoriesApi = inject(CategoriesApi);
  private readonly unitsApi = inject(UnitsApi);
  private readonly brandsApi = inject(BrandsApi);
  private readonly taxRatesApi = inject(TaxRatesApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly branchesApi = inject(BranchesApi);

  /** Outlets this tenant runs; the "available at" picker only appears with more than one. */
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly selectedBranches = signal<string[]>([]);

  protected isBranchOn(id: string): boolean { return this.selectedBranches().includes(id); }

  protected toggleBranch(id: string, on: boolean): void {
    this.selectedBranches.update(list =>
      on ? [...new Set([...list, id])] : list.filter(x => x !== id));
  }

  /** Hides kitchen-only fields when the tenant isn't a restaurant. */
  protected readonly vertical = inject(VerticalService);

  protected readonly id = signal<string | null>(null);
  protected readonly isEdit = computed(() => this.id() !== null);
  protected readonly saving = signal(false);
  protected readonly categories = signal<CategoryDto[]>([]);

  // Quick "new category" modal state (opened from the + beside the dropdown).
  protected readonly categoryModalOpen = signal(false);
  protected readonly newCategoryName = signal('');
  protected readonly savingCategory = signal(false);
  protected readonly categoryError = signal<string | null>(null);

  // Quick "new brand" modal state.
  protected readonly brandModalOpen = signal(false);
  protected readonly newBrandName = signal('');
  protected readonly savingBrand = signal(false);
  protected readonly brandError = signal<string | null>(null);

  // Quick "new unit" modal state — a unit needs a group, code, name, and factor.
  private readonly unitGroupsApi = inject(UnitGroupsApi);
  protected readonly unitGroups = signal<UnitGroupDto[]>([]);
  protected readonly unitModalOpen = signal(false);
  protected readonly savingUnit = signal(false);
  protected readonly unitError = signal<string | null>(null);
  protected readonly unitForm = signal<{ groupId: string; code: string; name: string; conversionFactor: string }>(
    { groupId: '', code: '', name: '', conversionFactor: '1' });
  protected readonly units = signal<UnitDto[]>([]);
  protected readonly brands = signal<BrandDto[]>([]);
  protected readonly taxRates = signal<TaxRateDto[]>([]);

  // Modifier-group section state (only used in edit mode)
  private readonly modifierGroupsApi = inject(ModifierGroupsApi);
  protected readonly allGroups = signal<ModifierGroupSummaryDto[]>([]);
  protected readonly attachedGroupIds = signal<Set<string>>(new Set());
  protected readonly loadingGroups = signal(true);
  protected readonly savingGroups = signal(false);

  protected readonly form = this.fb.nonNullable.group({
    categoryId: ['', [Validators.required]],
    unitId: ['', [Validators.required]],
    brandId: [''],
    taxRateId: [''],
    // SKU is no longer surfaced in the form — it's an internal identifier that
    // gets auto-generated from the name + a short random suffix when missing.
    // Kept on the form so the existing patchValue/edit flow can still load it.
    sku: ['', [Validators.maxLength(50)]],
    name: ['', [Validators.required, Validators.maxLength(200)]],
    description: ['', [Validators.maxLength(2000)]],
    basePriceAmount: [0, [Validators.required, Validators.min(0)]],
    costPriceAmount: [null as number | null, [Validators.min(0)]],
    type: [ProductType.Goods, [Validators.required]],
    imageUrl: ['', [Validators.maxLength(500)]],
    reorderPoint: [null as number | null, [Validators.min(0)]],
    weight: [null as number | null, [Validators.min(0)]],
    isTaxable: [true],
    isSold: [true],
    isPurchased: [true],
    isStockTracked: [false],
    allowNegativeStock: [true],
    mergeItem: [true],
    printOnKot1: [false],
    printOnKot2: [false],
    availableAtAllBranches: [true]
  });

  // Currency is set tenant-wide in Business Settings, not per-product. Fetched
  // once on init and shown next to the Pricing header so the user can confirm
  // which currency the amounts they're typing will be saved in.
  private readonly settingsApi = inject(SettingsApi);
  protected readonly tenantCurrency = signal<string>('PKR');

  // Image preview shown above the upload button. Mirrors the saved ImageUrl on
  // load and updates immediately after a successful upload — keeps the form
  // from needing a full re-fetch just to refresh the thumb.
  protected readonly imagePreview = signal<string | null>(null);
  protected readonly uploadingImage = signal(false);

  // Live preview powering the sticky sidebar. Pulls the form's current values
  // (signal-form integration is on a separate branch — for now toJSON
  // through form.value isn't reactive: computed() only re-runs when a SIGNAL it read
  // changes, and a FormControl is not a signal — a computed() that reads one evaluates
  // once and then never again. Everything derived from the form therefore depends on
  // this signal instead, which valueChanges keeps current.
  private readonly formValue = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.getRawValue())),
    { initialValue: this.form.getRawValue() });

  private readonly categoriesById = computed(() =>
    new Map(this.categories().map(c => [c.id, c.name])));
  protected readonly summaryCategory = computed(() => {
    const id = this.formValue().categoryId;
    return id ? this.categoriesById().get(id) ?? null : null;
  });
  protected readonly summaryType = computed(() => {
    // A <select> hands back a string even when the control was seeded with a number.
    const t = Number(this.formValue().type);
    return t === 1 ? 'Service' : t === 2 ? 'Combo' : t === 3 ? 'Modifier' : 'Goods';
  });
  protected readonly summaryInitial = computed(() => {
    const n = this.formValue().name?.trim();
    return n ? n.charAt(0).toUpperCase() : '?';
  });
  protected readonly primaryBarcode = computed(() => {
    const primary = this.barcodes().find(b => b.isPrimary);
    return primary?.code ?? null;
  });
  protected readonly summaryFlags = computed(() => {
    const v = this.formValue();
    return [
      { label: 'Taxable', on: !!v.isTaxable },
      { label: 'Sold', on: !!v.isSold },
      { label: 'Purchased', on: !!v.isPurchased },
      { label: 'Stock', on: !!v.isStockTracked },
      { label: 'Oversell', on: !!v.allowNegativeStock },
      { label: 'Merge', on: !!v.mergeItem },
      ...(this.vertical.can('kot')
        ? [{ label: 'KOT 1', on: !!v.printOnKot1 }, { label: 'KOT 2', on: !!v.printOnKot2 }]
        : []),
    ];
  });

  // Barcodes — local working set plus the server-side baseline. Dirty bit lets
  // us hide the Save button when nothing's pending.
  protected readonly barcodes = signal<ProductBarcodeDto[]>([]);
  private barcodesBaseline: ProductBarcodeDto[] = [];
  protected readonly newBarcode = signal('');
  protected readonly savingBarcodes = signal(false);
  protected readonly barcodesDirty = computed(() => {
    const cur = this.barcodes();
    if (cur.length !== this.barcodesBaseline.length) return true;
    const byCode = new Map(this.barcodesBaseline.map(b => [b.code, b.isPrimary]));
    return cur.some(b => byCode.get(b.code) !== b.isPrimary);
  });

  constructor() {
    // Only offered when the tenant actually has more than one outlet.
    this.branchesApi.list().subscribe({
      next: list => this.branches.set(list),
      error: () => this.branches.set([])
    });

    this.categoriesApi.list().subscribe(list => this.categories.set(list));
    this.unitsApi.list().subscribe(list => {
      this.units.set(list);
      // Default a new product's unit to Pieces (PCS) — the most common case —
      // unless the user has already picked one (or we're loading an existing product).
      if (!this.isEdit() && !this.form.controls.unitId.value) {
        const pcs = list.find(u => u.code?.toUpperCase() === 'PCS');
        if (pcs) this.form.controls.unitId.setValue(pcs.id);
      }
    });
    this.brandsApi.list().subscribe({ next: list => this.brands.set(list), error: () => {} });
    this.taxRatesApi.list().subscribe({ next: list => this.taxRates.set(list), error: () => {} });
    this.settingsApi.getBusiness().subscribe({
      next: s => this.tenantCurrency.set(s.defaultCurrency || 'PKR'),
      error: () => {} // fall back to PKR default
    });

    const routeId = this.route.snapshot.paramMap.get('id');
    if (routeId && routeId !== 'new') {
      this.id.set(routeId);
      this.api.get(routeId).subscribe(p => {
        this.form.patchValue({
          categoryId: p.categoryId,
          unitId: p.unitId,
          brandId: p.brandId ?? '',
          taxRateId: p.taxRateId ?? '',
          sku: p.sku ?? '',
          name: p.name,
          description: p.description ?? '',
          basePriceAmount: p.basePriceAmount,
          costPriceAmount: p.costPriceAmount,
          type: p.type,
          imageUrl: p.imageUrl ?? '',
          reorderPoint: p.reorderPoint,
          weight: p.weight,
          isTaxable: p.isTaxable,
          isSold: p.isSold,
          isPurchased: p.isPurchased,
          isStockTracked: p.isStockTracked,
          allowNegativeStock: p.allowNegativeStock ?? true,
          mergeItem: p.mergeItem,
          printOnKot1: p.printOnKot1,
          printOnKot2: p.printOnKot2,
          availableAtAllBranches: p.isAvailableAtAllBranches ?? true
        });
        this.selectedBranches.set(p.branchIds ?? []);
        // Surface the product's existing currency so the header reflects it
        // (overrides the tenant default when they differ — rare but possible
        // for legacy rows created before settings were locked in).
        if (p.basePriceCurrency) this.tenantCurrency.set(p.basePriceCurrency);
        this.setBarcodeBaseline(p.barcodes ?? []);
      });
      this.api.get(routeId).subscribe(p => this.imagePreview.set(this.absoluteImageUrl(p.imageUrl)));
      // Modifier endpoints are restaurant-only server-side, so a retail tenant must not
      // ask for them — the panel is hidden for them anyway.
      if (this.vertical.can('modifiers')) this.loadModifierGroups(routeId);
    }
  }

  // ---- Quick-create category modal ----
  openCategoryModal(): void {
    this.newCategoryName.set('');
    this.categoryError.set(null);
    this.categoryModalOpen.set(true);
  }

  closeCategoryModal(): void {
    if (this.savingCategory()) return;
    this.categoryModalOpen.set(false);
  }

  saveNewCategory(): void {
    const name = this.newCategoryName().trim();
    if (!name) { this.categoryError.set('Required.'); return; }
    if (this.savingCategory()) return;

    this.savingCategory.set(true);
    // Append to the end of the current list for a sensible default order.
    this.categoriesApi.create({ name, displayOrder: this.categories().length }).subscribe({
      next: created => {
        this.savingCategory.set(false);
        this.categoryModalOpen.set(false);
        // Add to the dropdown and select it immediately.
        this.categories.update(list => [...list, created]);
        this.form.controls.categoryId.setValue(created.id);
        this.form.controls.categoryId.markAsDirty();
        this.notify.success(`Category "${created.name}" added.`);
      },
      error: err => {
        this.savingCategory.set(false);
        this.categoryError.set(userMessage(err));
      }
    });
  }

  // ---- Quick-create brand modal ----
  openBrandModal(): void {
    this.newBrandName.set('');
    this.brandError.set(null);
    this.brandModalOpen.set(true);
  }

  closeBrandModal(): void {
    if (this.savingBrand()) return;
    this.brandModalOpen.set(false);
  }

  saveNewBrand(): void {
    const name = this.newBrandName().trim();
    if (!name) { this.brandError.set('Required.'); return; }
    if (this.savingBrand()) return;

    this.savingBrand.set(true);
    this.brandsApi.create({ name, description: null, imageUrl: null }).subscribe({
      next: created => {
        this.savingBrand.set(false);
        this.brandModalOpen.set(false);
        this.brands.update(list => [...list, created]);
        this.form.controls.brandId.setValue(created.id);
        this.form.controls.brandId.markAsDirty();
        this.notify.success(`Brand "${created.name}" added.`);
      },
      error: err => {
        this.savingBrand.set(false);
        this.brandError.set(userMessage(err));
      }
    });
  }

  // ---- Quick-create unit modal ----
  openUnitModal(): void {
    this.unitForm.set({ groupId: '', code: '', name: '', conversionFactor: '1' });
    this.unitError.set(null);
    // Load groups lazily the first time the modal is opened, then preselect one
    // (prefer "Count" — where PCS lives) so the field is never empty.
    if (this.unitGroups().length === 0) {
      this.unitGroupsApi.list().subscribe({
        next: list => { this.unitGroups.set(list); this.preselectUnitGroup(list); },
        error: err => this.unitError.set('Could not load unit groups: ' + userMessage(err))
      });
    } else {
      this.preselectUnitGroup(this.unitGroups());
    }
    this.unitModalOpen.set(true);
  }

  private preselectUnitGroup(groups: UnitGroupDto[]): void {
    const preferred = groups.find(g => g.name?.toLowerCase() === 'count') ?? groups[0];
    if (preferred) this.unitForm.update(f => ({ ...f, groupId: preferred.id }));
  }

  closeUnitModal(): void {
    if (this.savingUnit()) return;
    this.unitModalOpen.set(false);
  }

  patchUnitForm(key: 'groupId' | 'code' | 'name' | 'conversionFactor', value: string): void {
    this.unitForm.update(f => ({ ...f, [key]: value }));
    this.unitError.set(null);
  }

  saveNewUnit(): void {
    if (this.savingUnit()) return;
    const f = this.unitForm();
    const code = f.code.trim().toUpperCase();
    const name = f.name.trim();
    const factor = Number(f.conversionFactor);

    if (!f.groupId) { this.unitError.set('Pick a unit group.'); return; }
    if (!code) { this.unitError.set('Code is required.'); return; }
    if (!name) { this.unitError.set('Name is required.'); return; }
    if (!Number.isFinite(factor) || factor <= 0) { this.unitError.set('Conversion factor must be greater than 0.'); return; }

    this.savingUnit.set(true);
    this.unitsApi.create({ groupId: f.groupId, code, name, conversionFactor: factor }).subscribe({
      next: created => {
        this.savingUnit.set(false);
        this.unitModalOpen.set(false);
        this.units.update(list => [...list, created]);
        this.form.controls.unitId.setValue(created.id);
        this.form.controls.unitId.markAsDirty();
        this.notify.success(`Unit "${created.code}" added.`);
      },
      error: err => {
        this.savingUnit.set(false);
        this.unitError.set(userMessage(err));
      }
    });
  }

  private loadModifierGroups(productId: string): void {
    this.modifierGroupsApi.list().subscribe({
      next: list => this.allGroups.set(list),
      error: () => {}
    });
    this.modifierGroupsApi.getForProduct(productId).subscribe({
      next: attached => {
        this.attachedGroupIds.set(new Set(attached.map(g => g.id)));
        this.loadingGroups.set(false);
      },
      error: () => this.loadingGroups.set(false)
    });
  }

  isAttached(groupId: string): boolean {
    return this.attachedGroupIds().has(groupId);
  }

  toggleGroup(groupId: string, checked: boolean): void {
    const next = new Set(this.attachedGroupIds());
    if (checked) next.add(groupId); else next.delete(groupId);
    this.attachedGroupIds.set(next);
  }

  private setBarcodeBaseline(list: ProductBarcodeDto[]): void {
    this.barcodesBaseline = list.map(b => ({ ...b }));
    this.barcodes.set(list.map(b => ({ ...b })));
  }

  addBarcode(): void {
    const code = this.newBarcode().trim();
    if (!code) return;
    if (this.barcodes().some(b => b.code.toLowerCase() === code.toLowerCase())) {
      this.notify.info('That barcode is already attached.');
      return;
    }
    const list = this.barcodes();
    // Auto-promote first-added entry to primary so receipts always have one.
    const isPrimary = list.length === 0;
    this.barcodes.set([...list, { id: '', code, isPrimary }]);
    this.newBarcode.set('');
  }

  removeBarcode(code: string): void {
    const list = this.barcodes().filter(b => b.code !== code);
    // If the primary was removed, hand the badge to whoever's left at the top.
    if (list.length > 0 && !list.some(b => b.isPrimary)) list[0] = { ...list[0], isPrimary: true };
    this.barcodes.set(list);
  }

  setPrimary(code: string): void {
    this.barcodes.set(this.barcodes().map(b => ({ ...b, isPrimary: b.code === code })));
  }

  resetBarcodes(): void {
    this.barcodes.set(this.barcodesBaseline.map(b => ({ ...b })));
    this.newBarcode.set('');
  }

  saveBarcodes(): void {
    const productId = this.id();
    if (!productId) return;
    this.savingBarcodes.set(true);
    this.api.setBarcodes(productId, {
      barcodes: this.barcodes().map(b => ({ code: b.code, isPrimary: b.isPrimary }))
    }).subscribe({
      next: list => {
        this.savingBarcodes.set(false);
        this.setBarcodeBaseline(list);
        this.notify.success('Barcodes saved.');
      },
      error: err => {
        this.savingBarcodes.set(false);
        this.notify.error(userMessage(err));
      }
    });
  }

  onImageChosen(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const productId = this.id();
    if (!file || !productId) return;
    if (file.size > 5 * 1024 * 1024) {
      this.notify.error('Image must be 5 MB or smaller.');
      return;
    }
    this.uploadingImage.set(true);
    this.api.uploadImage(productId, file).subscribe({
      next: res => {
        this.uploadingImage.set(false);
        this.imagePreview.set(this.absoluteImageUrl(res.imageUrl));
        this.form.patchValue({ imageUrl: res.imageUrl });
        this.notify.success('Image uploaded.');
      },
      error: err => {
        this.uploadingImage.set(false);
        this.notify.error(userMessage(err));
      }
    });
  }

  removeImage(): void {
    const productId = this.id();
    if (!productId) return;
    if (!confirm('Remove this image?')) return;
    this.uploadingImage.set(true);
    const payload = { ...this.toUpdatePayload(), imageUrl: null as string | null };
    this.api.update({ id: productId, ...payload }).subscribe({
      next: () => {
        this.uploadingImage.set(false);
        this.imagePreview.set(null);
        this.form.patchValue({ imageUrl: '' });
        this.notify.success('Image removed.');
      },
      error: err => {
        this.uploadingImage.set(false);
        this.notify.error(userMessage(err));
      }
    });
  }

  // The API returns a relative path like "/uploads/products/<id>.jpg?v=…".
  // Render-time we prepend the API origin so <img> can resolve it directly.
  private absoluteImageUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    if (/^https?:\/\//i.test(url)) return url;
    // environment.apiBaseUrl looks like "http://localhost:5001/api/v1"; trim the /api/v1 suffix.
    const origin = environment.apiBaseUrl.replace(/\/api\/v\d+\/?$/, '');
    return `${origin}${url}`;
  }

  private toUpdatePayload() {
    const raw = this.form.getRawValue();
    // Currency comes from the tenant — products no longer carry their own.
    // Cost currency mirrors it whenever a cost amount is supplied.
    const currency = this.tenantCurrency().toUpperCase();

    // SKU is optional. Blank stays blank — the server stores null rather than an
    // invented code, and the unique index is filtered so any number of products
    // may have none.
    const sku = raw.sku.trim() || null;

    return {
      categoryId: raw.categoryId,
      unitId: raw.unitId,
      brandId: raw.brandId || null,
      taxRateId: raw.taxRateId || null,
      sku,
      name: raw.name.trim(),
      description: raw.description?.trim() || null,
      barcode: null as string | null,
      basePriceAmount: Number(raw.basePriceAmount),
      basePriceCurrency: currency,
      costPriceAmount: raw.costPriceAmount != null ? Number(raw.costPriceAmount) : null,
      costPriceCurrency: raw.costPriceAmount != null ? currency : null,
      type: Number(raw.type),
      imageUrl: raw.imageUrl?.trim() || null,
      hsnCode: null as string | null,
      reorderPoint: raw.reorderPoint != null ? Number(raw.reorderPoint) : null,
      weight: raw.weight != null ? Number(raw.weight) : null,
      isTaxable: raw.isTaxable,
      isSold: raw.isSold,
      isPurchased: raw.isPurchased,
      isStockTracked: raw.isStockTracked,
      allowNegativeStock: raw.allowNegativeStock,
      mergeItem: raw.mergeItem,
      printOnKot1: raw.printOnKot1,
      printOnKot2: raw.printOnKot2,
      availableAtAllBranches: raw.availableAtAllBranches,
      // Empty when unrestricted; the server clears the rows in that case anyway.
      branchIds: raw.availableAtAllBranches ? [] : this.selectedBranches()
    };
  }

  saveGroups(): void {
    const productId = this.id();
    if (!productId) return;
    this.savingGroups.set(true);
    this.modifierGroupsApi.setForProduct(productId, {
      modifierGroupIds: [...this.attachedGroupIds()]
    }).subscribe({
      next: () => { this.notify.success('Attachments saved.'); this.savingGroups.set(false); },
      error: err => { this.savingGroups.set(false); this.notify.error(userMessage(err)); }
    });
  }

  invalid(field: string): boolean {
    const c = this.form.get(field);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  errorOf(field: string): string {
    const c = this.form.get(field);
    if (!c?.errors) return '';
    if (c.errors['server']) return c.errors['server'];
    if (c.errors['required']) return 'Required.';
    if (c.errors['maxlength']) return 'Too long.';
    if (c.errors['min']) return 'Must be 0 or greater.';
    if (c.errors['pattern']) return field === 'basePriceCurrency'
      ? 'Must be a 3-letter currency code.'
      : 'Invalid format.';
    return 'Invalid.';
  }

  submit(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.saving.set(true);
    const body = this.toUpdatePayload();
    const isCreate = !this.isEdit();
    const pendingBarcodes = isCreate ? this.barcodes() : [];
    const obs = isCreate ? this.api.create(body) : this.api.update({ id: this.id()!, ...body });

    obs.subscribe({
      next: created => {
        // On create, attach any pre-entered barcodes immediately. We swallow
        // a failure here so the user still gets a created product even if the
        // barcode call somehow rejects (e.g. a code collided across products).
        const finish = (msg: string) => {
          this.notify.success(msg);
          this.router.navigate(['/catalog/products']);
        };
        if (isCreate && pendingBarcodes.length > 0 && created) {
          this.api.setBarcodes(created.id, {
            barcodes: pendingBarcodes.map(b => ({ code: b.code, isPrimary: b.isPrimary }))
          }).subscribe({
            next: () => finish('Product created with barcodes.'),
            error: err => {
              this.notify.error('Product saved, but barcodes failed: ' + userMessage(err));
              this.router.navigate(['/catalog/products', created.id]);
            }
          });
        } else {
          finish(isCreate ? 'Product created.' : 'Product updated.');
        }
      },
      error: err => {
        this.saving.set(false);
        if (!applyServerErrors(this.form, err)) this.notify.error(userMessage(err));
      }
    });
  }
}
