import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, HostListener, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BranchesApi } from '../../core/api/branches.api';
import { CategoriesApi } from '../../core/api/categories.api';
import { CustomersApi } from '../../core/api/customers.api';
import { ModifierGroupsApi } from '../../core/api/modifier-groups.api';
import { OrdersApi } from '../../core/api/orders.api';
import { ProductsApi } from '../../core/api/products.api';
import { TablesApi } from '../../core/api/tables.api';
import { ActiveLocationService } from '../../core/active-location/active-location.service';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import {
  BranchDto, CategoryDto, ContactType, CustomerDto, ModifierGroupDto, KotDto, OrderDto,
  OrderStatus, OrderSummaryDto, OrderType, PaymentMethod, ProductDto, ServiceStaffDto, TableDto
} from '../../core/models';
import { ConnectivityService, isUnreachable } from '../../core/offline/connectivity.service';
import { LocalOrdersService, LocalSaleState } from '../../core/offline/local-orders.service';
import { OfflineSyncService } from '../../core/offline/offline-sync.service';
import { PrintAgentService } from '../../core/printing/print-agent.service';
import { uuid } from '../../core/uuid';
import { KOT_STORAGE_PREFIX } from '../orders/kot.component';
import { NotificationService } from '../../core/notifications/notification.service';
import { NotificationHostComponent } from '../../shared/notification-host/notification-host.component';
import { VerticalService } from '../../core/vertical/vertical.service';

