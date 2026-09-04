import { Component, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { RecipesApi } from '../../../core/api/recipes.api';
import { AuthService } from '../../../core/auth/auth.service';
import { userMessage } from '../../../core/errors/problem-details.helper';
import { RecipeSummaryDto } from '../../../core/models';
import { NotificationService } from '../../../core/notifications/notification.service';

@Component({
  selector: 'app-recipes-list',
  standalone: true,
  imports: [RouterLink, FormsModule, DecimalPipe],
  template: `
    <div class="page-header">
      <div>
        <h1>Recipes</h1>
        <p class="muted">
          A recipe links a menu item to its ingredients. Selling it deducts their stock automatically,
          and its cost is recalculated from today's ingredient prices every time this page loads.
        </p>
      </div>
      <div class="actions">
        <label class="muted" style="display:flex;align-items:center;gap:0.4rem;">
          <input type="checkbox" [(ngModel)]="includeInactive" (ngModelChange)="reload()" />
          Show inactive
        </label>
        @if (auth.hasRole('TenantAdmin')) {
          <a class="btn btn-primary" routerLink="/catalog/recipes/new">+ New Recipe</a>
        }
      </div>
    </div>

    <table class="data-table">
      <thead>
        <tr>
          <th>SKU</th>
          <th>Menu Product</th>
          <th style="text-align:right;">Items</th>
          <th style="text-align:right;">Cost / portion</th>
          <th style="text-align:right;">Sells for</th>
          <th style="text-align:right;">Profit</th>
          <th style="text-align:right;">Margin</th>
          <th>Status</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        @if (loading()) {
          <tr><td colspan="9" class="empty">Loading…</td></tr>
        } @else if (rows().length === 0) {
          <tr><td colspan="9" class="empty">No recipes yet. Add one to start auto-deducting stock when items sell.</td></tr>
        } @else {
          @for (r of rows(); track r.id) {
            <tr [class.inactive]="!r.isActive">
              <td class="mono">{{ r.productSku || '—' }}</td>
              <td>{{ r.productName }}</td>
              <td style="text-align:right;">{{ r.ingredientCount }}</td>
              <td class="num">
                {{ r.costPerPortion | number:'1.2-2' }}
                @if (!r.costComplete) {
                  <span class="warn-dot" title="At least one ingredient has no price — this cost is understated">!</span>
                }
              </td>
              <td class="num">{{ r.sellingPrice | number:'1.2-2' }}</td>
              <td class="num">
                @if (profit(r) !== null) {
                  <span [class.bad]="(profit(r) ?? 0) < 30" [class.good]="(profit(r) ?? 0) >= 100">
                    {{ profit(r) | number:'1.0-1' }}%
                  </span>
                } @else { — }
              </td>
              <td class="num">
                @if (profit(r) !== null) {
                  {{ r.sellingPrice - r.costPerPortion | number:'1.2-2' }}
                } @else { — }
              </td>
              <td>
                <span class="badge" [class.badge-active]="r.isActive" [class.badge-inactive]="!r.isActive">
                  {{ r.isActive ? 'Active' : 'Inactive' }}
                </span>
              </td>
              <td class="actions">
                <a class="btn btn-sm" [routerLink]="['/catalog/recipes', r.id]">Edit</a>
                @if (auth.hasRole('TenantAdmin') && r.isActive) {
                  <button class="btn btn-sm btn-danger" (click)="deactivate(r)">Deactivate</button>
                }
              </td>
            </tr>
          }
        }
      </tbody>
    </table>
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    /* Profit over cost: under 30% is thin for food service, 100%+ is comfortable. */
    .good { color: var(--c-success, #15803d); font-weight: 600; }
    .bad { color: var(--c-danger, #b91c1c); font-weight: 600; }
    .warn-dot {
      display: inline-block;
      margin-left: 0.25rem;
      width: 1rem; height: 1rem; line-height: 1rem;
      text-align: center;
      font-size: 0.7rem; font-weight: 700;
      color: var(--c-warning, #b45309);
      border: 1px solid currentColor;
      border-radius: 50%;
      cursor: help;
    }
  `]
})
export class RecipesListComponent {
  private readonly api = inject(RecipesApi);
  private readonly notify = inject(NotificationService);
  protected readonly auth = inject(AuthService);

  protected readonly rows = signal<RecipeSummaryDto[]>([]);

  /**
   * Profit % — the mark-up over what the dish costs to make. A dish costing 200 that
   * sells for 300 reads as 50%. Null when either figure is missing, since dividing by
   * zero says nothing useful.
   */
  protected profit(r: RecipeSummaryDto): number | null {
    if (!r.sellingPrice || r.sellingPrice <= 0 || r.costPerPortion <= 0) return null;
    return ((r.sellingPrice - r.costPerPortion) / r.costPerPortion) * 100;
  }
  protected readonly loading = signal(true);
  protected includeInactive = false;

  constructor() { this.reload(); }

  reload(): void {
    this.loading.set(true);
    this.api.list(this.includeInactive).subscribe({
      next: list => { this.rows.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  deactivate(r: RecipeSummaryDto): void {
    if (!confirm(`Deactivate recipe for "${r.productName}"?`)) return;
    this.api.deactivate(r.id).subscribe({
      next: () => { this.notify.success('Recipe deactivated.'); this.reload(); },
      error: err => this.notify.error(userMessage(err))
    });
  }
}
