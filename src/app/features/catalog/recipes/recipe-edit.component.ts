import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormArray, FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ProductsApi } from '../../../core/api/products.api';
import { RecipesApi } from '../../../core/api/recipes.api';
import { UnitsApi } from '../../../core/api/units.api';
import { applyServerErrors, userMessage } from '../../../core/errors/problem-details.helper';
import { ProductDto, RecipeIngredientInput, RecipeStepInput, UnitDto } from '../../../core/models';
import { NotificationService } from '../../../core/notifications/notification.service';

@Component({
  selector: 'app-recipe-edit',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, DecimalPipe],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ isEdit() ? 'Edit recipe' : 'New recipe' }}</h1>
        <p class="muted">
          A recipe tells the system what one sale takes out of stock. Pick the dish, list what
          goes into it, and every sale deducts the ingredients automatically.
        </p>
      </div>
      <a class="btn" routerLink="/catalog/recipes">← Back</a>
    </div>

    <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack recipe-form">

      <!-- ============ 1 · The dish ============ -->
      <section class="form-card">
        <div class="card-head">
          <h2><span class="step-num">1</span> The dish</h2>
          <span class="card-sub">Which menu item this recipe produces, and how many portions one batch makes.</span>
        </div>
        <div class="card-body">
          <div class="form-grid">
            <div class="field span-2" [class.invalid]="invalidControl(form.controls.productId)">
              <label>Menu item</label>
              <select formControlName="productId">
                <option value="">— select a product —</option>
                @for (p of menuProducts(); track p.id) {
                  <option [value]="p.id">{{ label(p) }}</option>
                }
              </select>
              @if (isEdit()) {
                <small>Fixed once the recipe exists — create a new recipe to target a different dish.</small>
              } @else {
                <small>Only active products appear here.</small>
              }
              @if (invalidControl(form.controls.productId)) {
                <div class="field-error">{{ errorOf(form.controls.productId) }}</div>
              }
            </div>

            <div class="field" [class.invalid]="invalidControl(form.controls.batchYield)">
              <label>Portions per batch</label>
              <input type="number" min="0.0001" step="0.25" formControlName="batchYield" />
              <small>Quantities below are for one <strong>batch</strong>. A batch of 8 divides them by 8 per sale.</small>
            </div>

            <div class="field span-full">
              <label>Notes <span class="opt">optional</span></label>
              <input formControlName="notes" placeholder="Variant, chef's note, portioning reminder…" />
            </div>
          </div>
        </div>
      </section>

      <!-- ============ 2 · Ingredients ============ -->
      <section class="form-card">
        <div class="card-head">
          <h2><span class="step-num">2</span> Ingredients</h2>
          <span class="card-sub">
            Only stock-tracked products can be ingredients, and the unit must belong to the same
            group as the product's own unit — grams convert to kilograms, never to litres.
          </span>
        </div>
        <div class="card-body">

          @if (trackedProducts().length === 0 && !loadingProducts()) {
            <div class="callout warn">
              <strong>No stock-tracked products yet.</strong>
              Open a product such as Beef or Buns and switch on <em>Stock tracked</em> — until then
              there is nothing a recipe could deduct.
            </div>
          }

          @if (ingredientRows.length === 0) {
            <div class="empty-rows">
              <p><strong>No ingredients yet.</strong></p>
              <p class="muted">A recipe needs at least one line before it can be saved.</p>
              <button type="button" class="btn btn-primary btn-sm" (click)="addRow()">Add the first ingredient</button>
            </div>
          } @else {
            <div class="row-list">
              <div class="row-head">
                <span class="c-num">#</span>
                <span class="c-item">Ingredient</span>
                <span class="c-qty">Qty</span>
                <span class="c-unit">Unit</span>
                <span class="c-yield" title="Share of the raw ingredient that survives prep">Yield&nbsp;%</span>
                <span class="c-note">Note</span>
                <span class="c-act"></span>
              </div>

              <div formArrayName="ingredients">
                @for (row of ingredientRows; track $index; let i = $index) {
                  <div [formGroupName]="i" class="row"
                       [class.row-invalid]="rowFieldInvalid(i, 'ingredientProductId') || rowFieldInvalid(i, 'quantity') || rowFieldInvalid(i, 'unitId')">
                    <span class="c-num">{{ i + 1 }}</span>

                    <div class="c-item">
                      <label class="mobile-label">Ingredient</label>
                      <select formControlName="ingredientProductId" (change)="onIngredientProductChange(i)">
                        <option value="">— select —</option>
                        @for (p of trackedProducts(); track p.id) {
                          <option [value]="p.id">{{ label(p) }}</option>
                        }
                      </select>
                    </div>

                    <div class="c-qty">
                      <label class="mobile-label">Qty</label>
                      <input type="number" step="any" min="0" formControlName="quantity" placeholder="0" />
                    </div>

                    <div class="c-unit">
                      <label class="mobile-label">Unit</label>
                      <select formControlName="unitId">
                        <option value="">—</option>
                        @for (u of compatibleUnitsFor(i); track u.id) {
                          <option [value]="u.id">{{ u.code }}</option>
                        }
                      </select>
                    </div>

                    <div class="c-yield">
                      <label class="mobile-label">Yield %</label>
                      <input type="number" min="1" max="100" step="0.5" formControlName="yieldPercent" />
                    </div>

                    <div class="c-note">
                      <label class="mobile-label">Note</label>
                      <input formControlName="notes" placeholder="shredded, room temp…" />
                    </div>

                    <div class="c-act">
                      <button type="button" class="icon-btn" title="Remove this ingredient"
                              aria-label="Remove ingredient" (click)="removeRow(i)">✕</button>
                    </div>

                    <!-- Live read-out of what one sale takes off the shelf, and what it costs. -->
                    @if (perPortion(i); as hint) {
                      <div class="row-hint">
                        One sale uses <strong>{{ hint.qty | number:'1.0-4' }} {{ hint.unit }}</strong>
                        of {{ hint.product }}
                        @if (hint.unitCost > 0) {
                          · costs <strong>{{ hint.lineCost | number:'1.2-2' }} {{ currency() }}</strong>
                          <span class="hint-note">(at {{ hint.unitCost | number:'1.2-4' }}/{{ hint.unit }})</span>
                        } @else {
                          <span class="hint-warn">· no price set on this ingredient</span>
                        }
                        @if (hint.lossy) { <span class="hint-note">· includes {{ hint.lossPct | number:'1.0-1' }}% prep loss</span> }
                        @if (hint.batched) { <span class="hint-note">· divided across {{ hint.batch | number:'1.0-2' }} portions</span> }
                      </div>
                    }
                  </div>
                }
              </div>
            </div>

            <div class="row-foot">
              <button type="button" class="btn btn-sm" (click)="addRow()">+ Add ingredient</button>
              <span class="muted small">{{ ingredientRows.length }} ingredient{{ ingredientRows.length === 1 ? '' : 's' }}</span>
            </div>
          }

          @if (form.controls.ingredients.errors?.['required']) {
            <div class="field-error">A recipe must have at least one ingredient.</div>
          }
        </div>
      </section>

      <!-- ============ 3 · Costing & price ============ -->
      <section class="form-card">
        <div class="card-head">
          <h2><span class="step-num">3</span> Costing &amp; menu price</h2>
          <span class="card-sub">
            Cost is added up from the ingredients above at their current prices — it is never
            stored, so repricing an ingredient moves this by itself.
          </span>
        </div>
        <div class="card-body">
          <div class="costing">
            <div class="cost-tile">
              <span class="tile-label">Cost per portion</span>
              <span class="tile-value">{{ totalCost() | number:'1.2-2' }} <em>{{ currency() }}</em></span>
              @if (missingPrices() > 0) {
                <span class="tile-note warn">{{ missingPrices() }} ingredient{{ missingPrices() === 1 ? '' : 's' }} without a price — understated</span>
              } @else {
                <span class="tile-note">from {{ ingredientRows.length }} ingredient{{ ingredientRows.length === 1 ? '' : 's' }}</span>
              }
            </div>

            <div class="cost-tile">
              <span class="tile-label">Profit</span>
              @if (profitPercent() !== null) {
                <span class="tile-value"
                      [class.good]="(profitPercent() ?? 0) >= 100"
                      [class.bad]="(profitPercent() ?? 0) < 30">
                  {{ profitPercent() | number:'1.0-1' }}<em>%</em>
                </span>
                <span class="tile-note">on top of cost</span>
              } @else {
                <span class="tile-value muted">—</span>
                <span class="tile-note">set a menu price</span>
              }
            </div>

            <div class="cost-tile">
              <span class="tile-label">Gross margin</span>
              @if (profitPercent() !== null) {
                <span class="tile-value">{{ margin() | number:'1.2-2' }} <em>{{ currency() }}</em></span>
                <span class="tile-note">per portion sold</span>
              } @else {
                <span class="tile-value muted">—</span>
                <span class="tile-note">per portion sold</span>
              }
            </div>
          </div>

          <div class="form-grid price-row">
            <div class="field" [class.invalid]="invalidControl(form.controls.sellingPrice)">
              <label>Menu price ({{ currency() }})</label>
              <input type="number" min="0" step="any" formControlName="sellingPrice" />
              <small>Saved onto the product when you save the recipe.</small>
              @if (invalidControl(form.controls.sellingPrice)) {
                <div class="field-error">{{ errorOf(form.controls.sellingPrice) }}</div>
              }
            </div>

            <div class="field">
              <label>Price it at a target profit</label>
              <div class="target-row">
                @for (t of profitPresets; track t) {
                  <button type="button" class="btn btn-sm" [disabled]="totalCost() <= 0"
                          [title]="'Sets the price to ' + (suggested(t) | number:'1.2-2')"
                          (click)="priceAtProfit(t)">+{{ t }}%</button>
                }
                @if (totalCost() > 0) {
                  <span class="muted small">+100% = {{ suggested(100) | number:'1.2-2' }}</span>
                }
              </div>
              <small>Cost {{ totalCost() | number:'1.2-2' }} at +50% prices it at {{ suggested(50) | number:'1.2-2' }}.</small>
            </div>

            <div class="field span-full">
              <label class="inline-check">
                <input type="checkbox" formControlName="saveCostToProduct" />
                Also save this cost as the dish's cost price
              </label>
              <small>Feeds stock valuation and the margin figures in reports. Leave on unless
                you track the dish's cost some other way.</small>
            </div>
          </div>
        </div>
      </section>

      <!-- ============ 4 · Method ============ -->
      <section class="form-card">
        <div class="card-head">
          <h2><span class="step-num">4</span> Method <span class="opt">optional</span></h2>
          <span class="card-sub">Prep steps for the kitchen. Display-only — steps never affect stock.</span>
        </div>
        <div class="card-body">
          @if (stepRows.length === 0) {
            <div class="empty-rows compact">
              <p class="muted">No steps. Add them if the kitchen needs the method written down.</p>
              <button type="button" class="btn btn-sm" (click)="addStep()">Add a step</button>
            </div>
          } @else {
            <div class="row-list steps">
              <div formArrayName="steps">
                @for (row of stepRows; track $index; let i = $index) {
                  <div [formGroupName]="i" class="row step-row">
                    <span class="c-num">{{ i + 1 }}</span>
                    <div class="c-instruction">
                      <label class="mobile-label">Instruction</label>
                      <input formControlName="instruction" placeholder="e.g. Sear 2 minutes per side" />
                    </div>
                    <div class="c-mins">
                      <label class="mobile-label">Minutes</label>
                      <input type="number" min="0" formControlName="durationMinutes" placeholder="—" />
                    </div>
                    <div class="c-act">
                      <button type="button" class="icon-btn" title="Remove this step"
                              aria-label="Remove step" (click)="removeStep(i)">✕</button>
                    </div>
                  </div>
                }
              </div>
            </div>
            <div class="row-foot">
              <button type="button" class="btn btn-sm" (click)="addStep()">+ Add step</button>
              <span class="muted small">Steps are renumbered automatically.</span>
            </div>
          }
        </div>
      </section>

      <div class="sticky-actions">
        <a class="btn" routerLink="/catalog/recipes">Cancel</a>
        <button type="submit" class="btn btn-primary btn-lg" [disabled]="saving()">
          {{ saving() ? 'Saving…' : (isEdit() ? 'Save changes' : 'Create recipe') }}
        </button>
      </div>
    </form>
  `,
  styles: [`
    .recipe-form { max-width: 1080px; }

    .opt {
      font-size: 0.62rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--c-text-subtle);
      background: var(--c-surface-alt);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-pill);
      padding: 0.05rem 0.4rem;
      margin-left: 0.35rem;
      vertical-align: middle;
    }

    /* ---- the ingredient / step list ---- */
    .row-list {
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md, 8px);
      overflow: hidden;
    }

    .row-head, .row {
      display: grid;
      grid-template-columns: 2rem minmax(0, 3fr) 5.5rem 5rem 5rem minmax(0, 2.5fr) 2.25rem;
      gap: 0.5rem;
      align-items: center;
    }

    .row-head {
      padding: 0.45rem 0.7rem;
      background: var(--c-surface-alt);
      border-bottom: 1px solid var(--c-border);
      font-size: 0.68rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--c-text-muted);
    }

    .row {
      padding: 0.5rem 0.7rem;
      border-bottom: 1px solid var(--c-divider);
      &:last-child { border-bottom: none; }
      &:hover { background: var(--c-surface-alt); }
      &.row-invalid { background: var(--c-danger-soft, #fef2f2); }

      input, select { width: 100%; }
    }

    .c-num {
      font-size: 0.72rem;
      font-weight: 700;
      color: var(--c-text-subtle);
      font-variant-numeric: tabular-nums;
      text-align: center;
    }

    /* The per-sale read-out spans the full row width under the inputs. */
    .row-hint {
      grid-column: 2 / -1;
      font-size: 0.72rem;
      color: var(--c-text-muted);
      padding-top: 0.15rem;
    }
    .row-hint strong { color: var(--c-text); font-variant-numeric: tabular-nums; }
    .hint-note { opacity: 0.8; }

    .costing {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 0.75rem;
      margin-bottom: 0.35rem;
    }
    .cost-tile {
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
      padding: 0.7rem 0.85rem;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md, 8px);
      background: var(--c-surface-alt);
    }
    .tile-label {
      font-size: 0.66rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--c-text-muted);
    }
    .tile-value {
      font-size: 1.32rem;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      line-height: 1.2;
      em { font-style: normal; font-size: 0.72rem; font-weight: 500; color: var(--c-text-muted); }
      &.good { color: var(--c-success, #15803d); }
      &.bad { color: var(--c-danger, #b91c1c); }
      &.muted { color: var(--c-text-subtle); }
    }
    .tile-note {
      font-size: 0.72rem;
      color: var(--c-text-muted);
      &.warn { color: var(--c-warning, #b45309); }
    }
    .price-row { align-items: start; }
    .target-row { display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
    .inline-check { display: flex; align-items: center; gap: 0.45rem; font-weight: 500; }
    .hint-warn { color: var(--c-warning, #b45309); }

    .row-foot {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      justify-content: space-between;
    }
    .small { font-size: 0.78rem; }

    .icon-btn {
      border: 1px solid var(--c-border);
      background: var(--c-surface);
      color: var(--c-text-muted);
      border-radius: 6px;
      width: 1.9rem;
      height: 1.9rem;
      line-height: 1;
      cursor: pointer;
      font-size: 0.8rem;

      &:hover { color: var(--c-danger, #b91c1c); border-color: var(--c-danger, #b91c1c); }
      &:focus-visible { outline: 2px solid var(--c-primary, #0ea5e9); outline-offset: 1px; }
    }

    .empty-rows {
      border: 1px dashed var(--c-border);
      border-radius: var(--radius-md, 8px);
      padding: 1.5rem 1rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.35rem;

      p { margin: 0; }
      &.compact { padding: 1rem; }
    }

    .callout.warn {
      border-left: 3px solid var(--c-warning, #d97706);
      background: var(--c-warning-soft, #fffbeb);
      padding: 0.7rem 0.9rem;
      border-radius: 6px;
      font-size: 0.85rem;
    }

    .steps .row {
      grid-template-columns: 2rem minmax(0, 1fr) 6rem 2.25rem;
    }

    .mobile-label { display: none; }

    /* Below the breakpoint the grid becomes stacked cards, so each control needs
       its own label back — a bare input with no header row is unreadable. */
    @media (max-width: 820px) {
      .row-head { display: none; }
      .row, .steps .row {
        grid-template-columns: 1fr 1fr;
        gap: 0.5rem 0.6rem;
        padding: 0.8rem 0.7rem;
        position: relative;
      }
      .c-num {
        grid-column: 1 / -1;
        text-align: left;
        color: var(--c-text-muted);
      }
      .c-item, .c-note, .c-instruction, .row-hint { grid-column: 1 / -1; }
      .c-act { position: absolute; top: 0.55rem; right: 0.6rem; }
      .mobile-label {
        display: block;
        font-size: 0.68rem;
        font-weight: 600;
        color: var(--c-text-muted);
        margin-bottom: 0.15rem;
      }
    }
  `]
})
export class RecipeEditComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(RecipesApi);
  private readonly productsApi = inject(ProductsApi);
  private readonly unitsApi = inject(UnitsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);

  protected readonly id = signal<string | null>(null);
  protected readonly isEdit = computed(() => this.id() !== null);
  protected readonly saving = signal(false);
  protected readonly loadingProducts = signal(true);
  protected readonly menuProducts = signal<ProductDto[]>([]);
  protected readonly trackedProducts = signal<ProductDto[]>([]);
  protected readonly allUnits = signal<UnitDto[]>([]);

  /** Menu price as loaded, so submit can tell whether the user actually changed it. */
  protected readonly loadedPrice = signal<number | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    productId: ['', [Validators.required]],
    notes: [''],
    batchYield: [1, [Validators.required, Validators.min(0.0001)]],
    sellingPrice: [0, [Validators.required, Validators.min(0)]],
    saveCostToProduct: [true],
    ingredients: this.fb.array<FormGroup>([], [Validators.required]),
    steps: this.fb.array<FormGroup>([])
  });

  get ingredientsArray(): FormArray<FormGroup> {
    return this.form.controls.ingredients as FormArray<FormGroup>;
  }
  get ingredientRows(): FormGroup[] {
    return this.ingredientsArray.controls as FormGroup[];
  }
  get stepsArray(): FormArray<FormGroup> {
    return this.form.controls.steps as FormArray<FormGroup>;
  }
  get stepRows(): FormGroup[] {
    return this.stepsArray.controls as FormGroup[];
  }

  constructor() {
    this.unitsApi.list({ includeInactive: true }).subscribe(list => this.allUnits.set(list));

    this.productsApi.list({}).subscribe({
      next: list => {
        this.menuProducts.set(list.filter(p => p.isActive));
        this.trackedProducts.set(list.filter(p => p.isStockTracked));
        this.loadingProducts.set(false);
      },
      error: () => this.loadingProducts.set(false)
    });

    const routeId = this.route.snapshot.paramMap.get('id');
    if (routeId && routeId !== 'new') {
      this.id.set(routeId);
      this.form.controls.productId.disable();
      this.api.get(routeId).subscribe(r => {
        this.form.patchValue({
          productId: r.productId,
          notes: r.notes ?? '',
          batchYield: r.batchYield || 1,
          sellingPrice: r.sellingPrice
        });
        this.loadedPrice.set(r.sellingPrice);
        this.ingredientsArray.clear();
        for (const i of r.ingredients) {
          this.ingredientsArray.push(this.makeRow(
            i.ingredientProductId, i.unitId, i.quantity, i.notes, i.yieldPercent ?? 100));
        }
        this.stepsArray.clear();
        for (const s of (r.steps ?? [])) {
          this.stepsArray.push(this.makeStepRow(s.stepNumber, s.instruction, s.durationMinutes));
        }
      });
    } else {
      // Start with one empty row so the page opens ready to type into.
      this.ingredientsArray.push(this.makeRow('', '', 0, null, 100));

      // Picking the dish pulls in its current menu price, so the costing panel has
      // something to measure against without retyping what's already on the product.
      this.form.controls.productId.valueChanges.subscribe(id => {
        const p = this.menuProducts().find(x => x.id === id);
        if (p && !this.form.controls.sellingPrice.dirty) {
          this.form.controls.sellingPrice.setValue(p.basePriceAmount, { emitEvent: false });
        }
      });
    }
  }

  /** Currency follows the selected dish; falls back to the tenant default shape. */
  currency(): string {
    const id = this.form.controls.productId.value;
    return this.menuProducts().find(p => p.id === id)?.basePriceCurrency ?? 'PKR';
  }

  /** What one portion costs to make, from the rows currently on screen. */
  totalCost(): number {
    let total = 0;
    for (let i = 0; i < this.ingredientRows.length; i++) {
      total += this.perPortion(i)?.lineCost ?? 0;
    }
    return total;
  }

  /** Rows whose ingredient carries no price at all — the cost below is understated. */
  missingPrices(): number {
    let n = 0;
    for (let i = 0; i < this.ingredientRows.length; i++) {
      const h = this.perPortion(i);
      if (h && h.unitCost <= 0) n++;
    }
    return n;
  }

  /**
   * Profit as a percentage of what the dish costs to make — the mark-up, not the share
   * of the menu price. Cost 200 sold at 300 reads as 50%.
   */
  profitPercent(): number | null {
    const price = Number(this.form.controls.sellingPrice.value);
    const cost = this.totalCost();
    if (!price || price <= 0 || cost <= 0) return null;
    return ((price - cost) / cost) * 100;
  }

  margin(): number {
    return Number(this.form.controls.sellingPrice.value || 0) - this.totalCost();
  }

  protected readonly profitPresets = [50, 100, 200];

  /** Price that earns `target`% profit on top of cost: 200 at +50% → 300. */
  suggested(target: number): number {
    const cost = this.totalCost();
    if (cost <= 0 || target < 0) return 0;
    return Math.round(cost * (1 + target / 100) * 100) / 100;
  }

  priceAtProfit(target: number): void {
    const price = this.suggested(target);
    if (price > 0) this.form.controls.sellingPrice.setValue(price);
    this.form.controls.sellingPrice.markAsDirty();
  }

  /** "SKU — Name", or just the name now that SKU is optional. */
  label(p: ProductDto): string {
    return p.sku ? `${p.sku} — ${p.name}` : p.name;
  }

  addRow(): void {
    this.ingredientsArray.push(this.makeRow('', '', 0, null));
  }

  removeRow(index: number): void {
    this.ingredientsArray.removeAt(index);
  }

  addStep(): void {
    this.stepsArray.push(this.makeStepRow(this.stepsArray.length + 1, '', null));
  }

  removeStep(index: number): void {
    this.stepsArray.removeAt(index);
    this.renumberSteps();
  }

  /** Step numbers follow position — removing step 2 must not leave a gap. */
  private renumberSteps(): void {
    this.stepRows.forEach((g, i) => g.controls['stepNumber'].setValue(i + 1, { emitEvent: false }));
  }

  onIngredientProductChange(index: number): void {
    // Pre-select the ingredient product's primary unit when picked.
    const row = this.ingredientRows[index];
    const productId = row.controls['ingredientProductId'].value;
    const product = this.trackedProducts().find(p => p.id === productId);
    if (product) row.controls['unitId'].setValue(product.unitId);
  }

  compatibleUnitsFor(index: number): UnitDto[] {
    const row = this.ingredientRows[index];
    const productId = row?.controls['ingredientProductId'].value;
    const product = this.trackedProducts().find(p => p.id === productId);
    if (!product) return [];
    const productUnit = this.allUnits().find(u => u.id === product.unitId);
    if (!productUnit) return [];
    return this.allUnits().filter(u => u.groupId === productUnit.groupId && u.isActive);
  }

  /**
   * What one sale of the dish actually takes off the shelf, in the ingredient's own
   * stock unit — the same arithmetic CloseOrderCommand runs server-side:
   *   qty × (fromUnit ÷ productUnit) ÷ batchYield ÷ (yield% ÷ 100)
   * Returns null until the row has enough filled in to be meaningful.
   */
  perPortion(index: number): {
    qty: number; unit: string; product: string; unitCost: number; lineCost: number;
    lossy: boolean; lossPct: number; batched: boolean; batch: number;
  } | null {
    const row = this.ingredientRows[index];
    if (!row) return null;

    const raw = row.getRawValue() as any;
    const product = this.trackedProducts().find(p => p.id === raw.ingredientProductId);
    const fromUnit = this.allUnits().find(u => u.id === raw.unitId);
    if (!product || !fromUnit) return null;

    const productUnit = this.allUnits().find(u => u.id === product.unitId);
    if (!productUnit) return null;

    const qty = Number(raw.quantity);
    if (!Number.isFinite(qty) || qty <= 0) return null;

    const yieldPct = Number(raw.yieldPercent) > 0 ? Number(raw.yieldPercent) : 100;
    const batch = Number(this.form.controls.batchYield.value) > 0
      ? Number(this.form.controls.batchYield.value) : 1;

    const perUnit = qty * fromUnit.conversionFactor / productUnit.conversionFactor
      / batch / (yieldPct / 100);

    // Cost price first, list price second — matching RecipeCostCalculator server-side.
    const unitCost = product.costPriceAmount ?? product.basePriceAmount ?? 0;

    return {
      qty: perUnit,
      unit: productUnit.code,
      product: product.name,
      unitCost,
      lineCost: perUnit * unitCost,
      lossy: yieldPct < 100,
      lossPct: 100 - yieldPct,
      batched: batch !== 1,
      batch
    };
  }

  invalidControl(c: { invalid: boolean; touched: boolean; dirty: boolean }): boolean {
    return c.invalid && (c.touched || c.dirty);
  }

  rowFieldInvalid(rowIndex: number, fieldName: string): boolean {
    const c = this.ingredientRows[rowIndex]?.controls[fieldName];
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  errorOf(c: { errors: any }): string {
    if (!c.errors) return '';
    if (c.errors['server']) return c.errors['server'];
    if (c.errors['required']) return 'Required.';
    return 'Invalid.';
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.ingredientsArray.length === 0) {
      this.notify.error('A recipe must have at least one ingredient.');
      return;
    }

    this.saving.set(true);
    const raw = this.form.getRawValue();

    const ingredients: RecipeIngredientInput[] = this.ingredientsArray.controls.map(g => {
      const f = (g as FormGroup).getRawValue() as any;
      const yp = Number(f.yieldPercent);
      return {
        ingredientProductId: f.ingredientProductId,
        unitId: f.unitId,
        quantity: Number(f.quantity),
        yieldPercent: Number.isFinite(yp) && yp > 0 && yp <= 100 ? yp : 100,
        notes: f.notes?.trim() || null
      };
    });

    const batchYield = Number(raw.batchYield) > 0 ? Number(raw.batchYield) : 1;

    const steps: RecipeStepInput[] = this.stepsArray.controls
      .map(g => (g as FormGroup).getRawValue() as any)
      .filter(s => s.instruction?.trim())
      .map((s, i) => ({
        stepNumber: i + 1,
        instruction: s.instruction.trim(),
        durationMinutes: s.durationMinutes != null && s.durationMinutes !== ''
          ? Number(s.durationMinutes) : null
      }));

    const obs = this.isEdit()
      ? this.api.update({
          id: this.id()!, notes: raw.notes?.trim() || null,
          batchYield, ingredients,
          steps: steps.length > 0 ? steps : null
        })
      : this.api.create({
          productId: raw.productId, notes: raw.notes?.trim() || null,
          batchYield, ingredients,
          steps: steps.length > 0 ? steps : null
        });

    obs.subscribe({
      next: saved => {
        // The recipe is safe. Price is a second, separate write against the product —
        // report it on its own so a pricing permission problem can't read as a lost recipe.
        const productId = this.isEdit() ? saved.productId : raw.productId;
        const price = Number(raw.sellingPrice);
        const cost = raw.saveCostToProduct ? this.totalCost() : null;
        const priceChanged = price !== this.loadedPrice() || raw.saveCostToProduct;

        if (!priceChanged || !Number.isFinite(price)) {
          this.finish();
          return;
        }

        this.productsApi.setPrice(productId, {
          basePriceAmount: price,
          costPriceAmount: cost != null ? Math.round(cost * 10000) / 10000 : null
        }).subscribe({
          next: () => this.finish(),
          error: err => {
            this.saving.set(false);
            this.notify.error(
              'Recipe saved, but the menu price could not be updated: ' + userMessage(err));
            this.router.navigate(['/catalog/recipes']);
          }
        });
      },
      error: err => {
        this.saving.set(false);
        if (!applyServerErrors(this.form, err)) this.notify.error(userMessage(err));
      }
    });
  }

  private finish(): void {
    this.notify.success(this.isEdit() ? 'Recipe updated.' : 'Recipe created.');
    this.router.navigate(['/catalog/recipes']);
  }

  private makeRow(
    productId: string,
    unitId: string,
    quantity: number,
    notes: string | null,
    yieldPercent: number = 100
  ): FormGroup {
    return this.fb.nonNullable.group({
      ingredientProductId: [productId, [Validators.required]],
      unitId: [unitId, [Validators.required]],
      quantity: [quantity, [Validators.required, Validators.min(0.000001)]],
      yieldPercent: [yieldPercent, [Validators.required, Validators.min(0.01), Validators.max(100)]],
      notes: [notes ?? '']
    });
  }

  private makeStepRow(stepNumber: number, instruction: string, durationMinutes: number | null): FormGroup {
    return this.fb.nonNullable.group({
      stepNumber: [stepNumber, [Validators.required, Validators.min(1)]],
      instruction: [instruction, [Validators.required, Validators.maxLength(1000)]],
      durationMinutes: [durationMinutes ?? null]
    });
  }
}