@Component({
  selector: 'app-pos',
  standalone: true,
  imports: [FormsModule, DatePipe, DecimalPipe, RouterLink, NotificationHostComponent],
  template: `
    <div class="till">

      <!-- ============================================================
           TOP STATUS BAR
           ============================================================ -->
      <header class="till-top">
        <div class="brand">
          <span class="brand-mark">CR</span>
          <span class="brand-text">
            <strong>{{ vertical.tenant()?.name || 'CloudRestaurent' }}</strong>
            <small>{{ vertical.isRetail() ? 'Retail POS' : 'Restaurant POS' }}</small>
          </span>
        </div>

        <label class="top-pill">
          <span class="tp-ico">📍</span>
          <select [(ngModel)]="branchId" (ngModelChange)="onBranchChange()" aria-label="Branch">
            @for (b of branches(); track b.id) {
              <option [value]="b.id">{{ b.name }}</option>
            }
          </select>
        </label>

        @if (auth.user(); as u) {
          <div class="top-pill static" [title]="u.email">
            <span class="tp-ico">👤</span>
            <span>{{ u.fullName }}</span>
          </div>
        }

        <button type="button" class="top-stat" [class.off]="!connectivity.online()"
                [class.warn]="connectivity.online() && (local.waiting() > 0 || local.needAttention() > 0)"
                (click)="offlinePanelOpen.set(true)" title="Offline sales on this till">
          <span class="dot ok"></span>
          <span class="ts-text">
            <strong>{{ connectivity.online() ? 'Online' : 'Offline' }}</strong>
            @if (local.needAttention() > 0) {
              <small>{{ local.needAttention() }} need{{ local.needAttention() === 1 ? 's' : '' }} attention</small>
            } @else if (local.waiting() > 0) {
              <small>{{ local.waiting() }} sale{{ local.waiting() === 1 ? '' : 's' }} to send</small>
            } @else if (!connectivity.online()) {
              <small>Sales are saved here</small>
            } @else {
              <small>{{ openOrders().length }} open ticket{{ openOrders().length === 1 ? '' : 's' }}</small>
            }
          </span>
        </button>

        <div class="top-clock">
          <strong>{{ clockTime() }}</strong>
          <small>{{ clockDate() }}</small>
        </div>

        @if (auth.impersonating(); as supporting) {
          <span class="sup-chip" [title]="'Support session for ' + supporting">🔑 Support</span>
        }

        <a class="exit-btn" routerLink="/dashboard" title="Back to the back office">✕</a>
      </header>

      <div class="till-body">

        <!-- ============================================================
             ACTION RAIL
             ============================================================ -->
        <nav class="rail">
          <button type="button" class="rail-btn primary" (click)="newSale()">
            <span class="r-ico">🛒</span><span class="r-text">New Sale</span><kbd>F1</kbd>
          </button>
          @if (vertical.can('tables')) {
            <a class="rail-btn" routerLink="/restaurant/tables">
              <span class="r-ico">🍽️</span><span class="r-text">Tables</span><kbd>F2</kbd>
            </a>
          }
          <button type="button" class="rail-btn" (click)="parkOrder()" [disabled]="!order()">
            <span class="r-ico">⏸</span><span class="r-text">Hold</span><kbd>F3</kbd>
          </button>
          <button type="button" class="rail-btn" (click)="openOrdersPanel()">
            <span class="r-ico">🧾</span><span class="r-text">Orders</span>
            @if (openOrders().length > 0) { <span class="r-badge">{{ openOrders().length }}</span> }
            <kbd>F4</kbd>
          </button>
          <a class="rail-btn" routerLink="/customers">
            <span class="r-ico">👥</span><span class="r-text">Customers</span><kbd>F6</kbd>
          </a>
          <a class="rail-btn" routerLink="/cash-registers/shifts">
            <span class="r-ico">💰</span><span class="r-text">Cash Drawer</span><kbd>F7</kbd>
          </a>
          <a class="rail-btn" routerLink="/reports">
            <span class="r-ico">📊</span><span class="r-text">Reports</span>
          </a>
          <span class="rail-spacer"></span>
          <a class="rail-btn muted-btn" routerLink="/dashboard">
            <span class="r-ico">⚙️</span><span class="r-text">Back office</span>
          </a>
        </nav>

        <!-- ============================================================
             CATALOG
             ============================================================ -->
        <main class="catalog">
          <!-- Order type: set before the sale starts, shown as state once it has. -->
          <div class="mode-strip">
            @if (vertical.can('dineIn')) {
              <button type="button" class="mode-btn" [class.on]="activeType() === 0"
                      (click)="pickType(0)" [disabled]="!!order()">
                <span>🍽️</span> Dine In
              </button>
            }
            <button type="button" class="mode-btn" [class.on]="activeType() === 1"
                    (click)="pickType(1)" [disabled]="!!order()">
              <span>{{ vertical.can('dineIn') ? '🥡' : '🛍️' }}</span>
              {{ vertical.can('dineIn') ? 'Takeaway' : 'Counter' }}
            </button>
            <button type="button" class="mode-btn" [class.on]="activeType() === 2"
                    (click)="pickType(2)" [disabled]="!!order()">
              <span>🛵</span> Delivery
            </button>

            @if (order()) {
              <span class="mode-note">Order type is fixed once the ticket is open.</span>
            } @else if (activeType() === 0 && vertical.can('tables')) {
              <label class="table-pick">
                <span>Table</span>
                <select [(ngModel)]="newTableId">
                  <option value="">— none —</option>
                  @for (t of branchTables(); track t.id) {
                    <option [value]="t.id">{{ t.code }} ({{ t.statusName }})</option>
                  }
                </select>
              </label>
            }
          </div>

          <div class="cat-body">
            <!-- Category rail -->
            <aside class="cat-rail">
              <button type="button" class="cr-btn" [class.on]="!categoryFilter()"
                      (click)="categoryFilter.set('')">
                <span class="cr-ico">🗂️</span>
                <span class="cr-text">All Items</span>
                <span class="cr-n">{{ sellableCount() }}</span>
              </button>
              @for (c of categories(); track c.id) {
                <button type="button" class="cr-btn" [class.on]="categoryFilter() === c.id"
                        (click)="categoryFilter.set(c.id)">
                  <span class="cr-ico">{{ categoryIcon(c.name) }}</span>
                  <span class="cr-text">{{ c.name }}</span>
                  <span class="cr-n">{{ countInCategory(c.id) }}</span>
                </button>
              }
            </aside>

            <!-- Search + products -->
            <div class="cat-main">
              <div class="search-row">
                <div class="search-wrap">
                  <span class="s-ico">🔍</span>
                  <input #searchBox class="search" type="search" autocomplete="off"
                         placeholder="Search product, SKU, barcode…"
                         [ngModel]="search()" (ngModelChange)="search.set($event)"
                         (keydown.enter)="onScanEnter()"
                         (keydown.escape)="search.set('')" />
                  @if (search()) {
                    <button type="button" class="s-clear" (click)="search.set('')" aria-label="Clear">×</button>
                  }
                  <span class="scan-badge" title="A USB scanner types the code and presses Enter">
                    <svg viewBox="0 0 24 16" aria-hidden="true">
                      <rect x="1"  y="1" width="2"   height="14" />
                      <rect x="4.5" y="1" width="1"  height="14" />
                      <rect x="7"  y="1" width="2.5" height="14" />
                      <rect x="11" y="1" width="1"   height="14" />
                      <rect x="13.5" y="1" width="2" height="14" />
                      <rect x="17" y="1" width="1"   height="14" />
                      <rect x="19.5" y="1" width="2.5" height="14" />
                    </svg>
                  </span>
                </div>
                <div class="view-toggle">
                  <button type="button" [class.on]="viewMode() === 'grid'" (click)="viewMode.set('grid')"
                          title="Grid view" aria-label="Grid view">
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <rect x="1" y="1" width="6" height="6" rx="1.5" />
                      <rect x="9" y="1" width="6" height="6" rx="1.5" />
                      <rect x="1" y="9" width="6" height="6" rx="1.5" />
                      <rect x="9" y="9" width="6" height="6" rx="1.5" />
                    </svg>
                  </button>
                  <button type="button" [class.on]="viewMode() === 'list'" (click)="viewMode.set('list')"
                          title="List view" aria-label="List view">
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <rect x="1" y="2"    width="14" height="2.2" rx="1.1" />
                      <rect x="1" y="6.9"  width="14" height="2.2" rx="1.1" />
                      <rect x="1" y="11.8" width="14" height="2.2" rx="1.1" />
                    </svg>
                  </button>
                </div>
              </div>

              @if (viewMode() === 'grid') {
                <div class="product-grid">
                  @if (loadingProducts()) {
                    @for (i of skeletons; track i) { <div class="tile skeleton"></div> }
                  }
                  @for (p of filteredProducts(); track p.id) {
                    <button class="tile" type="button" (click)="onProductClick(p)"
                            [disabled]="!p.isAvailable"
                            [class.unavailable]="!p.isAvailable"
                            [title]="p.isAvailable ? p.name : p.name + ' — currently off the menu'">
                      <div class="tile-media">
                        @if (p.imageUrl) {
                          <img [src]="p.imageUrl" [alt]="p.name" loading="lazy" />
                        } @else {
                          <span class="tile-initial" [style.background]="tileGradient(p.id)">{{ tileInitial(p.name) }}</span>
                        }
                        @if (!p.isAvailable) { <span class="tile-flag">86</span> }
                      </div>
                      <div class="tile-body">
                        <div class="tile-name">{{ p.name }}</div>
                        <div class="tile-price">
                          {{ p.basePriceCurrency }} {{ p.effectivePriceAmount | number:'1.0-2' }}
                        </div>
                        @if (p.appliedRuleName) {
                          <!-- A branch or happy-hour rule is in play; say so, and show
                               what it replaced so nobody thinks the tile is wrong. -->
                          <div class="tile-rule" [title]="p.appliedRuleName">
                            <s>{{ p.basePriceAmount | number:'1.0-2' }}</s> {{ p.appliedRuleName }}
                          </div>
                        }
                      </div>
                    </button>
                  }
                  @if (filteredProducts().length === 0 && !loadingProducts()) {
                    <div class="empty-grid">
                      <div class="empty-icon">🍽️</div>
                      <strong>Nothing here</strong>
                      <p class="muted small">
                        @if (search()) { No product matches "{{ search() }}". }
                        @else { This category has no sellable products yet. }
                      </p>
                    </div>
                  }
                </div>
              } @else {
                <div class="product-list">
                  @for (p of filteredProducts(); track p.id) {
                    <button class="plist-row" type="button" (click)="onProductClick(p)"
                            [disabled]="!p.isAvailable" [class.unavailable]="!p.isAvailable">
                      <span class="pl-thumb">
                        @if (p.imageUrl) { <img [src]="p.imageUrl" [alt]="p.name" loading="lazy" /> }
                        @else { <span class="tile-initial" [style.background]="tileGradient(p.id)">{{ tileInitial(p.name) }}</span> }
                      </span>
                      <span class="pl-name">
                        <strong>{{ p.name }}</strong>
                        @if (codeOf(p); as code) { <small class="mono">{{ code }}</small> }
                      </span>
                      @if (!p.isAvailable) { <span class="pl-86">86</span> }
                      <span class="pl-price mono">
                        {{ p.effectivePriceAmount | number:'1.2-2' }}
                      </span>
                    </button>
                  }
                  @if (filteredProducts().length === 0 && !loadingProducts()) {
                    <div class="empty-grid"><div class="empty-icon">🍽️</div><strong>Nothing here</strong></div>
                  }
                </div>
              }
            </div>
          </div>
        </main>

        <!-- ============================================================
             TICKET
             ============================================================ -->
        <aside class="ticket">
          @let o = order();

          <!-- Customer -->
          <div class="tk-customer">
            <span class="tkc-avatar">{{ o?.customerName ? tileInitial(o!.customerName!) : '👤' }}</span>
            <span class="tkc-text">
              <small>Customer</small>
              <strong>{{ o?.customerName || foundCustomer()?.fullName || 'Walk-in customer' }}</strong>
            </span>
            <span class="tkc-actions">
              <button type="button" class="tkc-change" (click)="openCustomerPicker(false)">Change</button>
              <button type="button" class="tkc-add" title="Add a new customer"
                      aria-label="Add a new customer" (click)="openCustomerPicker(true)">+</button>
            </span>
          </div>

          <!-- Ticket meta -->
          <div class="tk-meta">
            @if (o) {
              <span class="tkm-chip">{{ o.typeName }}</span>
              @if (o.tableCode) { <span class="tkm-chip">Table {{ o.tableCode }}</span> }
              @if (o.isCreditSale) { <span class="tkm-chip credit">On account</span> }
              @if (o.orderNumber) { <span class="tkm-chip mono">{{ o.orderNumber }}</span> }
              @if (local.owns(o.id)) { <span class="tkm-chip credit">Offline sale</span> }
              <!-- A delivery needs somewhere to go; dispatch only sees it once it has an address. -->
              @if (o.type === 2 && o.status !== 2) {
                <button type="button" class="tkm-chip tkm-addr" [class.missing]="!o.delivery"
                        [disabled]="o.delivery?.status === 3" (click)="setDeliveryAddress()"
                        [title]="o.delivery?.address ?? 'Add the delivery address'">
                  📍 {{ o.delivery ? o.delivery.address : 'Add address' }}
                </button>
              }
              <!-- Who served it. A picker while the ticket is open, a plain chip after. -->
              @if (o.status === 0 && staff().length > 0) {
                <select #staffSel class="tkm-staff" [ngModel]="o.serviceStaffId ?? ''"
                        (ngModelChange)="setServiceStaff($event, staffSel)"
                        [attr.aria-label]="staffLabel()">
                  <option value="">{{ staffLabel() }}: none</option>
                  @for (s of staff(); track s.id) {
                    <option [value]="s.id">{{ s.fullName }}</option>
                  }
                </select>
              } @else if (o.serviceStaffName) {
                <span class="tkm-chip">{{ staffLabel() }}: {{ o.serviceStaffName }}</span>
              }
              <span class="tkm-spacer"></span>
              <span class="muted small">{{ itemCount(o) | number:'1.0-2' }} item{{ itemCount(o) === 1 ? '' : 's' }}</span>
            } @else {
              <span class="muted small">No sale in progress</span>
            }
          </div>

          <!-- Lines -->
          @if (!o) {
            <div class="tk-empty">
              <span class="tke-ico">🛒</span>
              <strong>{{ opening() ? 'Opening ticket…' : 'Ready' }}</strong>
              <p class="muted small">
                Tap a product or scan a barcode — the ticket opens on the first item.
              </p>
              @if (vertical.can('dineIn') && activeType() === 0 && !newTableId) {
                <p class="muted small">Pick a table above if this is a dine-in order.</p>
              }
            </div>
          } @else {
            <div class="tk-lines">
              <div class="tkl-head">
                <span>#</span><span>Item</span><span class="c">Qty</span>
                <span class="r">Price</span><span class="r">Total</span><span></span>
              </div>

              @if (o.lines.length === 0) {
                <div class="tk-empty small-pad">
                  <span class="tke-ico">🧾</span>
                  <strong>Cart is empty</strong>
                  <p class="muted small">Tap a product on the left, or scan a barcode.</p>
                </div>
              }

              @for (line of o.lines; track line.id; let i = $index) {
                <div class="tkl-row" [class.busy]="busyLine() === line.id">
                  <span class="tkl-n">{{ i + 1 }}</span>
                  <span class="tkl-item">
                    <strong>{{ line.productName }}</strong>
                    @if (line.modifiers.length > 0) {
                      <small class="tkl-mods">
                        @for (m of line.modifiers; track m.id) {
                          {{ m.name }}@if (!$last) {, }
                        }
                      </small>
                    }
                    @if (line.notes) { <small class="tkl-mods">"{{ line.notes }}"</small> }
                  </span>

                  @if (o.status === 0) {
                    <span class="tkl-qty">
                      <button type="button" (click)="decLine(line.id, line.quantity)"
                              [disabled]="busyLine() === line.id" aria-label="One less">−</button>
                      <b>{{ line.quantity }}</b>
                      <button type="button" (click)="incLine(line.id, line.quantity)"
                              [disabled]="busyLine() === line.id" aria-label="One more">+</button>
                    </span>
                  } @else {
                    <span class="tkl-qty static"><b>{{ line.quantity }}</b></span>
                  }

                  @if (o.status === 0 && canEditPrice()) {
                    <button type="button" class="r mono price-btn" title="Tap to override the unit price"
                            (click)="overrideLinePrice(line.id, line.unitPriceAmount)">
                      {{ line.unitPriceAmount | number:'1.0-2' }}
                    </button>
                  } @else {
                    <span class="r mono">{{ line.unitPriceAmount | number:'1.0-2' }}</span>
                  }
                  <span class="r mono strong">{{ line.subtotal | number:'1.0-2' }}</span>

                  <span class="tkl-x">
                    @if (o.status === 0) {
                      <button type="button" class="danger" title="Remove line"
                              (click)="removeLine(line.id)">×</button>
                    }
                  </span>
                </div>
              }
            </div>

            <!-- Quick actions -->
            @if (o.status === 0) {
              <div class="tk-quick">
                <button type="button" class="qbtn" (click)="applyDiscount()" [disabled]="o.lines.length === 0">
                  <span>%</span> {{ o.discountAmount > 0 ? 'Discount ' + (o.discountAmount | number:'1.0-2') : 'Discount' }}
                </button>
                @if (o.discountAmount > 0) {
                  <button type="button" class="qbtn" (click)="clearDiscount()"><span>⟲</span> Clear</button>
                }
                <button type="button" class="qbtn" (click)="redeemPoints()"
                        [disabled]="o.lines.length === 0 || !o.customerId">
                  <span>★</span> {{ o.rewardPointsRedeemed > 0 ? o.rewardPointsRedeemed + ' pts' : 'Points' }}
                </button>
                <button type="button" class="qbtn danger" (click)="clearCart()" [disabled]="o.lines.length === 0">
                  <span>🗑</span> Delete all
                </button>
              </div>
            }

            <!-- Totals -->
            <div class="tk-totals">
              <div class="ttl-row"><span>Subtotal</span><span class="mono">{{ o.subtotalAmount | number:'1.2-2' }}</span></div>
              @if (o.discountAmount > 0) {
                <div class="ttl-row neg"><span>Discount</span><span class="mono">−{{ o.discountAmount | number:'1.2-2' }}</span></div>
              }
              @if (o.rewardPointsRedeemed > 0) {
                <div class="ttl-row neg"><span>Points ({{ o.rewardPointsRedeemed }})</span><span class="mono">−{{ o.rewardPointsRedeemedAmount | number:'1.2-2' }}</span></div>
              }
              @if (o.taxAmount > 0) {
                <div class="ttl-row"><span>Tax</span><span class="mono">{{ o.taxAmount | number:'1.2-2' }}</span></div>
              }
              <div class="ttl-grand">
                <span>Total</span>
                <strong class="mono">{{ o.currency }} {{ o.grandTotalAmount | number:'1.2-2' }}</strong>
              </div>
              @if (o.paidTotal > 0 && o.balance > 0.001) {
                <div class="ttl-row due"><span>Balance due</span><span class="mono">{{ o.balance | number:'1.2-2' }}</span></div>
              }
              @if (o.balance < -0.001) {
                <div class="ttl-change"><span>Change due</span><strong class="mono">{{ -o.balance | number:'1.2-2' }}</strong></div>
              }
            </div>

            <!-- Actions -->
            @if (o.status === 0) {
            <!-- Most sales are the exact amount in cash or on a card. One tap takes the
                 payment and closes the ticket, instead of sheet → tender → take → complete. -->
            @if (o.balance > 0.001 && o.lines.length > 0) {
              <div class="quick-tender">
                <button type="button" class="qt qt-cash" [disabled]="finalising()"
                        (click)="quickFinalise(o, 0)">
                  <span class="qt-ico">💵</span>
                  <span class="qt-text">
                    <strong>Cash</strong>
                    <small>{{ o.balance | number:'1.0-2' }}</small>
                  </span>
                </button>
                <button type="button" class="qt qt-card" [disabled]="finalising()"
                        (click)="quickFinalise(o, 1)">
                  <span class="qt-ico">💳</span>
                  <span class="qt-text">
                    <strong>Card</strong>
                    <small>{{ o.balance | number:'1.0-2' }}</small>
                  </span>
                </button>
              </div>
            }

              <div class="tk-actions" [class.with-kot]="vertical.can('kitchen')">
                <button type="button" class="act-sm" (click)="parkOrder()">
                  <span>⏸</span><small>Hold</small>
                </button>
                @if (vertical.can('kitchen')) {
                  <button type="button" class="act-sm kot" (click)="sendToKitchen(o)" [disabled]="o.lines.length === 0"
                          [class.pending]="kotPending(o) > 0"
                          [title]="kotPending(o) > 0 ? 'Print the new items for the kitchen' : 'Print the whole order for the kitchen again'">
                    <span>🍳</span><small>{{ kotPending(o) > 0 ? 'Kitchen' : 'Reprint' }}</small>
                    @if (kotPending(o) > 0) { <em class="kot-badge">{{ kotPending(o) }}</em> }
                  </button>
                }
                <button type="button" class="act-sm" (click)="splitEqually(2)" [disabled]="o.balance <= 0.001">
                  <span>👥</span><small>Split</small>
                </button>
                <button type="button" class="act-pay" (click)="openPay()"
                        [disabled]="o.lines.length === 0">
                  <span class="ap-ico">💳</span>
                  <span class="ap-text">{{ o.balance > 0.001 ? 'Pay' : 'Complete' }}</span>
                  <kbd>F8</kbd>
                </button>
              </div>
            } @else {
              <div class="tk-actions closed" [class.with-kot]="vertical.can('kitchen') && o.status === 1">
                <button type="button" class="act-sm" (click)="printReceipt(o.id)"><span>🖨</span><small>Print</small></button>
                @if (vertical.can('kitchen') && o.status === 1) {
                  <button type="button" class="act-sm kot" (click)="sendToKitchen(o)" [class.pending]="kotPending(o) > 0">
                    <span>🍳</span><small>{{ kotPending(o) > 0 ? 'Kitchen' : 'KOT again' }}</small>
                    @if (kotPending(o) > 0) { <em class="kot-badge">{{ kotPending(o) }}</em> }
                  </button>
                }
                <button type="button" class="act-pay done" (click)="newSale()">
                  <span class="ap-text">{{ o.statusName }} · New sale</span>
                </button>
              </div>
            }
          }
        </aside>
      </div>

      <!-- ============================================================
           FUNCTION KEYS
           ============================================================ -->
      <footer class="fkeys">
        <button type="button" (click)="newSale()"><kbd>F1</kbd> New Sale</button>
        <button type="button" (click)="parkOrder()" [disabled]="!order()"><kbd>F3</kbd> Hold</button>
        <button type="button" (click)="openOrdersPanel()"><kbd>F4</kbd> Orders</button>
        <button type="button" (click)="focusSearch()"><kbd>F9</kbd> Search</button>
        <span class="fk-spacer"></span>
        @if (order(); as o) {
          <span class="fk-total">
            {{ o.lines.length }} line{{ o.lines.length === 1 ? '' : 's' }} ·
            <strong class="mono">{{ o.currency }} {{ o.grandTotalAmount | number:'1.2-2' }}</strong>
          </span>
        }
        <button type="button" class="danger" (click)="voidOrder()" [disabled]="!order()">
          <span>⏻</span> Void sale
        </button>
      </footer>
    </div>

    <app-notification-host />

    <!-- ============================================================
         PAYMENT SHEET
         ============================================================ -->
    @if (payOpen() && order(); as o) {
      <div class="modal-backdrop" (click)="payOpen.set(false)">
        <div class="pay-sheet" (click)="$event.stopPropagation()">
          <div class="ps-head">
            <div>
              <small>Amount due</small>
              <strong class="mono">{{ o.currency }} {{ o.balance > 0 ? (o.balance | number:'1.2-2') : '0.00' }}</strong>
            </div>
            <button type="button" class="ps-x" (click)="payOpen.set(false)" aria-label="Close">×</button>
          </div>

          <div class="ps-body">
            <div class="ps-left">
              <div class="method-tabs">
                @for (m of paymentMethods; track m.value) {
                  <button class="method-tab" type="button"
                          [class.active]="Number(payMethod) === m.value"
                          (click)="payMethod = m.value">
                    <span class="method-ico">{{ m.icon }}</span>
                    <span>{{ m.label }}</span>
                  </button>
                }
              </div>

              @if (Number(payMethod) === 0 && o.balance > 0.001) {
                <div class="quick-cash">
                  <button class="cash-key cash-key-exact" type="button" (click)="setPay(roundUp2(o.balance))">Exact</button>
                  @for (q of quickCashAmounts(o.balance); track q.label) {
                    <button class="cash-key" type="button" (click)="setPay(q.value)">{{ q.label }}</button>
                  }
                </div>
              }

              <div class="pay-amount">
                <span class="pa-label">Tendered</span>
                <span class="pa-value mono">{{ payAmount ? (payAmount | number:'1.2-2') : '0.00' }}</span>
                @if (payAmount > o.balance + 0.001 && Number(payMethod) === 0) {
                  <span class="pa-change">change {{ payAmount - o.balance | number:'1.2-2' }}</span>
                }
              </div>

              <div class="keypad">
                @for (k of keypadKeys; track k) {
                  <button type="button" class="kp"
                          [class.kp-wide]="k === 'C'"
                          [class.kp-fn]="k === 'C' || k === '⌫'"
                          (click)="keyPress(k)">{{ k }}</button>
                }
              </div>

              <button class="btn btn-primary btn-take" type="button"
                      (click)="recordPayment()" [disabled]="!payAmount || payAmount <= 0">
                + Take payment
              </button>
            </div>

            <div class="ps-right">
              <h3>This sale</h3>
              <div class="ps-line"><span>Total</span><span class="mono">{{ o.grandTotalAmount | number:'1.2-2' }}</span></div>
              @for (pmt of o.payments; track pmt.id) {
                <div class="ps-line paid">
                  <span>{{ pmt.methodName }}</span>
                  <span class="mono">−{{ pmt.amount | number:'1.2-2' }}</span>
                </div>
              }
              <div class="ps-line total">
                <span>{{ o.balance > 0.001 ? 'Still due' : 'Settled' }}</span>
                <span class="mono">{{ (o.balance > 0 ? o.balance : 0) | number:'1.2-2' }}</span>
              </div>
              @if (o.balance < -0.001) {
                <div class="ps-change"><span>Change due</span><strong class="mono">{{ -o.balance | number:'1.2-2' }}</strong></div>
              }

              <button class="btn btn-complete" type="button"
                      [disabled]="o.balance > 0.001 || o.lines.length === 0"
                      (click)="closeOrder(); payOpen.set(false)">
                ✓ Complete sale
              </button>

              <!-- Let a regular take the goods now and settle later. Needs a customer:
                   a walk-in has no account to charge. -->
              @if (o.balance > 0.001) {
                @if (o.customerId) {
                  <button class="btn btn-credit" type="button" (click)="closeOnCredit(o)">
                    🧾 Charge {{ o.balance | number:'1.2-2' }} to account
                  </button>
                } @else {
                  <button class="btn" type="button" (click)="payOpen.set(false); openCustomerPicker(false)">
                    👤 Attach a customer to sell on credit
                  </button>
                }
              }
              <button class="btn" type="button" (click)="printReceipt(o.id)" [disabled]="o.lines.length === 0">
                🖨 Print receipt
              </button>
            </div>
          </div>
        </div>
      </div>
    }

    <!-- ============================================================
         CUSTOMER PICKER
         ============================================================ -->
    @if (customerPickerOpen()) {
      <div class="modal-backdrop" (click)="closeCustomerPicker()">
        <div class="modal" (click)="$event.stopPropagation()">
          <div class="orders-head">
            <h2>{{ creatingCustomer() ? 'New customer' : 'Attach a customer' }}</h2>
            <button class="ps-x" type="button" (click)="closeCustomerPicker()" aria-label="Close">×</button>
          </div>

          @if (!creatingCustomer()) {
            <p class="muted small">Look them up by phone, or add them if they're new.</p>
            <div class="field" style="display:flex;gap:0.4rem;">
              <input #phoneBox type="search" placeholder="+92-300-…"
                     [(ngModel)]="phoneLookup"
                     (keydown.enter)="lookupCustomer()" style="flex:1;" />
              <button type="button" class="btn" (click)="lookupCustomer()"
                      [disabled]="!phoneLookup || lookingUp()">
                {{ lookingUp() ? 'Searching…' : 'Find' }}
              </button>
            </div>

            @if (foundCustomer(); as c) {
              <div class="customer-found">
                <div class="customer-avatar">{{ tileInitial(c.fullName) }}</div>
                <div>
                  <strong>{{ c.fullName }}</strong>
                  <div class="muted small">{{ c.phone }} · ★ {{ c.totalRewardPoints }} points</div>
                </div>
              </div>
              <div class="actions">
                <button class="btn" (click)="closeCustomerPicker()">Cancel</button>
                <button class="btn btn-primary" (click)="attachCustomer(c)">
                  {{ order() ? 'Attach to this sale' : 'Use for next sale' }}
                </button>
              </div>
            }

            <!-- Not on file: offer to create them rather than making the cashier
                 leave the till and come back. -->
            @if (notFound()) {
              <div class="not-found">
                <strong>No customer with {{ notFound() }}</strong>
                <p class="muted small">Add them now? You'll be asked for a name next.</p>
                <div class="actions">
                  <button class="btn" (click)="notFound.set(null)">No, keep looking</button>
                  <button class="btn btn-primary" (click)="startCreate(notFound()!)">Yes, add customer</button>
                </div>
              </div>
            }
          } @else {
            <p class="muted small">
              Phone <strong>{{ newCustomer().phone }}</strong> — a couple more details and
              they're on the ticket.
            </p>
            <div class="field">
              <label>Full name *</label>
              <input #nameBox type="text" placeholder="Who is this?"
                     [value]="newCustomer().fullName"
                     (input)="patchNewCustomer('fullName', $any($event.target).value)"
                     (keydown.enter)="saveNewCustomer()" />
            </div>
            <div class="field">
              <label>Phone *</label>
              <input type="text" [value]="newCustomer().phone"
                     (input)="patchNewCustomer('phone', $any($event.target).value)" />
            </div>
            <div class="field">
              <label>Email</label>
              <input type="email" placeholder="Optional"
                     [value]="newCustomer().email"
                     (input)="patchNewCustomer('email', $any($event.target).value)" />
            </div>
            <div class="field">
              <label>Notes</label>
              <input type="text" placeholder="Allergies, usual order, anything worth remembering"
                     [value]="newCustomer().notes"
                     (input)="patchNewCustomer('notes', $any($event.target).value)" />
            </div>
            @if (customerError()) { <div class="field-error">{{ customerError() }}</div> }
            <div class="actions">
              <button class="btn" (click)="creatingCustomer.set(false)" [disabled]="savingCustomer()">Back</button>
              <button class="btn btn-primary" (click)="saveNewCustomer()"
                      [disabled]="savingCustomer() || !newCustomer().fullName.trim() || !newCustomer().phone.trim()">
                {{ savingCustomer() ? 'Saving…' : (order() ? 'Add & attach' : 'Add customer') }}
              </button>
            </div>
          }
        </div>
      </div>
    }

    <!-- ============================================================
         OPEN + RECENT ORDERS
         ============================================================ -->
    @if (offlinePanelOpen()) {
      <div class="modal-backdrop" (click)="offlinePanelOpen.set(false)">
        <div class="modal orders-modal" (click)="$event.stopPropagation()">
          <div class="orders-head">
            <h2>Offline sales on this till</h2>
            <button class="ps-x" type="button" (click)="offlinePanelOpen.set(false)" aria-label="Close">×</button>
          </div>
          <p class="off-lead">
            @if (connectivity.online()) {
              Connected. Finished sales are sent to the server automatically.
            } @else {
              No connection to the server. New sales are saved on this device and sent when it is back.
              Don't clear this browser's data until they are.
            }
          </p>
          @if (local.sales().length === 0) {
            <p class="off-empty">Nothing waiting on this device.</p>
          } @else {
            <table class="off-table">
              <tbody>
                @for (s of local.sales(); track s.id) {
                  <tr>
                    <td>
                      <div class="mono">{{ s.serverOrderNumber ?? s.order.orderNumber }}</div>
                      <div class="muted small">{{ s.order.openedAt | date:'short' }} · {{ s.userEmail }}</div>
                      @if (s.message) { <div class="off-msg">{{ s.message }}</div> }
                    </td>
                    <td class="mono" style="text-align:right;">{{ s.order.grandTotalAmount | number:'1.2-2' }}</td>
                    <td><span class="off-state" [class]="'off-state ' + s.state">{{ offlineStateLabel(s.state) }}</span></td>
                    <td class="off-actions">
                      @if (s.state === 'open') {
                        <button type="button" class="btn" (click)="resumeLocal(s.order)">Resume</button>
                      }
                      @if (s.state !== 'open') {
                        <button type="button" class="btn" (click)="printReceipt(s.order.id)">Receipt</button>
                      }
                      @if (s.state === 'rejected') {
                        <button type="button" class="btn" (click)="sync.retry(s.id)">Try again</button>
                      }
                      @if (s.state === 'synced' || s.state === 'review') {
                        <button type="button" class="btn" (click)="local.dismiss(s.id)">Clear</button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
          @if (connectivity.online() && local.waiting() > 0) {
            <div class="off-foot">
              <button type="button" class="btn primary" [disabled]="sync.syncing()" (click)="sync.syncAll()">
                {{ sync.syncing() ? 'Sending…' : 'Send now' }}
              </button>
            </div>
          }
        </div>
      </div>
    }

    @if (ordersPanelOpen()) {
      <div class="modal-backdrop" (click)="ordersPanelOpen.set(false)">
        <div class="modal orders-modal" (click)="$event.stopPropagation()">
          <div class="orders-head">
            <h2>Orders</h2>
            <button class="ps-x" type="button" (click)="ordersPanelOpen.set(false)" aria-label="Close">×</button>
          </div>

          <div class="orders-tabs">
            <button type="button" class="otab" [class.active]="ordersTab() === 'open'"
                    (click)="ordersTab.set('open')">
              Held / open <span class="r-badge">{{ openOrders().length }}</span>
            </button>
            <button type="button" class="otab" [class.active]="ordersTab() === 'recent'"
                    (click)="ordersTab.set('recent')">Recent</button>
          </div>

          @if (loadingOrders()) {
            <div class="empty">Loading…</div>
          } @else if (ordersInTab().length === 0) {
            <div class="empty">
              @if (ordersTab() === 'open') { Nothing held. Tickets you hold appear here. }
              @else { No sales closed yet. }
            </div>
          } @else {
            <div class="orders-list">
              @for (r of ordersInTab(); track r.id) {
                <button type="button" class="order-card" (click)="resumeOrder(r)">
                  <div class="oc-main">
                    <strong>
                      {{ r.orderNumber || 'Draft ticket' }}
                      @if (r.heldAt && r.status === 0) { <span class="oc-held">Held</span> }
                    </strong>
                    @if (r.holdNote) { <span class="oc-note">“{{ r.holdNote }}”</span> }
                    <span class="oc-meta">
                      {{ r.typeName }}
                      @if (r.tableCode) { · Table {{ r.tableCode }} }
                      @if (r.customerName) { · {{ r.customerName }} }
                      @if (r.serviceStaffName) { · {{ r.serviceStaffName }} }
                      · {{ r.lineCount }} line{{ r.lineCount === 1 ? '' : 's' }}
                    </span>
                    <span class="oc-time muted small">
                      {{ r.heldAt && r.status === 0 ? 'held ' + timeAgo(r.heldAt) : timeAgo(r.openedAt) }}
                    </span>
                  </div>
                  <div class="oc-money">
                    <span class="mono">{{ r.grandTotalAmount | number:'1.2-2' }}</span>
                    @if (r.status === 0 && r.balance > 0.001) {
                      <span class="oc-due">{{ r.balance | number:'1.2-2' }} due</span>
                    } @else if (r.status === 1) {
                      <span class="oc-paid">paid</span>
                    }
                  </div>
                </button>
              }
            </div>
          }
        </div>
      </div>
    }

    <!-- ============================================================
         MODIFIERS
         ============================================================ -->
    @if (modifierPicker(); as picker) {
      <div class="modal-backdrop" (click)="cancelModifierPick()">
        <div class="modal mod-modal" (click)="$event.stopPropagation()">
          <div class="orders-head">
            <h2>{{ picker.product.name }}</h2>
            <button class="ps-x" type="button" (click)="cancelModifierPick()" aria-label="Close">×</button>
          </div>
          <div class="mod-groups">
            @for (g of picker.groups; track g.id) {
              <div class="mod-group">
                <div class="mod-group-header">
                  {{ g.name }}
                  <small class="muted">
                    ({{ g.isRequired ? 'required, ' : '' }}{{ g.minSelect }}–{{ g.maxSelect }})
                  </small>
                </div>
                @for (m of g.modifiers; track m.id) {
                  <label class="mod-option">
                    <input type="checkbox"
                           [checked]="picker.selected.has(m.id)"
                           (change)="toggleModifier(m.id, $any($event.target).checked, g.maxSelect, $any($event.target))" />
                    <span>{{ m.name }}</span>
                    @if (m.priceAdjustmentAmount > 0) {
                      <span class="mono muted">+{{ m.priceAdjustmentAmount | number:'1.2-2' }}</span>
                    }
                  </label>
                }
              </div>
            }
          </div>
          <div class="actions">
            <button class="btn" (click)="cancelModifierPick()">Cancel</button>
            <button class="btn btn-primary" (click)="confirmModifierPick()">Add to order</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    /* =================================================================
       The till is an appliance: it owns the viewport, nothing scrolls
       except the product grid and the ticket lines.
       ================================================================= */
    :host {
      --rail-w: 116px;
      --ticket-w: 438px;
      --top-h: 54px;
      --fkey-h: 46px;
      --till-ink: #0f172a;
      --till-ink-2: #1e293b;
      display: block;
      height: 100vh;
      overflow: hidden;
      background: #eef1f6;
    }

    .till { display: flex; flex-direction: column; height: 100vh; }

    /* ---------------- top status bar ---------------- */
    .till-top {
      flex: 0 0 var(--top-h);
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0 0.65rem;
      background: #fff;
      border-bottom: 1px solid var(--c-border);
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.05);
    }
    .brand { display: flex; align-items: center; gap: 0.5rem; padding-right: 0.4rem; }
    .brand-mark {
      width: 32px; height: 32px;
      display: grid; place-items: center;
      border-radius: 9px;
      background: linear-gradient(135deg, var(--c-primary), var(--c-primary-active));
      color: #fff; font-weight: 800; font-size: 0.8rem; letter-spacing: -0.02em;
    }
    .brand-text {
      display: flex; flex-direction: column; line-height: 1.15;
      strong { font-size: 0.9rem; }
      small { font-size: 0.63rem; color: var(--c-text-muted); text-transform: uppercase; letter-spacing: 0.07em; }
    }

    .top-pill {
      display: inline-flex; align-items: center; gap: 0.35rem;
      height: 34px; padding: 0 0.6rem;
      border: 1px solid var(--c-border);
      border-radius: 9px;
      background: var(--c-surface-alt);
      font-size: 0.83rem; font-weight: 600;
      cursor: pointer;
      &.static { cursor: default; }
      &:focus-within { border-color: var(--c-primary); }
      select {
        border: none; background: none; outline: none;
        font: inherit; color: var(--c-text); cursor: pointer; max-width: 150px;
      }
      .tp-ico { font-size: 0.85rem; }
    }

    .top-stat.off { background: #fee2e2; .dot { background: #dc2626; } strong, small { color: #991b1b; } }
    .top-stat.warn { background: var(--c-warning-soft); .dot { background: var(--c-warning); } strong, small { color: var(--c-warning-fg); } }
    .off-lead { margin: 0 0 0.75rem; font-size: 0.85rem; color: var(--c-text-muted); }
    .off-empty { text-align: center; color: var(--c-text-muted); padding: 1.25rem 0; margin: 0; }
    .off-table { width: 100%; border-collapse: collapse; font-size: 0.85rem;
      td { padding: 0.5rem 0.4rem; border-top: 1px solid var(--c-border); vertical-align: top; } }
    .off-msg { color: var(--c-warning-fg); font-size: 0.78rem; margin-top: 0.2rem; max-width: 26rem; }
    .off-state { padding: 0.12rem 0.5rem; border-radius: 999px; font-size: 0.7rem; font-weight: 700; white-space: nowrap; background: #f3f4f6; color: #4b5563; }
    .off-state.closed { background: #fef3c7; color: #92400e; }
    .off-state.synced { background: #dcfce7; color: #15803d; }
    .off-state.review, .off-state.rejected { background: #fee2e2; color: #b91c1c; }
    .off-actions { display: flex; gap: 0.3rem; justify-content: flex-end; white-space: nowrap; }
    .off-foot { display: flex; justify-content: flex-end; margin-top: 0.75rem; }
    .top-stat {
      border: 0; cursor: pointer; font: inherit; text-align: left;
      display: flex; align-items: center; gap: 0.4rem;
      height: 34px; padding: 0 0.7rem;
      border-radius: 9px; background: var(--c-success-soft);
      .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--c-success); }
      .ts-text { display: flex; flex-direction: column; line-height: 1.15; }
      strong { font-size: 0.78rem; color: var(--c-success-fg); }
      small { font-size: 0.63rem; color: var(--c-success-fg); opacity: 0.8; }
    }

    .top-clock {
      display: flex; flex-direction: column; align-items: flex-end;
      line-height: 1.15; margin-left: auto; padding-right: 0.3rem;
      strong { font-size: 0.95rem; font-variant-numeric: tabular-nums; }
      small { font-size: 0.63rem; color: var(--c-text-muted); }
    }
    .sup-chip {
      font-size: 0.7rem; font-weight: 700;
      padding: 0.25rem 0.5rem; border-radius: var(--radius-pill);
      background: var(--c-warning-soft); color: var(--c-warning-fg);
    }
    .exit-btn {
      width: 34px; height: 34px;
      display: grid; place-items: center;
      border: 1px solid var(--c-border); border-radius: 9px;
      background: var(--c-surface);
      color: var(--c-text-muted); text-decoration: none;
      font-size: 1rem;
      &:hover { background: var(--c-danger-soft); color: var(--c-danger); border-color: var(--c-danger-border); }
    }

    /* ---------------- body: rail | catalog | ticket ---------------- */
    .till-body {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: var(--rail-w) minmax(0, 1fr) var(--ticket-w);
    }

    /* ---- action rail ---- */
    .rail {
      background: linear-gradient(180deg, var(--till-ink) 0%, var(--till-ink-2) 100%);
      display: flex; flex-direction: column;
      padding: 0.5rem 0.4rem;
      gap: 0.2rem;
      overflow-y: auto;
    }
    .rail-spacer { flex: 1; }
    .rail-btn {
      position: relative;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      gap: 0.15rem;
      padding: 0.6rem 0.25rem;
      border: none; border-radius: 10px;
      background: none;
      color: #cbd5e1;
      font: inherit; font-size: 0.72rem; font-weight: 600;
      text-decoration: none; cursor: pointer;
      transition: background var(--t-fast), color var(--t-fast);

      .r-ico { font-size: 1.15rem; line-height: 1; }
      .r-text { text-align: center; line-height: 1.1; }
      kbd {
        font-size: 0.55rem; font-family: var(--font-mono);
        color: #64748b; background: rgba(255,255,255,0.06);
        padding: 0 0.25rem; border-radius: 3px;
      }
      &:hover:not(:disabled) { background: rgba(255,255,255,0.07); color: #fff; }
      &.active, &.primary { background: var(--c-primary); color: #fff; kbd { color: #c7d2fe; } }
      &.primary:hover { background: var(--c-primary-hover); }
      &:disabled { opacity: 0.35; cursor: not-allowed; }
      &.muted-btn { color: #64748b; }
    }
    .r-badge {
      position: absolute; top: 5px; right: 12px;
      min-width: 16px; height: 16px; padding: 0 4px;
      display: grid; place-items: center;
      border-radius: var(--radius-pill);
      background: var(--c-accent); color: #fff;
      font-size: 0.6rem; font-weight: 800;
    }

    /* ---- catalog ---- */
    .catalog { display: flex; flex-direction: column; min-width: 0; min-height: 0; }

    .mode-strip {
      flex: 0 0 auto;
      display: flex; align-items: center; gap: 0.4rem;
      padding: 0.5rem 0.65rem;
      background: #fff;
      border-bottom: 1px solid var(--c-border);
    }
    .mode-btn {
      display: inline-flex; align-items: center; gap: 0.4rem;
      padding: 0.5rem 0.95rem;
      border: 1px solid var(--c-border);
      border-radius: 9px;
      background: var(--c-surface-alt);
      font: inherit; font-size: 0.86rem; font-weight: 650;
      color: var(--c-text-muted); cursor: pointer;
      transition: all var(--t-fast);
      &:hover:not(:disabled) { border-color: var(--c-border-strong); color: var(--c-text); }
      &.on {
        background: var(--c-primary); border-color: var(--c-primary); color: #fff;
        box-shadow: 0 3px 10px rgba(79, 70, 229, 0.3);
      }
      &:disabled { opacity: 0.55; cursor: default; }
    }
    .mode-note { font-size: 0.72rem; color: var(--c-text-subtle); margin-left: 0.3rem; }
    .table-pick {
      display: inline-flex; align-items: center; gap: 0.4rem;
      margin-left: auto; font-size: 0.8rem; color: var(--c-text-muted);
      select {
        padding: 0.4rem 0.5rem; border: 1px solid var(--c-border);
        border-radius: 8px; font: inherit; background: var(--c-surface);
      }
    }

    .cat-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 186px minmax(0, 1fr); }

    /* category rail */
    .cat-rail {
      background: #fff;
      border-right: 1px solid var(--c-border);
      padding: 0.5rem 0.4rem;
      overflow-y: auto;
      display: flex; flex-direction: column; gap: 0.15rem;
    }
    .cr-btn {
      display: flex; align-items: center; gap: 0.5rem;
      padding: 0.6rem 0.6rem;
      border: 1px solid transparent; border-radius: 9px;
      background: none; cursor: pointer;
      font: inherit; font-size: 0.83rem; font-weight: 600;
      color: var(--c-text-muted); text-align: left;
      transition: all var(--t-fast);

      .cr-ico { font-size: 1rem; flex: 0 0 auto; }
      .cr-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cr-n {
        font-size: 0.66rem; font-weight: 800; font-variant-numeric: tabular-nums;
        color: var(--c-text-subtle); background: var(--c-surface-hover);
        padding: 0.05rem 0.35rem; border-radius: var(--radius-pill);
      }
      &:hover { background: var(--c-surface-alt); color: var(--c-text); }
      &.on {
        background: var(--c-primary-soft); border-color: var(--c-primary-soft-strong);
        color: var(--c-primary-active);
        .cr-n { background: var(--c-primary); color: #fff; }
      }
    }

    .cat-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 0.6rem 0.65rem 0; }

    .search-row { display: flex; gap: 0.5rem; flex: 0 0 auto; margin-bottom: 0.6rem; }
    .search-wrap {
      flex: 1;
      display: flex; align-items: center; gap: 0.55rem;
      padding: 0 0.6rem 0 0.85rem;
      background: #fff;
      border: 1.5px solid var(--c-border);
      border-radius: 10px;
      transition: border-color var(--t-fast), box-shadow var(--t-fast);
      &:focus-within { border-color: var(--c-primary); box-shadow: var(--shadow-focus); }
      .s-ico { font-size: 0.95rem; opacity: 0.55; }
      .search {
        flex: 1; min-width: 0;
        border: none; background: none; outline: none;
        font: inherit; font-size: 0.95rem; padding: 0.65rem 0;
        &::placeholder { color: var(--c-text-subtle); }
        &::-webkit-search-cancel-button { display: none; }
      }
      .s-clear {
        border: none; background: none; cursor: pointer;
        font-size: 1.2rem; line-height: 1; color: var(--c-text-subtle);
        &:hover { color: var(--c-text); }
      }
      .scan-badge {
        display: flex; align-items: center;
        padding-left: 0.5rem; border-left: 1px solid var(--c-border);
        svg { width: 22px; height: 15px; fill: var(--c-text-subtle); }
      }
    }
    .view-toggle {
      display: flex; background: #fff;
      border: 1px solid var(--c-border); border-radius: 10px; overflow: hidden;
      button {
        width: 42px; border: none; background: none; cursor: pointer;
        display: grid; place-items: center;
        color: var(--c-text-subtle);
        svg { width: 15px; height: 15px; fill: currentColor; }
        &.on { background: var(--c-primary); color: #fff; }
      }
    }

    /* product grid */
    .product-grid {
      flex: 1; min-height: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
      grid-auto-rows: max-content;
      gap: 0.6rem;
      overflow-y: auto;
      padding-bottom: 0.7rem;
    }
    .tile {
      position: relative;
      background: #fff;
      border: 1px solid var(--c-border);
      border-radius: 12px;
      padding: 0; text-align: left; cursor: pointer;
      display: flex; flex-direction: column; overflow: hidden;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
      font-family: inherit;
      transition: transform var(--t-fast), box-shadow var(--t-fast), border-color var(--t-fast);
      &:hover:not(:disabled) {
        transform: translateY(-3px);
        box-shadow: 0 8px 20px rgba(15, 23, 42, 0.12);
        border-color: var(--c-primary-soft-strong);
      }
      &:active:not(:disabled) { transform: translateY(0) scale(0.98); }
      &:disabled { cursor: not-allowed; }
      &:focus-visible { outline: 2px solid var(--c-primary); outline-offset: 2px; }
    }
    .tile-media {
      position: relative; aspect-ratio: 4 / 3;
      background: var(--c-surface-hover); overflow: hidden;
      img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .tile-initial {
        width: 100%; height: 100%; display: grid; place-items: center;
        color: #fff; font-weight: 800; font-size: 1.6rem;
      }
    }
    /* "86" is kitchen shorthand for sold out; the tile stays visible so staff can see
       what they can't sell rather than the item silently vanishing. */
    .tile-flag {
      position: absolute; inset: 0; display: grid; place-items: center;
      background: rgba(15, 23, 42, 0.55);
      color: #fff; font-weight: 800; font-size: 1.05rem; letter-spacing: 0.08em;
    }
    .tile-body { padding: 0.5rem 0.6rem 0.6rem; }
    .tile-name {
      font-weight: 640; font-size: 0.83rem; line-height: 1.25; color: var(--c-text);
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
      min-height: 2.05em;
    }
    .tile-price {
      margin-top: 0.2rem;
      font-weight: 800; font-size: 0.9rem; color: var(--c-primary-active);
      font-variant-numeric: tabular-nums;
    }
    .tile-rule {
      font-size: 0.64rem; color: var(--c-accent-fg);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      s { opacity: 0.7; margin-right: 0.25rem; }
    }
    .tile.unavailable .tile-name, .tile.unavailable .tile-price { color: var(--c-text-subtle); }

    .tile.skeleton {
      height: 178px; border-color: var(--c-divider);
      background: linear-gradient(100deg, #f1f5f9 30%, #e2e8f0 50%, #f1f5f9 70%);
      background-size: 220% 100%;
      animation: shimmer 1.3s linear infinite;
      pointer-events: none;
    }
    @keyframes shimmer { from { background-position: 180% 0; } to { background-position: -80% 0; } }

    /* product list view */
    .product-list { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 0.7rem; display: flex; flex-direction: column; gap: 0.3rem; }
    .plist-row {
      display: flex; align-items: center; gap: 0.7rem;
      padding: 0.45rem 0.6rem;
      background: #fff; border: 1px solid var(--c-border); border-radius: 10px;
      cursor: pointer; font: inherit; text-align: left;
      &:hover:not(:disabled) { border-color: var(--c-primary-soft-strong); background: var(--c-surface-alt); }
      &:disabled { opacity: 0.6; cursor: not-allowed; }
    }
    .pl-thumb {
      width: 38px; height: 38px; border-radius: 8px; overflow: hidden; flex: 0 0 auto;
      img { width: 100%; height: 100%; object-fit: cover; }
      .tile-initial { width: 100%; height: 100%; display: grid; place-items: center; color: #fff; font-weight: 800; }
    }
    .pl-name { flex: 1; min-width: 0; display: flex; flex-direction: column;
      strong { font-size: 0.87rem; font-weight: 600; }
      small { font-size: 0.68rem; color: var(--c-text-subtle); }
    }
    .pl-86 { font-size: 0.65rem; font-weight: 800; color: var(--c-danger); }
    .pl-price { font-weight: 700; color: var(--c-primary-active); }

    .empty-grid {
      grid-column: 1 / -1;
      display: flex; flex-direction: column; align-items: center; gap: 0.2rem;
      padding: 3rem 1rem; color: var(--c-text-subtle);
      .empty-icon { font-size: 2.4rem; opacity: 0.6; }
      p { margin: 0; }
    }

    /* ---------------- ticket ---------------- */
    .ticket {
      background: #fff;
      border-left: 1px solid var(--c-border);
      display: flex; flex-direction: column;
      min-height: 0;
      box-shadow: -2px 0 10px rgba(15, 23, 42, 0.04);
    }

    .tk-customer {
      flex: 0 0 auto;
      display: flex; align-items: center; gap: 0.6rem;
      padding: 0.7rem 0.85rem;
      border-bottom: 1px solid var(--c-divider);
      background: linear-gradient(135deg, var(--c-primary-soft) 0%, #fff 100%);
    }
    .tkc-avatar {
      width: 34px; height: 34px; border-radius: 50%;
      display: grid; place-items: center;
      background: var(--c-primary); color: #fff; font-weight: 700; font-size: 0.85rem;
    }
    .tkc-text {
      display: flex; flex-direction: column; line-height: 1.2; min-width: 0;
      small { font-size: 0.64rem; text-transform: uppercase; letter-spacing: 0.07em; color: var(--c-text-muted); }
      strong { font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
    .tkc-change {
      padding: 0.35rem 0.7rem;
      border: 1px solid var(--c-primary-soft-strong); border-radius: 8px;
      background: #fff; color: var(--c-primary); font: inherit; font-size: 0.78rem; font-weight: 700;
      cursor: pointer;
      &:hover { background: var(--c-primary-soft); }
    }

    .tk-meta {
      flex: 0 0 auto;
      display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;
      padding: 0.5rem 0.85rem;
      border-bottom: 1px solid var(--c-divider);
    }
    .tkm-chip {
      font-size: 0.7rem; font-weight: 700;
      padding: 0.15rem 0.5rem; border-radius: var(--radius-pill);
      background: var(--c-surface-alt); border: 1px solid var(--c-border); color: var(--c-text-muted);
    }
    .tkm-chip.credit {
      background: var(--c-warning-soft); border-color: var(--c-warning);
      color: var(--c-warning-fg); font-weight: 700;
    }
    .tkm-addr { cursor: pointer; max-width: 14rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tkm-addr.missing { background: var(--c-warning-soft); border-color: var(--c-warning); color: var(--c-warning-fg); }
    .tkm-spacer { flex: 1; }

    .tk-lines { flex: 1; min-height: 0; overflow-y: auto; }
    .tkl-head, .tkl-row {
      display: grid;
      grid-template-columns: 1.3rem minmax(0, 1fr) 4.9rem 3.4rem 4.3rem 1.5rem;
      gap: 0.35rem;
      align-items: center;
      padding: 0.5rem 0.7rem;
    }
    .tkl-head {
      position: sticky; top: 0; z-index: 1;
      background: var(--c-surface-alt);
      border-bottom: 1px solid var(--c-border);
      font-size: 0.63rem; font-weight: 800; letter-spacing: 0.06em;
      text-transform: uppercase; color: var(--c-text-muted);
      .c { text-align: center; } .r { text-align: right; }
    }
    .tkl-row {
      border-bottom: 1px solid var(--c-divider);
      &:hover { background: var(--c-surface-alt); }
      &.busy { opacity: 0.5; pointer-events: none; }
      .r { text-align: right; }
      .strong { font-weight: 700; }
    }
    .tkl-n {
      width: 1.35rem; height: 1.35rem; border-radius: 6px;
      display: grid; place-items: center;
      background: var(--c-primary-soft); color: var(--c-primary-active);
      font-size: 0.68rem; font-weight: 800;
    }
    .tkl-item {
      display: flex; flex-direction: column; min-width: 0;
      strong { font-size: 0.84rem; font-weight: 600; line-height: 1.2; }
    }
    .tkl-mods { font-size: 0.68rem; color: var(--c-text-muted); }
    .tkl-qty {
      display: inline-flex; align-items: center; justify-content: center;
      border: 1px solid var(--c-border); border-radius: var(--radius-pill);
      overflow: hidden; background: #fff;
      button {
        width: 1.55rem; height: 1.55rem;
        border: none; background: none; cursor: pointer;
        font-size: 0.95rem; font-weight: 800; line-height: 1; color: var(--c-text-muted);
        &:hover:not(:disabled) { background: var(--c-primary-soft); color: var(--c-primary-active); }
        &:disabled { opacity: 0.4; }
      }
      b { min-width: 1.5rem; text-align: center; font-variant-numeric: tabular-nums; font-size: 0.85rem; }
      &.static { border-color: transparent; }
    }
    /* The price cell is the override control — one less button crowding the row. */
    .price-btn {
      border: none; background: none; padding: 0; cursor: pointer;
      font: inherit; font-family: var(--font-mono); color: var(--c-text);
      border-bottom: 1px dashed var(--c-border-strong);
      &:hover { color: var(--c-primary); border-bottom-color: var(--c-primary); }
    }

    .tkl-x {
      display: flex; gap: 0.1rem; justify-content: flex-end;
      button {
        width: 1.4rem; height: 1.4rem;
        border: none; border-radius: 5px; background: none; cursor: pointer;
        color: var(--c-text-subtle); font-size: 0.85rem;
        &:hover { background: var(--c-surface-hover); color: var(--c-text); }
        &.danger:hover { background: var(--c-danger-soft); color: var(--c-danger); }
      }
    }

    .tk-empty {
      display: flex; flex-direction: column; align-items: center; gap: 0.3rem;
      padding: 2.5rem 1.2rem; text-align: center;
      .tke-ico { font-size: 2rem; opacity: 0.6; }
      p { margin: 0; }
      &.small-pad { padding: 1.8rem 1rem; }
    }

    .tk-quick {
      flex: 0 0 auto;
      display: grid; grid-template-columns: repeat(auto-fit, minmax(80px, 1fr));
      gap: 0.3rem;
      padding: 0.5rem 0.85rem;
      border-top: 1px solid var(--c-divider);
    }
    .qbtn {
      display: flex; flex-direction: column; align-items: center; gap: 0.1rem;
      padding: 0.4rem 0.2rem;
      border: 1px solid var(--c-border); border-radius: 9px;
      background: var(--c-surface-alt); cursor: pointer;
      font: inherit; font-size: 0.7rem; font-weight: 650; color: var(--c-text-muted);
      span { font-size: 0.95rem; }
      &:hover:not(:disabled) { border-color: var(--c-primary); color: var(--c-primary-active); background: var(--c-primary-soft); }
      &.danger:hover:not(:disabled) { border-color: var(--c-danger-border); color: var(--c-danger); background: var(--c-danger-soft); }
      &:disabled { opacity: 0.45; cursor: not-allowed; }
    }

    .tk-totals {
      flex: 0 0 auto;
      padding: 0.6rem 0.85rem;
      border-top: 1px solid var(--c-border);
      background: var(--c-surface-alt);
    }
    .ttl-row {
      display: flex; justify-content: space-between;
      padding: 0.13rem 0;
      font-size: 0.84rem; color: var(--c-text-muted);
      .mono { color: var(--c-text); font-weight: 600; }
      &.neg .mono { color: var(--c-danger); }
      &.due { font-weight: 700; color: var(--c-warning-fg); .mono { color: var(--c-warning-fg); } }
    }
    /* The one number the cashier and the customer both read. */
    .ttl-grand {
      display: flex; align-items: baseline; justify-content: space-between;
      margin-top: 0.35rem; padding-top: 0.45rem;
      border-top: 2px dashed var(--c-border-strong);
      span { font-size: 1rem; font-weight: 800; }
      strong {
        font-size: 1.65rem; font-weight: 800; letter-spacing: -0.02em;
        color: var(--c-text-strong); font-variant-numeric: tabular-nums;
      }
    }
    .ttl-change {
      display: flex; justify-content: space-between; align-items: center;
      margin-top: 0.4rem; padding: 0.4rem 0.6rem;
      border-radius: 8px; background: var(--c-success-soft); color: var(--c-success-fg);
      font-size: 0.8rem; font-weight: 700;
      strong { font-size: 1.05rem; }
    }

    /* Exact-amount finalise. Deliberately big and thumb-sized — this is the button a
       cashier hits hundreds of times a day. */
    .quick-tender {
      flex: 0 0 auto;
      display: grid; grid-template-columns: 1fr 1fr; gap: 0.4rem;
      padding: 0.6rem 0.85rem 0;
    }
    .qt {
      display: flex; align-items: center; justify-content: center; gap: 0.5rem;
      padding: 0.65rem 0.4rem;
      border: 1.5px solid var(--c-border); border-radius: 11px;
      background: var(--c-surface); cursor: pointer;
      font: inherit; color: var(--c-text);
      transition: border-color var(--t-fast), background var(--t-fast), transform var(--t-fast);

      .qt-ico { font-size: 1.25rem; }
      .qt-text { display: flex; flex-direction: column; line-height: 1.15; }
      strong { font-size: 0.9rem; }
      small { font-size: 0.75rem; color: var(--c-text-muted); font-variant-numeric: tabular-nums; }

      &:active:not(:disabled) { transform: translateY(1px); }
      &:disabled { opacity: 0.5; cursor: not-allowed; }
    }
    .qt-cash:hover:not(:disabled) {
      border-color: var(--c-success); background: var(--c-success-soft);
      strong, small { color: var(--c-success-fg); }
    }
    .qt-card:hover:not(:disabled) {
      border-color: var(--c-primary); background: var(--c-primary-soft);
      strong, small { color: var(--c-primary-active); }
    }

    .tk-actions {
      flex: 0 0 auto;
      display: grid; grid-template-columns: 74px 74px minmax(0, 1fr);
      gap: 0.4rem;
      padding: 0.6rem 0.85rem 0.75rem;
      border-top: 1px solid var(--c-divider);

      /* A closed ticket only has Print + New sale. */
      &.closed { grid-template-columns: 74px minmax(0, 1fr); }
      &.with-kot { grid-template-columns: 62px 62px 62px minmax(0, 1fr); }
      &.closed.with-kot { grid-template-columns: 74px 74px minmax(0, 1fr); }
      .kot { position: relative; }
      .kot.pending { border-color: var(--c-warning); background: var(--c-warning-soft); }
      .kot-badge {
        position: absolute; top: 3px; right: 3px; min-width: 17px; height: 17px; padding: 0 4px;
        border-radius: 9px; background: var(--c-warning); color: #fff;
        font-size: 0.66rem; font-weight: 700; font-style: normal; line-height: 17px; text-align: center;
      }
    }
    .act-sm {
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.1rem;
      border: 1px solid var(--c-border); border-radius: 11px;
      background: var(--c-surface-alt); cursor: pointer;
      font: inherit; color: var(--c-text-muted);
      span { font-size: 1.1rem; }
      small { font-size: 0.68rem; font-weight: 700; }
      &:hover:not(:disabled) { border-color: var(--c-primary); color: var(--c-primary-active); }
      &:disabled { opacity: 0.45; cursor: not-allowed; }
    }
    /* Pay is the loudest control on the screen, and green the way every till is. */
    .act-pay {
      display: flex; align-items: center; justify-content: center; gap: 0.5rem;
      border: none; border-radius: 11px;
      background: linear-gradient(135deg, #16a34a, #15803d);
      color: #fff; cursor: pointer;
      font: inherit; font-size: 1.05rem; font-weight: 800;
      box-shadow: 0 6px 16px rgba(21, 128, 61, 0.32);
      transition: filter var(--t-fast), transform var(--t-fast);
      .ap-ico { font-size: 1.2rem; }
      kbd {
        font-size: 0.6rem; font-family: var(--font-mono);
        background: rgba(255,255,255,0.2); padding: 0.1rem 0.3rem; border-radius: 4px;
      }
      &:hover:not(:disabled) { filter: brightness(1.06); }
      &:active:not(:disabled) { transform: translateY(1px); }
      &:disabled { opacity: 0.5; cursor: not-allowed; box-shadow: none; }
      &.done { background: linear-gradient(135deg, var(--c-primary), var(--c-primary-active)); box-shadow: none; font-size: 0.9rem; }
    }

    /* ---------------- function-key footer ---------------- */
    .fkeys {
      flex: 0 0 var(--fkey-h);
      display: flex; align-items: center; gap: 0.35rem;
      padding: 0 0.6rem;
      background: #fff;
      border-top: 1px solid var(--c-border);

      button {
        display: inline-flex; align-items: center; gap: 0.35rem;
        padding: 0.4rem 0.7rem;
        border: 1px solid var(--c-border); border-radius: 8px;
        background: var(--c-surface-alt); cursor: pointer;
        font: inherit; font-size: 0.78rem; font-weight: 650; color: var(--c-text-muted);
        &:hover:not(:disabled) { border-color: var(--c-primary); color: var(--c-primary-active); }
        &:disabled { opacity: 0.4; cursor: not-allowed; }
        &.danger:hover:not(:disabled) { border-color: var(--c-danger-border); color: var(--c-danger); background: var(--c-danger-soft); }
      }
      kbd {
        font-family: var(--font-mono); font-size: 0.62rem; font-weight: 700;
        background: var(--c-surface-hover); color: var(--c-text-subtle);
        padding: 0.05rem 0.3rem; border-radius: 4px;
      }
    }
    .fk-spacer { flex: 1; }
    .fk-total { font-size: 0.82rem; color: var(--c-text-muted); margin-right: 0.4rem; }

    /* ---------------- payment sheet ---------------- */
    .modal-backdrop {
      position: fixed; inset: 0; z-index: 200;
      background: rgba(15, 23, 42, 0.55);
      display: grid; place-items: center;
      padding: 1rem;
      animation: fade-in 0.12s ease-out;
    }
    .pay-sheet {
      width: min(760px, 96vw);
      background: #fff; border-radius: 16px; overflow: hidden;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
      animation: pop 0.14s ease-out;
    }
    .ps-head {
      display: flex; align-items: center; justify-content: space-between;
      padding: 0.9rem 1.1rem;
      background: linear-gradient(135deg, var(--c-primary), var(--c-primary-active));
      color: #fff;
      small { display: block; font-size: 0.68rem; opacity: 0.8; text-transform: uppercase; letter-spacing: 0.08em; }
      strong { font-size: 1.7rem; font-weight: 800; font-variant-numeric: tabular-nums; }
    }
    .ps-x {
      width: 32px; height: 32px; border-radius: 8px;
      border: none; background: rgba(255,255,255,0.16); color: #fff;
      font-size: 1.2rem; cursor: pointer;
      &:hover { background: rgba(255,255,255,0.28); }
    }
    .ps-body { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 1rem; padding: 1rem 1.1rem 1.2rem; }
    .ps-left { display: flex; flex-direction: column; gap: 0.55rem; }
    .ps-right {
      display: flex; flex-direction: column; gap: 0.35rem;
      padding: 0.85rem;
      background: var(--c-surface-alt);
      border: 1px solid var(--c-border); border-radius: 12px;
      h3 { margin: 0 0 0.3rem; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.07em; color: var(--c-text-muted); }
    }
    .ps-line {
      display: flex; justify-content: space-between; font-size: 0.85rem; color: var(--c-text-muted);
      .mono { color: var(--c-text); font-weight: 600; }
      &.paid .mono { color: var(--c-success); }
      &.total {
        margin-top: 0.35rem; padding-top: 0.4rem;
        border-top: 1px dashed var(--c-border-strong);
        font-weight: 800; color: var(--c-text-strong);
        .mono { font-size: 1.05rem; }
      }
    }
    .ps-change {
      margin-top: 0.4rem; padding: 0.45rem 0.6rem;
      border-radius: 8px; background: var(--c-success-soft); color: var(--c-success-fg);
      display: flex; justify-content: space-between; font-size: 0.8rem; font-weight: 700;
    }
    .btn-complete {
      margin-top: auto;
      background: linear-gradient(135deg, #16a34a, #15803d);
      color: #fff; border: none; font-weight: 800; font-size: 0.95rem;
      padding: 0.75rem; border-radius: 10px; cursor: pointer;
      &:disabled { opacity: 0.45; cursor: not-allowed; }
      &:hover:not(:disabled) { filter: brightness(1.06); }
    }
    .btn-take { padding: 0.7rem; font-weight: 700; }
    .btn-credit {
      background: var(--c-warning-soft);
      border: 1px solid var(--c-warning);
      color: var(--c-warning-fg);
      font-weight: 700; padding: 0.65rem; border-radius: 10px; cursor: pointer;
      &:hover { filter: brightness(0.98); }
    }

    .method-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.35rem; }
    .method-tab {
      display: flex; flex-direction: column; align-items: center; gap: 0.15rem;
      padding: 0.5rem 0.2rem;
      border: 1px solid var(--c-border); border-radius: 10px;
      background: var(--c-surface); cursor: pointer;
      font: inherit; font-size: 0.72rem; font-weight: 650; color: var(--c-text-muted);
      .method-ico { font-size: 1.1rem; }
      &.active { border-color: var(--c-primary); background: var(--c-primary-soft); color: var(--c-primary-active); }
    }
    .quick-cash { display: grid; grid-template-columns: repeat(5, 1fr); gap: 0.35rem; }
    .cash-key {
      padding: 0.55rem 0.3rem;
      border: 1px solid var(--c-border-strong); border-radius: 9px;
      background: var(--c-surface);
      font-family: var(--font-mono); font-weight: 700; font-size: 0.85rem;
      color: var(--c-text); cursor: pointer;
      &:hover { background: var(--c-primary-soft); border-color: var(--c-primary); }
    }
    .cash-key-exact {
      background: linear-gradient(135deg, #f59e0b, #d97706);
      color: #fff; border-color: transparent; font-family: inherit;
      &:hover { filter: brightness(1.05); background: linear-gradient(135deg, #f59e0b, #d97706); }
    }

    .pay-amount {
      display: flex; align-items: baseline; gap: 0.5rem;
      padding: 0.55rem 0.8rem;
      border: 1px solid var(--c-border); border-radius: 10px;
      background: var(--c-surface-alt);
    }
    .pa-label { font-size: 0.66rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--c-text-muted); }
    .pa-value { margin-left: auto; font-size: 1.5rem; font-weight: 800; font-variant-numeric: tabular-nums; }
    .pa-change {
      font-size: 0.7rem; font-weight: 800; color: var(--c-success-fg);
      background: var(--c-success-soft); padding: 0.1rem 0.4rem; border-radius: var(--radius-pill);
    }

    /* Tills are touchscreens, where a number input's spinners are unusable. */
    .keypad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.35rem; }
    .kp {
      padding: 0.7rem 0;
      border: 1px solid var(--c-border-strong); border-radius: 10px;
      background: var(--c-surface); color: var(--c-text-strong);
      font-family: var(--font-mono); font-size: 1.15rem; font-weight: 700;
      cursor: pointer;
      &:hover { background: var(--c-primary-soft); border-color: var(--c-primary); }
      &:active { transform: translateY(1px); background: var(--c-primary-soft-strong); }
    }
    .kp-fn { color: var(--c-danger); font-family: inherit; font-size: 0.95rem; }
    .kp-wide { grid-column: 1 / -1; }

    /* ---------------- generic modals ---------------- */
    .modal {
      width: min(560px, 96vw);
      max-height: 86vh; overflow-y: auto;
      background: #fff; border-radius: 14px; padding: 1.1rem 1.2rem 1.2rem;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
      animation: pop 0.14s ease-out;
      h2 { margin: 0 0 0.35rem; font-size: 1.05rem; }
      .actions { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 1rem; }
      .field { margin: 0.6rem 0; }
      input {
        padding: 0.6rem 0.8rem; border: 1px solid var(--c-border-strong);
        border-radius: 9px; font: inherit;
        &:focus { outline: none; border-color: var(--c-primary); box-shadow: var(--shadow-focus); }
      }
    }
    .orders-modal { width: min(620px, 96vw); }
    .mod-modal { width: min(600px, 96vw); }
    .orders-head {
      display: flex; align-items: center; justify-content: space-between;
      margin-bottom: 0.5rem;
      .ps-x { background: var(--c-surface-hover); color: var(--c-text-muted); }
    }
    .orders-tabs { display: flex; gap: 0.25rem; border-bottom: 1px solid var(--c-border); margin-bottom: 0.75rem; }
    .otab {
      display: inline-flex; align-items: center; gap: 0.4rem;
      padding: 0.45rem 0.85rem; margin-bottom: -1px;
      border: none; background: none; cursor: pointer;
      font: inherit; font-size: 0.86rem; font-weight: 650; color: var(--c-text-muted);
      border-bottom: 2px solid transparent;
      .r-badge { position: static; background: var(--c-surface-hover); color: var(--c-text-muted); }
      &.active {
        color: var(--c-primary); border-bottom-color: var(--c-primary);
        .r-badge { background: var(--c-primary); color: #fff; }
      }
    }
    .orders-list { display: flex; flex-direction: column; gap: 0.4rem; max-height: 52vh; overflow-y: auto; }
    .order-card {
      display: flex; align-items: center; justify-content: space-between; gap: 0.75rem;
      width: 100%; text-align: left;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--c-border); border-radius: 10px;
      background: #fff; cursor: pointer; font: inherit;
      &:hover { border-color: var(--c-primary); background: var(--c-surface-alt); }
    }
    .oc-main { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; }
    .oc-meta { font-size: 0.76rem; color: var(--c-text-muted); }
    .oc-time { display: block; }
    .oc-held {
      margin-left: 0.35rem; padding: 0.05rem 0.4rem; border-radius: 4px;
      background: #fef3c7; color: #92400e;
      font-size: 0.66rem; font-weight: 700; text-transform: uppercase; vertical-align: middle;
    }
    .oc-note { font-size: 0.8rem; font-style: italic; color: var(--till-ink); }
    .tkm-staff {
      max-width: 11rem; padding: 0.12rem 0.3rem;
      border: 1px solid var(--c-border); border-radius: 6px;
      background: #fff; font-size: 0.72rem; color: inherit;
    }
    .oc-money { text-align: right; display: flex; flex-direction: column; gap: 0.1rem; }
    .oc-due { font-size: 0.7rem; font-weight: 800; color: var(--c-warning-fg); }
    .oc-paid { font-size: 0.7rem; font-weight: 800; color: var(--c-success); }

    .mod-groups { display: flex; flex-direction: column; gap: 0.6rem; }
    .mod-group { border: 1px solid var(--c-border); border-radius: 10px; padding: 0.6rem 0.75rem; }
    .mod-group-header { font-weight: 700; font-size: 0.85rem; margin-bottom: 0.35rem; }
    .mod-option {
      display: flex; align-items: center; gap: 0.5rem;
      padding: 0.3rem 0; font-size: 0.86rem;
      input { accent-color: var(--c-primary); }
      .mono { margin-left: auto; }
    }

    .tkc-actions { margin-left: auto; display: flex; gap: 0.3rem; }
    .tkc-add {
      width: 2rem;
      border: 1px solid var(--c-primary-soft-strong); border-radius: 8px;
      background: #fff; color: var(--c-primary);
      font: inherit; font-size: 1.05rem; font-weight: 700; line-height: 1;
      cursor: pointer;
      &:hover { background: var(--c-primary-soft); }
    }
    .not-found {
      margin-top: 0.75rem;
      padding: 0.75rem 0.85rem;
      border: 1px dashed var(--c-warning, #d97706);
      border-radius: var(--radius-md);
      background: var(--c-warning-soft);
      p { margin: 0.2rem 0 0; }
      .actions { margin-top: 0.6rem; }
    }

    .customer-found {
      display: flex; align-items: center; gap: 0.6rem;
      padding: 0.6rem 0.75rem; margin-top: 0.5rem;
      border-radius: 10px; background: var(--c-success-soft);
    }
    .customer-avatar {
      width: 34px; height: 34px; border-radius: 50%;
      display: grid; place-items: center;
      background: var(--c-success); color: #fff; font-weight: 700;
    }

    .empty { padding: 2rem 1rem; text-align: center; color: var(--c-text-subtle); font-size: 0.88rem; }
    .mono { font-family: var(--font-mono); }
    .small { font-size: 0.78rem; }
    .muted { color: var(--c-text-muted); }

    @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
    @keyframes pop { from { transform: scale(0.97); opacity: 0; } to { transform: scale(1); opacity: 1; } }

    /* ---------------- narrower screens ---------------- */
    @media (max-width: 1400px) {
      :host { --rail-w: 96px; --ticket-w: 360px; }
      .cat-body { grid-template-columns: 148px minmax(0, 1fr); }
    }
    @media (max-width: 1150px) {
      .cat-body { grid-template-columns: minmax(0, 1fr); }
      .cat-rail {
        flex-direction: row; overflow-x: auto; overflow-y: hidden;
        border-right: none; border-bottom: 1px solid var(--c-border);
        .cr-btn { flex: 0 0 auto; }
        .cr-text { max-width: 110px; }
      }
      .ps-body { grid-template-columns: minmax(0, 1fr); }
    }
  `]
})
export class PosComponent {
  private readonly branchesApi = inject(BranchesApi);
  private readonly categoriesApi = inject(CategoriesApi);
  private readonly productsApi = inject(ProductsApi);
  private readonly tablesApi = inject(TablesApi);
  /** The branch the user picked in the top bar — the till must obey it, not guess. */
  private readonly location = inject(ActiveLocationService);
  /** Table service and KDS are restaurant-only; the till adapts to the vertical. */
  protected readonly vertical = inject(VerticalService);
  private readonly customersApi = inject(CustomersApi);
  private readonly modGroupsApi = inject(ModifierGroupsApi);
  private readonly ordersApi = inject(OrdersApi);
  protected readonly connectivity = inject(ConnectivityService);
  protected readonly local = inject(LocalOrdersService);
  protected readonly sync = inject(OfflineSyncService);
  private readonly printAgent = inject(PrintAgentService);
  protected readonly offlinePanelOpen = signal(false);

