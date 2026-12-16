import { DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BranchesApi } from '../../../core/api/branches.api';
import { CategoriesApi } from '../../../core/api/categories.api';
import { ProductsApi } from '../../../core/api/products.api';
import { UnitsApi } from '../../../core/api/units.api';
import { AuthService } from '../../../core/auth/auth.service';
import { userMessage } from '../../../core/errors/problem-details.helper';
import {
  BranchDto,
  CategoryDto,
  ProductDto,
  UnitDto
} from '../../../core/models';
import { NotificationService } from '../../../core/notifications/notification.service';
import { RowMenuComponent } from '../../../shared/row-menu/row-menu.component';
import { VerticalService } from '../../../core/vertical/vertical.service';

@Component({
  selector: 'app-products-list',
  standalone: true,
  imports: [RouterLink, FormsModule, DecimalPipe, RowMenuComponent],
  template: `
    <div class="page-header">
      <div>
        <h1>Products</h1>
        <p class="muted">Menu items / SKUs in your catalog.</p>
      </div>
      <div class="actions">
        <input class="search" type="search" placeholder="Search name or SKU…"
               [(ngModel)]="search" (ngModelChange)="onSearchChange()" />
        <select [(ngModel)]="categoryFilter" (ngModelChange)="reload()">
          <option value="">All categories</option>
          @for (c of categories(); track c.id) {
            <option [value]="c.id">{{ c.name }}</option>
          }
        </select>
        <label class="muted" style="display:flex;align-items:center;gap:0.4rem;">
          <input type="checkbox" [(ngModel)]="includeInactive" (ngModelChange)="reload()" />
          Show inactive
        </label>
        @if (auth.hasRole('TenantAdmin')) {
          <a class="btn" routerLink="/imports" [queryParams]="{ type: 'products' }">⬆ Import</a>
          <a class="btn btn-primary" routerLink="/catalog/products/new">+ New Product</a>
        }
      </div>
    </div>

    <table class="data-table">
      <thead>
        <tr>
          <th>SKU / Barcode</th>
          <th>Name</th>
          <th>Category</th>
          <th>Sold at</th>
          <th>Unit</th>
          <th style="text-align:right;">Price</th>
          <th>Status</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        @if (loading()) {
          <tr><td colspan="8" class="empty">Loading…</td></tr>
        } @else if (rows().length === 0) {
          <tr><td colspan="8" class="empty">No products found.</td></tr>
        } @else {
          @for (p of rows(); track p.id) {
            <tr [class.inactive]="!p.isActive">
              <td class="mono">
                @if (p.sku) {
                  {{ p.sku }}
                } @else {
                  @if (primaryBarcode(p); as bc) {
                    <span class="code-alt" title="Primary barcode — this product has no SKU">{{ bc }}</span>
                  } @else {
                    —
                  }
                }
              </td>
              <td>{{ p.name }}</td>
              <td>{{ categoryName(p.categoryId) }}</td>
              <td>
                <!-- The catalogue lists every product; this says where each one actually
                     sells, so a branch-restricted item doesn't look like a bug. -->
                @if (p.isAvailableAtAllBranches) {
                  <span class="muted small">All locations</span>
                } @else {
                  <span class="loc-chip" [title]="branchNames(p.branchIds)">
                    📍 {{ branchNames(p.branchIds) }}
                  </span>
                }
              </td>
              <td class="mono">{{ unitCode(p.unitId) }}</td>
              <td style="text-align:right;">{{ p.basePriceAmount | number:'1.2-2' }} {{ p.basePriceCurrency }}</td>
              <td>
                <span class="badge" [class.badge-active]="p.isActive" [class.badge-inactive]="!p.isActive">
                  {{ p.isActive ? 'Active' : 'Inactive' }}
                </span>
              </td>
              <td class="actions">
                <app-row-menu [estimatedHeight]="300">
                  <a class="menu-item strong" [routerLink]="['/catalog/products', p.id]">
                    <span>✏️</span> Edit
                  </a>
                  <a class="menu-item" [routerLink]="['/catalog/products', p.id]" fragment="barcodes">
                    <span>🏷️</span> Barcodes
                  </a>
                  <div class="menu-sep"></div>

                  @if (p.isStockTracked) {
                    <a class="menu-item" routerLink="/inventory/balances" [queryParams]="{ productId: p.id, name: p.name }">
                      <span>📦</span> Stock on hand
                    </a>
                    <a class="menu-item" [routerLink]="['/catalog/products', p.id, 'stock-history']">
                      <span>🔄</span> Stock history
                    </a>
                    <a class="menu-item" routerLink="/inventory/movements/new" [queryParams]="{ productId: p.id, name: p.name }">
                      <span>➕</span> Add stock
                    </a>
                    <div class="menu-sep"></div>
                  }

                  @if (vertical.can('eightySix') && p.isSold) {
                    <button type="button" class="menu-item" (click)="toggleAvailability(p)">
                      @if (p.isAvailable) {
                        <span>🚫</span> Mark 86 (off the menu)
                      } @else {
                        <span>✅</span> Put back on the menu
                      }
                    </button>
                  }

                  @if (p.isActive) {
                    <button type="button" class="menu-item danger" (click)="deactivate(p)">
                      <span>🗑</span> Deactivate
                    </button>
                  }
                </app-row-menu>
              </td>
            </tr>
          }
        }
      </tbody>
    </table>
  `,
  styles: [`
    .loc-chip {
      display: inline-block;
      font-size: 0.72rem; font-weight: 600;
      padding: 0.1rem 0.45rem;
      border-radius: var(--radius-pill);
      background: var(--c-warning-soft); color: var(--c-warning-fg);
      max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    select, .search {
      padding: 0.4rem 0.6rem;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      font-size: 0.875rem;
      background: #fff;
    }
    .search { min-width: 200px; }
    /* A barcode standing in for a missing SKU reads as a code, but a quieter one —
       it's the fallback identifier, not the product's own. */
    .code-alt {
      color: var(--c-text-muted);
      border-bottom: 1px dotted var(--c-border-strong, #cbd5e1);
      cursor: help;
    }
  `]
})
export class ProductsListComponent {
  private readonly productsApi = inject(ProductsApi);
  private readonly categoriesApi = inject(CategoriesApi);
  private readonly unitsApi = inject(UnitsApi);
  private readonly notify = inject(NotificationService);
  /** 86-ing an item is a kitchen concept; retail just deactivates. */
  protected readonly vertical = inject(VerticalService);
  private readonly branchesApi = inject(BranchesApi);
  protected readonly auth = inject(AuthService);