  protected offlineStateLabel(state: LocalSaleState): string {
    return { open: 'In progress', closed: 'Waiting to send', synced: 'Sent', review: 'Sent — check it', rejected: 'Not accepted' }[state];
  }

  /** Put a ticket that was being rung up offline back on the screen. */
  protected resumeLocal(o: OrderDto): void {
    this.order.set(o);
    this.offlinePanelOpen.set(false);
    this.setPay(Math.max(0, o.balance));
  }
  private readonly notify = inject(NotificationService);
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  /** Staff who can be put down as having served a ticket at the selected branch. */
  protected readonly staff = signal<ServiceStaffDto[]>([]);

  /** A restaurant has servers; a shop floor has sales reps. Same field, different word. */
  protected staffLabel(): string {
    return this.vertical.can('dineIn') ? 'Server' : 'Sales rep';
  }

  protected setServiceStaff(userId: string, select: HTMLSelectElement): void {
    const o = this.order();
    if (!o) return;
    this.ordersApi.setServiceStaff(o.id, userId || null).subscribe({
      next: updated => this.order.set(updated),
      error: err => {
        // The model never changed, so Angular won't repaint the select — put it back by
        // hand or it would go on showing a server the ticket doesn't have.
        select.value = o.serviceStaffId ?? '';
        this.notify.error(userMessage(err));
      }
    });
  }

  // ---- till chrome ----
  /** Wall clock for the status bar; a minute's resolution is plenty. */
  protected readonly now = signal(new Date());
  protected clockTime(): string {
    return this.now().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  protected clockDate(): string {
    return this.now().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }

  protected readonly viewMode = signal<'grid' | 'list'>('grid');

  // ---- customer picker ----
  protected readonly lookingUp = signal(false);
  /** The phone that was searched for and not found, so we can offer to create it. */
  protected readonly notFound = signal<string | null>(null);
  protected readonly creatingCustomer = signal(false);
  protected readonly savingCustomer = signal(false);
  protected readonly customerError = signal<string | null>(null);
  protected readonly newCustomer = signal({ fullName: '', phone: '', email: '', notes: '' });

  protected openCustomerPicker(straightToCreate: boolean): void {
    this.notFound.set(null);
    this.customerError.set(null);
    this.foundCustomer.set(null);
    if (straightToCreate) {
      this.newCustomer.set({ fullName: '', phone: this.phoneLookup.trim(), email: '', notes: '' });
      this.creatingCustomer.set(true);
    } else {
      this.creatingCustomer.set(false);
    }
    this.customerPickerOpen.set(true);
  }

  protected closeCustomerPicker(): void {
    if (this.savingCustomer()) return;
    this.customerPickerOpen.set(false);
    this.creatingCustomer.set(false);
    this.notFound.set(null);
  }

  protected patchNewCustomer(key: 'fullName' | 'phone' | 'email' | 'notes', value: string): void {
    this.newCustomer.update(v => ({ ...v, [key]: value }));
    this.customerError.set(null);
  }

  /** Carry the searched-for number straight into the form — it's already correct. */
  protected startCreate(phone: string): void {
    this.newCustomer.set({ fullName: '', phone, email: '', notes: '' });
    this.notFound.set(null);
    this.creatingCustomer.set(true);
  }

  protected saveNewCustomer(): void {
    const v = this.newCustomer();
    if (!v.fullName.trim() || !v.phone.trim() || this.savingCustomer()) return;

    this.savingCustomer.set(true);
    this.customersApi.create({
      fullName: v.fullName.trim(),
      phone: v.phone.trim(),
      email: v.email.trim() || null,
      notes: v.notes.trim() || null,
      type: ContactType.Customer
    }).subscribe({
      next: created => {
        this.savingCustomer.set(false);
        this.notify.success(`${created.fullName} added.`);
        this.attachCustomer(created);
      },
      error: err => {
        this.savingCustomer.set(false);
        this.customerError.set(userMessage(err));
      }
    });
  }

  /**
   * Put the customer on the ticket. With a sale already open that's a server call;
   * otherwise they're held for the next one.
   */
  protected attachCustomer(c: CustomerDto): void {
    this.foundCustomer.set(c);
    const o = this.order();
    if (!o) {
      this.closeCustomerPicker();
      this.notify.info(`${c.fullName} will be on the next sale.`);
      return;
    }
    this.ordersApi.setCustomer(o.id, c.id).subscribe({
      next: updated => {
        this.order.set(updated);
        this.closeCustomerPicker();
        this.notify.success(`${c.fullName} attached to ${updated.orderNumber || 'this ticket'}.`);
      },
      error: err => this.notify.error(userMessage(err))
    });
  }
  protected readonly payOpen = signal(false);
  protected readonly customerPickerOpen = signal(false);
  protected readonly skeletons = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  /** Order type in play: the open ticket's, or the one chosen for the next sale. */
  protected activeType(): number {
    const o = this.order();
    return o ? Number(o.type) : Number(this.newType);
  }

  protected pickType(t: number): void {
    if (this.order()) return;
    this.newType = t;
    if (t !== 0) this.newTableId = '';
    this.syncCatalogType();
  }

  /** Order type the tiles are currently priced for; null until the first load. */
  private catalogType: number | null = null;

  /**
   * A price rule can charge delivery differently from dine-in, so tiles priced for one
   * order type would misquote another. Reload when the type in play changes.
   */
  private syncCatalogType(): void {
    if (this.catalogType !== null && this.catalogType !== this.activeType()) this.loadCatalog();
  }

  /** Ask where a delivery order is going. Two short prompts, same as the hold note. */
  protected setDeliveryAddress(): void {
    const o = this.order();
    if (!o) return;
    const address = prompt('Delivery address:', o.delivery?.address ?? '');
    if (address === null) return;
    if (!address.trim()) { this.notify.error('A delivery needs an address.'); return; }
    const phone = prompt('Contact phone (optional):', o.delivery?.contactPhone ?? '');
    if (phone === null) return;
    this.ordersApi.setDelivery(o.id, {
      address: address.trim(),
      contactName: o.delivery?.contactName ?? o.customerName ?? null,
      contactPhone: phone.trim() || null,
      notes: o.delivery?.notes ?? null
    }).subscribe({
      next: updated => { this.order.set(updated); this.notify.success('Address saved. It is on the dispatch board.'); },
      error: err => this.notify.error(userMessage(err))
    });
  }

  /** Park anything open, then start a fresh ticket. */
  protected newSale(): void {
    if (this.order()) { this.resetOrder(); this.refreshOrderLists(); }
    this.openOrder();
  }

  protected openPay(): void {
    const o = this.order();
    if (!o) return;
    this.setPay(Math.max(0, o.balance));
    this.payOpen.set(true);
  }

  protected focusSearch(): void {
    document.querySelector<HTMLInputElement>('.search')?.focus();
  }

  /**
   * A glyph per category so the rail scans at a glance. Matched on the name because
   * categories carry no icon field — a rename just falls back to the generic mark.
   */
  protected categoryIcon(name: string): string {
    const n = (name || '').toLowerCase();
    const map: Array<[string, string]> = [
      ['burger', '🍔'], ['pizza', '🍕'], ['bbq', '🍖'], ['grill', '🍖'],
      ['chinese', '🥡'], ['rice', '🍚'], ['drink', '🥤'], ['beverage', '🥤'],
      ['juice', '🧃'], ['tea', '🍵'], ['coffee', '☕'], ['dessert', '🍰'],
      ['sweet', '🍬'], ['side', '🍟'], ['fries', '🍟'], ['deal', '🎁'],
      ['combo', '🎁'], ['bread', '🥖'], ['salad', '🥗'], ['soup', '🍲'],
      ['seafood', '🦐'], ['fish', '🐟'], ['chicken', '🍗'], ['sandwich', '🥪'],
      ['breakfast', '🍳'], ['raw', '📦'], ['material', '📦'], ['grocery', '🛒']
    ];
    for (const [key, icon] of map) if (n.includes(key)) return icon;
    return '🍽️';
  }

  /** F-keys are muscle memory at a till. Ignored while typing in a field. */
  @HostListener('window:keydown', ['$event'])
  protected onHotkey(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement)?.tagName;
    const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    switch (e.key) {
      case 'F1': e.preventDefault(); this.newSale(); break;
      case 'F3': e.preventDefault(); if (this.order()) this.parkOrder(); break;
      case 'F4': e.preventDefault(); this.openOrdersPanel(); break;
      case 'F8': e.preventDefault(); if (this.order()) this.openPay(); break;
      case 'F9': e.preventDefault(); this.focusSearch(); break;
      case 'Escape':
        if (this.payOpen()) this.payOpen.set(false);
        else if (this.ordersPanelOpen()) this.ordersPanelOpen.set(false);
        else if (this.customerPickerOpen()) this.customerPickerOpen.set(false);
        break;
      default:
        // Scanners fire keystrokes at whatever has focus; send them to the search box —
        // but never while a dialog is up, or the keypad would lose every press.
        if (!typing && !this.payOpen() && !this.ordersPanelOpen()
            && !this.customerPickerOpen() && !this.modifierPicker()
            && e.key.length === 1 && /[a-zA-Z0-9]/.test(e.key)) {
          this.focusSearch();
        }
    }
  }