  protected readonly rows = signal<ProductDto[]>([]);
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly categories = signal<CategoryDto[]>([]);
  protected readonly units = signal<UnitDto[]>([]);
  protected readonly loading = signal(true);
  protected categoryFilter = '';
  protected includeInactive = false;
  protected search = '';
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Needed to name the outlets in the "Sold at" column.
    this.branchesApi.list().subscribe({
      next: list => this.branches.set(list),
      error: () => this.branches.set([])
    });

    this.categoriesApi.list(true).subscribe(list => this.categories.set(list));
    this.unitsApi.list({ includeInactive: true }).subscribe(list => this.units.set(list));
    this.reload();
  }

  onSearchChange(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.reload(), 300);
  }

  reload(): void {
    this.loading.set(true);
    this.productsApi.list({
      categoryId: this.categoryFilter || undefined,
      search: this.search || undefined,
      includeInactive: this.includeInactive
    }).subscribe({
      next: list => { this.rows.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  categoryName(id: string): string {
    return this.categories().find(c => c.id === id)?.name ?? '—';
  }

  /** The product's primary barcode, shown in the SKU column when it has no SKU. */
  primaryBarcode(p: ProductDto): string | null {
    const list = p.barcodes ?? [];
    return (list.find(b => b.isPrimary) ?? list[0])?.code ?? null;
  }

  /** Branch names for a restricted product, for the "Sold at" column. */
  branchNames(ids: string[] | null | undefined): string {
    if (!ids || ids.length === 0) return 'No location';
    const names = ids
      .map(id => this.branches().find(b => b.id === id)?.name)
      .filter((n): n is string => !!n);
    if (names.length === 0) return `${ids.length} location(s)`;
    return names.length <= 2 ? names.join(', ') : `${names[0]} +${names.length - 1} more`;
  }

  unitCode(id: string): string {
    return this.units().find(u => u.id === id)?.code ?? '—';
  }

  /**
   * Take an item off the menu for the shift without deactivating it — the "86" a kitchen
   * calls when they run out. It stays in the catalogue and on past orders.
   */
  toggleAvailability(p: ProductDto): void {
    const next = !p.isAvailable;
    this.productsApi.setAvailability(p.id, next).subscribe({
      next: () => {
        this.notify.success(next ? `${p.name} is back on the menu.` : `${p.name} marked 86.`);
        this.reload();
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  deactivate(p: ProductDto): void {
    if (!confirm(`Deactivate product "${p.name}"?`)) return;
    this.productsApi.deactivate(p.id).subscribe({
      next: () => { this.notify.success(`${p.name} deactivated.`); this.reload(); },
      error: err => this.notify.error(userMessage(err))
    });
  }
}