  /** Cap on the discount % this cashier can apply, or null = unlimited. */
  protected readonly maxDiscountPercent = computed(() => this.auth.maxDiscountPercent());
  /** True when the user may override line prices at the POS. Tenant/Branch managers always can. */
  protected readonly canEditPrice = computed(() =>
    this.auth.canAccessAllBranches() || this.auth.hasRole('BranchManager'));

  protected Number = Number;

  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly categories = signal<CategoryDto[]>([]);
  protected readonly products = signal<ProductDto[]>([]);
  protected readonly tables = signal<TableDto[]>([]);
  protected readonly loadingProducts = signal(true);

  protected branchId = '';
  // Signals, not plain fields: `filteredProducts` is a computed(), and a computed only
  // re-runs when a SIGNAL it read changes. Reading plain properties made it evaluate once
  // and freeze — typing in the search box or picking a category filtered nothing.
  protected readonly categoryFilter = signal('');
  protected readonly search = signal('');

  protected newType: OrderType | number = OrderType.DineIn;
  protected newTableId = '';
  protected phoneLookup = '';
  protected readonly foundCustomer = signal<CustomerDto | null>(null);

  protected readonly opening = signal(false);
  protected readonly order = signal<OrderDto | null>(null);

  // ---- open / recent orders ----
  protected readonly ordersPanelOpen = signal(false);
  protected readonly ordersTab = signal<'open' | 'recent'>('open');
  protected readonly loadingOrders = signal(false);
  protected readonly openOrders = signal<OrderSummaryDto[]>([]);
  protected readonly recentOrders = signal<OrderSummaryDto[]>([]);
  /** Line currently being changed, so its stepper can't be double-clicked mid-request. */
  protected readonly busyLine = signal<string | null>(null);

  protected readonly ordersInTab = computed(() =>
    this.ordersTab() === 'open' ? this.openOrders() : this.recentOrders());

  protected itemCount(o: OrderDto): number {
    return o.lines.reduce((n, l) => n + l.quantity, 0);
  }

  /** Loads the open-ticket count in the background so the toolbar badge is right. */
  private refreshOrderLists(): void {
    if (!this.branchId) return;
    this.ordersApi.list({ branchId: this.branchId, status: OrderStatus.Open, limit: 50 })
      .subscribe({ next: list => this.openOrders.set(list), error: () => {} });
    this.ordersApi.list({ branchId: this.branchId, status: OrderStatus.Closed, limit: 25 })
      .subscribe({ next: list => this.recentOrders.set(list), error: () => {} });
  }

  protected openOrdersPanel(): void {
    this.ordersPanelOpen.set(true);
    this.loadingOrders.set(true);
    this.refreshOrderLists();
    // Both lists resolve independently; the flag just covers the first paint.
    setTimeout(() => this.loadingOrders.set(false), 350);
  }

  /** Pull a parked or closed ticket back onto the screen. */
  protected resumeOrder(row: OrderSummaryDto): void {
    // Taking a held ticket back clears the hold, so it stops showing as held on other
    // tills. Anything else (an open table, a closed sale) is only being looked at.
    const fetch = row.heldAt && row.status === OrderStatus.Open
      ? this.ordersApi.resume(row.id)
      : this.ordersApi.get(row.id);
    fetch.subscribe({
      next: o => {
        this.order.set(o);
        this.ordersPanelOpen.set(false);
        this.payAmount = 0;
        this.foundCustomer.set(null);
        this.refreshOrderLists();
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  /**
   * Leave the ticket open server-side and clear the screen for the next customer. This
   * is what the old "+ New" button did silently — now it's named, and the ticket is
   * retrievable from the Orders panel instead of being lost.
   */
  protected parkOrder(): void {
    const o = this.order();
    if (!o) return;

    // Only a ticket with something on it is worth marking as held. An empty or already
    // closed one is just cleared off the screen, as before.
    if (o.status !== OrderStatus.Open || o.lines.length === 0) {
      this.resetOrder();
      this.refreshOrderLists();
      return;
    }

    // Optional, but it's what tells three held tickets apart ten minutes later.
    const note = prompt('Hold this ticket — add a note to find it by (optional):', o.holdNote ?? '');
    if (note === null) return;   // Esc / Cancel: keep working on the ticket

    this.ordersApi.hold(o.id, note.trim() || null).subscribe({
      next: () => {
        this.resetOrder();
        this.refreshOrderLists();
        this.notify.info(`${o.orderNumber || 'Ticket'} held — reopen it from Orders (F4).`);
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  protected clearCart(): void {
    const o = this.order();
    if (!o || o.lines.length === 0) return;
    if (!confirm('Remove every item from this ticket?')) return;
    this.ordersApi.clearLines(o.id).subscribe({
      next: updated => { this.order.set(updated); this.notify.info('Cart cleared.'); this.printKitchenCancel(updated); },
      error: err => this.notify.error(userMessage(err))
    });
  }

  protected incLine(lineId: string, current: number): void {
    this.setLineQty(lineId, current + 1);
  }

  /** Stepping below 1 means the cashier wants the line gone. */
  protected decLine(lineId: string, current: number): void {
    if (current <= 1) { this.removeLine(lineId); return; }
    this.setLineQty(lineId, current - 1);
  }

  private setLineQty(lineId: string, quantity: number): void {
    const o = this.order();
    if (!o) return;
    this.busyLine.set(lineId);
    this.ordersApi.setLineQuantity(o.id, lineId, quantity).subscribe({
      next: updated => { this.order.set(updated); this.busyLine.set(null); },
      error: err => { this.busyLine.set(null); this.notify.error(userMessage(err)); }
    });
  }

  /** "3 min ago" / "2 h ago" — enough to tell a fresh ticket from a stale one. */
  protected timeAgo(iso: string): string {
    const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} h ago`;
    return `${Math.floor(hours / 24)} d ago`;
  }

  protected payMethod: PaymentMethod | number = PaymentMethod.Cash;
  protected payAmount = 0;

  // ---- touch keypad ----
  // Tills run on touchscreens, where a number input's spinners are unusable. The buffer
  // is a string so leading zeros and a half-typed decimal behave the way a keypad should.
  // Closed by default: header + totals + methods + keypad + actions together overflow a
  // ~800px-tall panel, and clipping the Complete-sale button would be worse than a tap.
  protected readonly keypadOpen = signal(false);
  protected readonly payEntry = signal('');
  protected readonly keypadKeys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', '⌫', 'C'];

  protected keyPress(k: string): void {
    if (k === 'C') { this.payEntry.set(''); this.payAmount = 0; return; }
    if (k === '⌫') {
      this.payEntry.update(v => v.slice(0, -1));
    } else if (k === '.') {
      this.payEntry.update(v => (v.includes('.') ? v : (v || '0') + '.'));
    } else {
      this.payEntry.update(v => (v === '0' ? '' : v) + k);
    }
    this.payAmount = Number(this.payEntry()) || 0;
  }

  /** Quick-cash and Exact write through the same buffer so the keypad stays in step. */
  protected setPay(value: number): void {
    const v = Math.round(value * 100) / 100;
    this.payEntry.set(v ? String(v) : '');
    this.payAmount = v;
  }

  /** SKU, or the primary barcode when the product has no SKU. */
  protected codeOf(p: ProductDto): string | null {
    if (p.sku) return p.sku;
    const list = p.barcodes ?? [];
    return (list.find(b => b.isPrimary) ?? list[0])?.code ?? null;
  }

  protected sellableCount(): number {
    return this.products().filter(p => p.isSold && p.isActive).length;
  }

  protected countInCategory(categoryId: string): number {
    return this.products().filter(p => p.isSold && p.isActive && p.categoryId === categoryId).length;
  }

  protected readonly paymentMethods = [
    { value: 0, label: 'Cash', icon: '💵' },
    { value: 1, label: 'Card', icon: '💳' },
    { value: 2, label: 'Bank', icon: '🏦' },
    { value: 3, label: 'Wallet', icon: '📱' },
  ];

  /** Predictable per-product gradient — same product always gets the same tile color. */
  protected tileGradient(productId: string): string {
    const palette = [
      'linear-gradient(135deg,#6366f1,#4f46e5)',
      'linear-gradient(135deg,#f59e0b,#d97706)',
      'linear-gradient(135deg,#10b981,#059669)',
      'linear-gradient(135deg,#ec4899,#db2777)',
      'linear-gradient(135deg,#0ea5e9,#0284c7)',
      'linear-gradient(135deg,#8b5cf6,#7c3aed)',
      'linear-gradient(135deg,#f43f5e,#e11d48)',
      'linear-gradient(135deg,#14b8a6,#0d9488)',
    ];
    let h = 0;
    for (const ch of productId) h = ((h << 5) - h + ch.charCodeAt(0)) | 0;
    return palette[Math.abs(h) % palette.length];
  }

  protected tileInitial(name: string): string {
    const trimmed = (name ?? '?').trim();
    return trimmed.length === 0 ? '?' : trimmed.charAt(0).toUpperCase();
  }

  protected roundUp2(n: number): number {
    return Math.round(n * 100) / 100;
  }

  /**
   * Smart cash-drawer shortcuts: the four "common" denominations (50, 100, 500, 1000)
   * but only those at or above the balance owed, plus a quick "+50" / "+100" rounder.
   * Returns 4 options to keep the row tidy alongside the Exact button.
   */
  protected quickCashAmounts(balance: number): Array<{ label: string; value: number }> {
    const exact = this.roundUp2(balance);
    // Pick the next-bigger common notes; never offer below balance (cashier can use Exact).
    const candidates = [100, 200, 500, 1000, 2000, 5000];
    const above = candidates.filter(c => c >= exact);
    const top4 = above.slice(0, 4);
    // If the balance is huge, fall back to a "round up to next 100" suggestion.
    if (top4.length < 4) {
      const roundUp = Math.ceil(exact / 100) * 100;
      if (roundUp > exact && !top4.includes(roundUp)) top4.push(roundUp);
    }
    return top4.slice(0, 4).map(v => ({ label: v.toString(), value: v }));
  }

  protected readonly modifierPicker = signal<{
    product: ProductDto;
    groups: ModifierGroupDto[];
    selected: Set<string>;
  } | null>(null);

  protected readonly filteredProducts = computed(() => {
    // Only sellable things belong on a till — raw ingredients are purchased, not sold.
    let list = this.products().filter(p => p.isActive && p.isSold);
    const cat = this.categoryFilter();
    if (cat) list = list.filter(p => p.categoryId === cat);

    const q = this.search().trim().toLowerCase();
    if (q) {
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) ||
        (p.sku?.toLowerCase().includes(q) ?? false) ||
        (p.barcode?.toLowerCase().includes(q) ?? false) ||
        (p.barcodes ?? []).some(b => b.code.toLowerCase().includes(q)));
    }
    return list;
  });

  protected readonly branchTables = computed(() =>
    this.tables().filter(t => t.branchId === this.branchId && t.isActive));

  constructor() {
    this.local.prime();
    // Back online: prices and open tickets may have moved while this till was cut off.
    let wasOnline = this.connectivity.online();
    effect(() => {
      const online = this.connectivity.online();
      if (online && !wasOnline) untracked(() => { this.local.prime(); this.loadCatalog(); this.refreshOrderLists(); });
      wasOnline = online;
    });

    // Resuming a ticket of another order type must re-price the tiles too.
    effect(() => { this.order(); untracked(() => this.syncCatalogType()); });

    // A till shows the time; refresh it rather than freezing at first paint.
    setInterval(() => this.now.set(new Date()), 30_000);

    // A shop has no dine-in, so the till must not open pre-set to an order type its
    // staff can't even see.
    this.vertical.ensureLoaded().subscribe(() => {
      if (!this.vertical.can('dineIn') && Number(this.newType) === OrderType.DineIn) {
        this.newType = OrderType.Takeaway;
      }
    });

    this.branchesApi.list().subscribe(all => {
      // A user assigned to specific branches must not be able to ring a sale against
      // another outlet — that would take the stock off the wrong branch. Admins and
      // managers with unrestricted access still see everything.
      const assigned = this.auth.branchIds();
      const list = this.auth.canAccessAllBranches() || assigned.length === 0
        ? all
        : all.filter(b => assigned.includes(b.id));

      this.branches.set(list);
      if (list.length === 0) {
        this.notify.error('No branch is assigned to you — ask an admin to grant one.');
        return;
      }

      // Honour the location chosen in the top bar. Defaulting to the first branch in
      // the list meant a cashier standing in one outlet could be ringing sales — and
      // deducting stock — against another one entirely.
      const active = this.location.currentId();
      const match = active && list.some(b => b.id === active) ? active : list[0].id;
      this.branchId = match;
      this.onBranchChange();
      this.openLinkedOrder(list);

      if (active && active !== match) {
        this.notify.info('Your saved location isn\'t available here — using ' +
          (list.find(b => b.id === match)?.name ?? 'the first branch') + '.');
      }
    });

    // The service is loaded by the admin shell, but the till runs outside it.
    this.location.load().subscribe({ error: () => {} });
  }

  /**
   * Arriving with ?order=… puts that ticket on the till — how a converted quotation
   * lands here ready to be paid. The till follows the ticket to its own branch, since a
   * ticket is only ever worked on at the outlet it was opened against.
   */
  private openLinkedOrder(branches: BranchDto[]): void {
    const id = this.route.snapshot.queryParamMap.get('order');
    if (!id) return;
    this.ordersApi.get(id).subscribe({
      next: o => {
        if (o.branchId !== this.branchId) {
          if (!branches.some(b => b.id === o.branchId)) {
            this.notify.error(`${o.orderNumber || 'That ticket'} belongs to a branch you can't work at.`);
            return;
          }
          this.branchId = o.branchId;
          this.onBranchChange();
        }
        this.order.set(o);
        this.setPay(Math.max(0, o.balance));
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  /**
   * Catalogue for the selected branch. Reloaded on every branch change: price rules are
   * branch-scoped, so the same product can ring up at a different price per outlet, and
   * a stale tile would quote the wrong one.
   */
  private warmedBranch = '';

  /**
   * Prices can differ by order type, and each type is its own request. Fetch the other
   * two once while connected so switching to Delivery still works when cut off.
   */
  private warmOtherOrderTypes(loaded: OrderType): void {
    if (!this.connectivity.online() || this.warmedBranch === this.branchId) return;
    this.warmedBranch = this.branchId;
    for (const t of [OrderType.DineIn, OrderType.Takeaway, OrderType.Delivery]) {
      if (t !== loaded) this.productsApi.list({ branchId: this.branchId || undefined, orderType: t }).subscribe({ error: () => {} });
    }
  }

  private loadCatalog(): void {
    this.loadingProducts.set(true);
    this.categoriesApi.list().subscribe({
      next: list => this.categories.set(list),
      error: err => this.notify.error(userMessage(err))
    });
    const type = this.activeType();
    this.catalogType = type;
    this.productsApi.list({ branchId: this.branchId || undefined, orderType: type }).subscribe({
      next: list => {
        this.products.set(list);
        this.loadingProducts.set(false);
        // What is on the tiles is what an offline sale will be priced from.
        this.local.setCatalog(list);
        this.warmOtherOrderTypes(type);
      },
      error: err => {
        this.loadingProducts.set(false);
        // Cut off, and this order type's prices were never loaded on this device: keep
        // the tiles that are here. The sale is sent with the price actually charged.
        if (isUnreachable(err) && this.products().length > 0) {
          this.notify.info('Offline — showing the last prices this till loaded.');
          return;
        }
        this.products.set([]);
        // Silence here made an unreachable API look like an empty shop.
        this.notify.error(userMessage(err));
      }
    });
  }

  onBranchChange(): void {
    // A ticket belongs to the branch it was opened against; carrying it across would
    // take the stock off the wrong outlet. Park it and start clean.
    const open = this.order();
    if (open) {
      this.resetOrder();
      this.notify.info(`${open.orderNumber || 'Ticket'} parked — it belongs to the branch you just left.`);
    }

    // Tables are restaurant-only server-side; a retail till has no floor to load.
    if (this.vertical.can('tables')) {
      this.tablesApi.list({ branchId: this.branchId }).subscribe(list => this.tables.set(list));
    }
    // Prices are per branch, so the catalogue is refetched for the new one.
    this.loadCatalog();
    // Keep the rest of the app on the same outlet, and remember it across refreshes.
    this.location.select(this.branchId);
    // Parked tickets belong to a branch, so the badge follows the selected one.
    this.refreshOrderLists();
    // So does who can be put down as serving.
    this.ordersApi.serviceStaff(this.branchId).subscribe({
      next: list => this.staff.set(list),
      error: () => this.staff.set([])
    });
  }

  lookupCustomer(): void {
    const phone = this.phoneLookup.trim();
    if (!phone) return;
    this.lookingUp.set(true);
    this.notFound.set(null);
    this.customersApi.getByPhone(phone).subscribe({
      next: c => {
        this.lookingUp.set(false);
        this.foundCustomer.set(c);
      },
      error: () => {
        // Not a failure — a new customer is the normal case at a till. Offer to add them.
        this.lookingUp.set(false);
        this.foundCustomer.set(null);
        this.notFound.set(phone);
      }
    });
  }

  openOrder(then?: () => void, shareTable = false): void {
    if (!this.branchId || this.opening()) return;
    this.opening.set(true);
    this.ordersApi.open({
      branchId: this.branchId,
      tableId: Number(this.newType) === 0 && this.newTableId ? this.newTableId : null,
      customerId: this.foundCustomer()?.id ?? null,
      type: Number(this.newType) as OrderType,
      notes: null,
      shareTable
    }).subscribe({
      next: o => {
        this.order.set(o);
        this.opening.set(false);
        this.setPay(Math.max(0, o.balance));
        this.refreshOrderLists();
        then?.();
      },
      error: err => {
        this.opening.set(false);
        // The table has a ticket already. Nearly always the cashier meant that one.
        if (err?.status === 409 && !shareTable) {
          if (confirm(`${userMessage(err)}\n\nStart a second, separate bill on this table?\nCancel to go back and open the existing one.`)) {
            this.openOrder(then, true);
          } else {
            this.queuedProducts.length = 0;
          }
          return;
        }
        this.notify.error(userMessage(err));
      }
    });
  }

  resetOrder(): void {
    this.order.set(null);
    this.foundCustomer.set(null);
    this.phoneLookup = '';
    this.newTableId = '';
    this.payAmount = 0;
  }

  // When the search box gets an Enter (USB barcode scanners send CR by default),
  // try a server-side lookup against ProductBarcodes + Sku. On a hit, ring it up;
  // on a miss, leave the typed text in place so the substring filter still works.
  onScanEnter(): void {
    const code = this.search().trim();
    if (!code || !this.order()) return;
    this.productsApi.getByBarcode(code).subscribe({
      next: p => {
        if (p) {
          this.search.set('');
          this.onProductClick(p);
        } else {
          this.notify.info(`No product found for "${code}".`);
        }
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  /** Items tapped while the ticket was still being opened, replayed once it exists. */
  private readonly queuedProducts: ProductDto[] = [];

  onProductClick(product: ProductDto): void {
    // Ringing an item is how a sale starts at a till; nobody should have to open a
    // ticket first. If none is open, open one with the selected type and carry on.
    if (!this.order()) {
      // A second tap while the first is still in flight must not be lost — a cashier
      // rings items faster than a round trip.
      if (this.opening()) { this.queuedProducts.push(product); return; }
      this.openOrder(() => {
        this.pickProduct(product);
        const queued = this.queuedProducts.splice(0);
        for (const q of queued) this.pickProduct(q);
      });
      return;
    }
    this.pickProduct(product);
  }

  /** Add the item, stopping for modifiers when the product has any. */
  private pickProduct(product: ProductDto): void {
    // A ticket rung up offline, or a server that just dropped: use the options this
    // till already has rather than leave the tap doing nothing.
    const offerLocal = () => {
      const groups = this.local.modifierGroupsFor(product.id);
      if (groups.length === 0) { this.addLine(product, []); return; }
      const selected = new Set<string>();
      for (const g of groups) for (const m of g.modifiers) if (m.isDefault) selected.add(m.id);
      this.modifierPicker.set({ product, groups, selected });
    };
    const o = this.order();
    if (!this.connectivity.online() || (o && this.local.owns(o.id))) { offerLocal(); return; }

    this.modGroupsApi.getForProduct(product.id).subscribe({ error: err => {
      if (isUnreachable(err)) offerLocal(); else this.notify.error(userMessage(err));
    }, next: groups => {
      if (groups.length === 0) {
        this.addLine(product, []);
        return;
      }
      // Load full group details (with modifiers) for the picker
      Promise.all(groups.map(g => this.modGroupsApi.get(g.id).toPromise())).then(full => {
        const groupsWithMods = full.filter((g): g is ModifierGroupDto => !!g);
        // Pre-select isDefault modifiers
        const selected = new Set<string>();
        for (const g of groupsWithMods) {
          for (const m of g.modifiers) if (m.isDefault) selected.add(m.id);
        }
        this.modifierPicker.set({ product, groups: groupsWithMods, selected });
      }).catch(() => offerLocal());
    }});
  }

  toggleModifier(modifierId: string, checked: boolean, maxSelectInGroup: number, box?: HTMLInputElement): void {
    const picker = this.modifierPicker();
    if (!picker) return;
    const next = new Set(picker.selected);
    if (checked && maxSelectInGroup > 0) {
      const siblings = picker.groups.find(g => g.modifiers.some(m => m.id === modifierId))
        ?.modifiers.map(m => m.id).filter(id => id !== modifierId) ?? [];
      const chosen = siblings.filter(id => next.has(id));
      if (maxSelectInGroup === 1) {
        // "Pick one": choosing another swaps it, the way a cashier expects.
        chosen.forEach(id => next.delete(id));
      } else if (chosen.length >= maxSelectInGroup) {
        if (box) box.checked = false;
        this.notify.info(`Only ${maxSelectInGroup} can be chosen here.`);
        return;
      }
    }
    if (checked) next.add(modifierId); else next.delete(modifierId);
    this.modifierPicker.set({ ...picker, selected: next });
  }

  cancelModifierPick(): void { this.modifierPicker.set(null); }

  confirmModifierPick(): void {
    const picker = this.modifierPicker();
    if (!picker) return;
    for (const g of picker.groups) {
      const need = Math.max(g.minSelect, g.isRequired ? 1 : 0);
      if (g.modifiers.filter(m => picker.selected.has(m.id)).length < need) {
        this.notify.error(`Choose ${need === 1 ? 'an option' : `at least ${need}`} for "${g.name}".`);
        return;
      }
    }
    this.addLine(picker.product, [...picker.selected]);
    this.modifierPicker.set(null);
  }

  private addLine(product: ProductDto, modifierIds: string[]): void {
    const o = this.order();
    if (!o) return;
    this.ordersApi.addLine(o.id, {
      productId: product.id,
      quantity: 1,
      notes: null,
      modifierIds
    }).subscribe({
      next: updated => { this.order.set(updated); this.payAmount = updated.balance; },
      error: err => {
        // The connection dropped with an empty ticket on screen. Nothing is on it yet,
        // so ring this item up as an offline sale instead of stopping the cashier.
        if (isUnreachable(err) && o.lines.length === 0 && !this.local.owns(o.id) && this.order()?.id === o.id) {
          this.order.set(null);
          this.openOrder(() => this.addLine(product, modifierIds));
          return;
        }
        this.notify.error(userMessage(err));
      }
    });
  }

  removeLine(lineId: string): void {
    const o = this.order();
    if (!o) return;
    this.ordersApi.removeLine(o.id, lineId).subscribe({
      next: updated => { this.order.set(updated); this.payAmount = updated.balance; this.printKitchenCancel(updated); },
      error: err => this.notify.error(userMessage(err))
    });
  }

  recordPayment(): void {
    const o = this.order();
    if (!o || !this.payAmount) return;
    this.ordersApi.addPayment(o.id, {
      method: Number(this.payMethod) as PaymentMethod,
      amount: Number(this.payAmount),
      reference: null
    }).subscribe({
      next: updated => {
        this.order.set(updated);
        this.setPay(Math.max(0, updated.balance));
        if (updated.balance < 0.001) this.notify.success('Order is fully paid. Tap Close to finalize.');
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  /** Guards the one-tap buttons against a double press mid-round-trip. */
  protected readonly finalising = signal(false);

  // ---- Kitchen order ticket ------------------------------------------------

  /** Lines the kitchen hasn't been told about (new, or changed since the last slip). */
  protected kotPending(o: OrderDto): number {
    // Plus one for a slip the kitchen is still owed: an item taken off after it was sent.
    return o.lines.filter(l => l.quantity !== (l.kitchenSentQuantity ?? 0)).length + (o.kitchenSlipPending ? 1 : 0);
  }

  /**
   * Something the kitchen was already making has just come off the order: get the
   * "stop" slip to it now rather than waiting for someone to press Kitchen. Only with
   * the print agent — a print window opened without a click would be blocked, so
   * without it the Kitchen button shows the slip as waiting instead.
   */
  private printKitchenCancel(o: OrderDto): void {
    if (o.kitchenSlipPending && this.vertical.can('kitchen') && this.printAgent.available()) this.sendToKitchen(o, null);
  }

  /**
   * The print window has to be opened in the same breath as the click, or the browser
   * blocks it as a pop-up; the slip's contents follow once the server has answered.
   */
  private openKotWindow(): { key: string; win: Window } | null {
    const key = uuid();
    const win = window.open(`/kot/${key}`, '_blank', 'width=420,height=720');
    if (!win) {
      this.notify.error('The kitchen slip was blocked. Allow pop-ups for this site, then press Kitchen again.');
      return null;
    }
    return { key, win };
  }

  /**
   * Print what the kitchen is missing; when it is missing nothing, print the lot again.
   * With the print agent running on this PC each slip goes straight to its station's
   * printer. Without it — or for a station with no printer set — the slip opens in a
   * browser print window instead.
   */
  protected sendToKitchen(o: OrderDto, slot?: { key: string; win: Window } | null): void {
    const viaAgent = this.printAgent.available();
    if (slot === undefined) slot = viaAgent ? null : this.openKotWindow();
    if (!slot && !viaAgent) return;
    const reprint = this.kotPending(o) === 0;
    this.ordersApi.kot(o.id, reprint).subscribe({
      next: kot => {
        if (kot.slips.length === 0) {
          slot?.win.close();
          this.notify.info('Nothing new to send to the kitchen.');
          return;
        }
        if (slot) {
          localStorage.setItem(KOT_STORAGE_PREFIX + slot.key, JSON.stringify(kot));
        } else {
          void this.printKotViaAgent(kot);
        }
        if (reprint) return;
        // Mirror what the server just recorded, without a second round trip.
        const current = this.order();
        if (current?.id === o.id) {
          this.order.set({ ...current, kitchenSlipPending: false, lines: current.lines.map(l => ({ ...l, kitchenSentQuantity: l.quantity })) });
        }
      },
      error: err => { slot?.win.close(); this.notify.error(userMessage(err)); }
    });
  }

  private async printKotViaAgent(kot: KotDto): Promise<void> {
    const unrouted = kot.slips.filter(s => !s.printerName);
    let printed = 0;
    for (const slip of kot.slips.filter(s => !!s.printerName)) {
      try {
        await this.printAgent.print(slip.printerName!, this.printAgent.kotLines(kot, slip));
        printed++;
      } catch (e) {
        // The items are already marked as sent, so say exactly how to get the paper out.
        this.notify.error(`${slip.name} slip did not print: ${(e as Error).message} Fix the printer, then press Kitchen to print it again.`);
      }
    }
    if (printed > 0) this.notify.success(printed === 1 ? 'Sent to the kitchen printer.' : `Sent to ${printed} kitchen printers.`);
    if (unrouted.length > 0) {
      // No printer chosen for this station: fall back to the browser's print window.
      const key = uuid();
      localStorage.setItem(KOT_STORAGE_PREFIX + key, JSON.stringify({ ...kot, slips: unrouted }));
      if (!window.open(`/kot/${key}`, '_blank', 'width=420,height=720')) {
        localStorage.removeItem(KOT_STORAGE_PREFIX + key);
        this.notify.error(`${unrouted.map(s => s.name).join(' and ')} has no printer set (Restaurant → Kitchen Stations), and the print window was blocked.`);
      }
    }
  }

  /**
   * Take the exact balance by one method and close the ticket in a single action —
   * the overwhelmingly common sale. Anything unusual (split, part payment, change from
   * a big note) still goes through the payment sheet.
   */
  protected quickFinalise(o: OrderDto, method: PaymentMethod | number): void {
    if (this.finalising() || o.balance <= 0.001) return;
    this.finalising.set(true);
    // A counter sale is paid and gone in one tap, so that tap is also the kitchen's cue.
    const wantsKot = this.vertical.can('kitchen') && this.kotPending(o) > 0;
    const kotSlot = wantsKot && !this.printAgent.available() ? this.openKotWindow() : null;

    const amount = Math.round(o.balance * 100) / 100;
    this.ordersApi.addPayment(o.id, {
      method: Number(method) as PaymentMethod,
      amount,
      reference: null
    }).subscribe({
      next: paid => {
        this.order.set(paid);
        // Only close once the money is actually recorded; if the close fails the payment
        // still stands and the ticket can be completed from the sheet.
        this.ordersApi.close(paid.id).subscribe({
          next: closed => {
            this.finalising.set(false);
            this.order.set(closed);
            this.notify.success(`${closed.orderNumber} paid ${amount.toFixed(2)} — done.`);
            this.refreshOrderLists();
            if (wantsKot && (kotSlot || this.printAgent.available())) this.sendToKitchen(closed, kotSlot);
          },
          error: err => {
            this.finalising.set(false);
            kotSlot?.win.close();
            this.notify.error(userMessage(err));
          }
        });
      },
      error: err => {
        this.finalising.set(false);
        kotSlot?.win.close();
        this.notify.error(userMessage(err));
      }
    });
  }

  /**
   * Close with a balance still owing and put it on the customer's account. The server
   * refuses it if they'd go past their credit limit.
   */
  protected closeOnCredit(o: OrderDto): void {
    const owed = o.balance;
    if (!confirm(`Charge ${owed.toFixed(2)} to ${o.customerName}'s account?`)) return;
    this.ordersApi.close(o.id, true).subscribe({
      next: closed => {
        this.order.set(closed);
        this.payOpen.set(false);
        this.notify.success(
          `${closed.orderNumber} closed — ${owed.toFixed(2)} on ${closed.customerName}'s account.`);
        this.refreshOrderLists();
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  closeOrder(): void {
    const o = this.order();
    if (!o) return;
    this.ordersApi.close(o.id).subscribe({
      next: closed => {
        this.order.set(closed);
        this.notify.success('Order closed. Stock deducted, table freed.');
        // It leaves the open list and joins the recent one.
        this.refreshOrderLists();
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  voidOrder(): void {
    const o = this.order();
    if (!o) return;
    if (!confirm('Void this order? Cannot be undone.')) return;
    this.ordersApi.voidOrder(o.id).subscribe({
      next: voided => { this.order.set(voided); this.notify.info('Order voided.'); this.printKitchenCancel(voided); },
      error: err => this.notify.error(userMessage(err))
    });
  }

  printReceipt(orderId: string): void {
    // Printing the bill is also the moment the kitchen should hear about anything it
    // hasn't. Only with the agent: a second browser window from one click gets blocked.
    const current = this.order();
    if (current?.id === orderId && current.status !== OrderStatus.Voided && this.printAgent.available()
        && this.vertical.can('kitchen') && this.kotPending(current) > 0) {
      this.sendToKitchen(current, null);
    }
    // Open in a new window — receipt component auto-fires window.print() once it loads.
    // Fallback to same-tab navigation if popups are blocked.
    const w = window.open(`/receipt/${orderId}`, '_blank', 'width=420,height=720');
    if (!w) window.location.href = `/receipt/${orderId}`;
  }

  applyDiscount(): void {
    const o = this.order();
    if (!o) return;
    const current = o.discountAmount;
    const preDiscount = o.subtotalAmount + o.taxAmount;
    const cap = this.maxDiscountPercent();
    const capLabel = cap !== null ? ` — your max is ${cap}%` : '';
    const max = preDiscount.toFixed(2);
    const input = prompt(`Discount amount (max ${max} ${o.currency}${capLabel}):`,
      current > 0 ? String(current) : '0');
    if (input === null) return;
    const amount = Number(input);
    if (isNaN(amount) || amount < 0) { this.notify.error('Invalid amount.'); return; }

    // Client-side guard — server enforces it too, but a friendly check avoids the round-trip.
    if (cap !== null && preDiscount > 0) {
      const pct = (amount / preDiscount) * 100;
      if (pct > cap) {
        this.notify.error(
          `Discount ${pct.toFixed(2)}% exceeds your max ${cap}%. Ask a manager to apply this discount.`);
        return;
      }
    }

    this.ordersApi.setDiscount(o.id, amount).subscribe({
      next: updated => {
        this.order.set(updated);
        this.payAmount = updated.balance;
        this.notify.success(amount > 0 ? `Discount applied: ${amount.toFixed(2)} ${updated.currency}` : 'Discount cleared.');
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  overrideLinePrice(lineId: string, currentPrice: number): void {
    const o = this.order();
    if (!o || !this.canEditPrice()) {
      this.notify.error('You do not have permission to override prices.');
      return;
    }
    const input = prompt('New unit price:', String(currentPrice));
    if (input === null) return;
    const price = Number(input);
    if (isNaN(price) || price < 0) { this.notify.error('Invalid price.'); return; }
    this.ordersApi.overrideLinePrice(o.id, lineId, price).subscribe({
      next: updated => {
        this.order.set(updated);
        this.payAmount = updated.balance;
        this.notify.success('Price overridden.');
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  clearDiscount(): void {
    const o = this.order();
    if (!o) return;
    this.ordersApi.setDiscount(o.id, 0).subscribe({
      next: updated => { this.order.set(updated); this.payAmount = updated.balance; },
      error: err => this.notify.error(userMessage(err))
    });
  }

  redeemPoints(): void {
    const o = this.order();
    if (!o) return;
    if (!o.customerId) {
      this.notify.error('Attach a customer first to redeem points.');
      return;
    }
    // Ask the server what's redeemable so the prompt can show the right max.
    this.ordersApi.redeemPreview(o.id).subscribe({
      next: pv => {
        if (!pv.enabled) { this.notify.error('Reward points are not enabled.'); return; }
        if (!pv.orderEligible) { this.notify.error(pv.ineligibleReason ?? 'Order not eligible.'); return; }

        const promptMsg =
          `${pv.name} balance: ${pv.customerBalance}\n` +
          `Max redeemable: ${pv.maxRedeemable} (worth ${pv.maxRedemptionAmount.toFixed(2)} ${o.currency})\n` +
          (pv.minRedeemPoints ? `Minimum to redeem: ${pv.minRedeemPoints}\n` : '') +
          `\nHow many points to redeem?`;
        const input = prompt(promptMsg, o.rewardPointsRedeemed > 0 ? String(o.rewardPointsRedeemed) : String(pv.maxRedeemable));
        if (input === null) return;
        const points = Number(input);
        if (isNaN(points) || points < 0) { this.notify.error('Invalid amount.'); return; }

        this.ordersApi.redeemPoints(o.id, points).subscribe({
          next: updated => {
            this.order.set(updated);
            this.payAmount = updated.balance;
            this.notify.success(points === 0
              ? 'Points redemption cleared.'
              : `${points} ${pv.name} redeemed (${updated.rewardPointsRedeemedAmount.toFixed(2)} ${updated.currency}).`);
          },
          error: err => this.notify.error(userMessage(err))
        });
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  clearRedemption(): void {
    const o = this.order();
    if (!o) return;
    this.ordersApi.redeemPoints(o.id, 0).subscribe({
      next: updated => { this.order.set(updated); this.payAmount = updated.balance; },
      error: err => this.notify.error(userMessage(err))
    });
  }

  /// Pre-fill the payment input with grandTotal/N for split-equally; cashier still
  /// hits "+ Pay" once per guest, picking each method individually.
  splitEqually(n: number): void {
    const o = this.order();
    if (!o || n <= 0) return;
    const remaining = o.balance;
    if (remaining <= 0.001) return;
    this.payAmount = Math.round((remaining / n) * 100) / 100;
    this.notify.info(`Split ${n} ways — pay ${this.payAmount} ${o.currency} per guest.`);
  }
}
