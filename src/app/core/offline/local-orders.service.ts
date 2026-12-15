import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import {
  AddOrderLineRequest, AddPaymentRequest, CategoryDto, KitchenStationDto, KotDto, KotLineDto, KotSlipDto, ModifierGroupDto, ModifierGroupSummaryDto, OpenOrderRequest,
  OrderDto, OrderLineDto, OrderStatus, ProductDto, TaxRateDto
} from '../models';
import { uuid } from '../uuid';
import { offlineDb } from './offline-db';

/**
 * open      still being rung up on this till
 * closed    paid and finished here, waiting to be sent
 * synced    the server has it
 * review    the server has it, but it needs a person to look (totals differed)
 * rejected  the server refused it; kept here so the sale is never lost
 */
export type LocalSaleState = 'open' | 'closed' | 'synced' | 'review' | 'rejected';

export interface LocalSale {
  id: string;
  userId: string;
  userEmail: string;
  state: LocalSaleState;
  order: OrderDto;
  /** Why it needs attention, in the server's words. */
  message: string | null;
  serverOrderNumber: string | null;
  syncedAt: string | null;
}

const TYPE_NAMES = ['DineIn', 'Takeaway', 'Delivery'];
const METHOD_NAMES = ['Cash', 'Card', 'BankTransfer', 'Wallet'];
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

function refuse(detail: string): Observable<never> {
  return throwError(() => new HttpErrorResponse({ status: 422, error: { detail } }));
}

/**
 * Rings up sales on the device when the server can't be reached. It speaks the same
 * OrderDto the server does, so the till screen doesn't know the difference, and it does
 * the same arithmetic the server does (line = (price + modifiers) × qty, tax on top).
 * What it cannot know offline — promotions, loyalty, stock — is left for the server to
 * settle when the sale is sent.
 */
@Injectable({ providedIn: 'root' })
export class LocalOrdersService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  private readonly _sales = signal<LocalSale[]>([]);
  readonly sales = this._sales.asReadonly();
  /** Finished here but not yet on the server — the number a cashier should worry about. */
  readonly waiting = computed(() => this._sales().filter(s => s.state === 'closed').length);
  readonly needAttention = computed(() => this._sales().filter(s => s.state === 'rejected' || s.state === 'review').length);

  private products = new Map<string, ProductDto>();
  private taxRates: TaxRateDto[] = [];
  private modifiers = new Map<string, { name: string; price: number }>();
  private groups = new Map<string, ModifierGroupDto>();
  private productGroups = new Map<string, string[]>();
  private stations: KitchenStationDto[] = [];
  private categories = new Map<string, CategoryDto>();

  /** Resolves once the sales saved on this device have been read back. */
  readonly ready: Promise<void> = this.load();

  private async load(): Promise<void> {
    try {
      const all = await offlineDb.all<LocalSale>('sales');
      const dayAgo = Date.now() - 24 * 3600_000;
      const keep: LocalSale[] = [];
      for (const s of all) {
        // A confirmed sale lives on the server now; a day is long enough to show it here.
        if (s.state === 'synced' && s.syncedAt && Date.parse(s.syncedAt) < dayAgo) {
          void offlineDb.delete('sales', s.id).catch(() => {});
        } else keep.push(s);
      }
      this._sales.set(keep.sort((a, b) => a.order.openedAt.localeCompare(b.order.openedAt)));
    } catch {
      // No IndexedDB (private window, blocked storage): offline sales simply aren't offered.
    }
  }

  owns(orderId: string): boolean { return this._sales().some(s => s.id === orderId); }
  find(orderId: string): LocalSale | undefined { return this._sales().find(s => s.id === orderId); }

  // ---- What the till knows, refreshed whenever it is online ----

  /** The tiles on screen, already priced for the branch and order type in play. */
  setCatalog(products: ProductDto[]): void {
    this.products = new Map(products.map(p => [p.id, p]));
  }

  /**
   * Fetch what pricing a line needs besides the product: tax rates and modifier prices.
   * Online this warms the on-device copies; offline it reads them back.
   */
  prime(): void {
    const api = environment.apiBaseUrl;
    this.http.get<TaxRateDto[]>(`${api}/tax-rates`, { params: { includeInactive: false } }).subscribe({
      next: r => this.taxRates = r, error: () => {}
    });
    // Kitchen routing, so a slip printed offline lands at the same station as online.
    this.http.get<KitchenStationDto[]>(`${api}/kitchen-stations`).subscribe({
      next: s => this.stations = s.filter(x => x.isActive), error: () => {}
    });
    this.http.get<CategoryDto[]>(`${api}/categories`).subscribe({
      next: c => this.categories = new Map(c.map(x => [x.id, x])), error: () => {}
    });
    this.http.get<{ productId: string; modifierGroupId: string }[]>(`${api}/products/modifier-group-map`).subscribe({
      next: links => {
        const map = new Map<string, string[]>();
        for (const l of links) map.set(l.productId, [...(map.get(l.productId) ?? []), l.modifierGroupId]);
        this.productGroups = map;
      },
      error: () => {}
    });
    this.http.get<ModifierGroupSummaryDto[]>(`${api}/modifier-groups`, { params: { includeInactive: false } }).subscribe({
      next: groups => groups.forEach(g =>
        this.http.get<ModifierGroupDto>(`${api}/modifier-groups/${g.id}`).subscribe({
          next: full => {
            this.groups.set(full.id, full);
            full.modifiers.forEach(m => this.modifiers.set(m.id, { name: m.name, price: m.priceAdjustmentAmount }));
          },
          error: () => {}
        })),
      error: () => {}
    });
  }

  /** The option groups to offer for a product, from what was last loaded. */
  modifierGroupsFor(productId: string): ModifierGroupDto[] {
    return (this.productGroups.get(productId) ?? [])
      .map(id => this.groups.get(id))
      .filter((g): g is ModifierGroupDto => !!g && g.isActive);
  }

  // ---- The same operations the server offers, on a local ticket ----

  open(body: OpenOrderRequest): Observable<OrderDto> {
    const user = this.auth.user();
    if (!user) return refuse('Sign in to ring up a sale.');
    const id = uuid();
    const currency = [...this.products.values()][0]?.basePriceCurrency ?? 'PKR';
    const order: OrderDto = {
      id, orderNumber: `OFF-${id.slice(-6).toUpperCase()}`,
      branchId: body.branchId, branchName: '',
      tableId: body.tableId, tableCode: null,
      customerId: body.customerId, customerName: null,
      type: body.type, typeName: TYPE_NAMES[body.type] ?? String(body.type),
      status: OrderStatus.Open, statusName: 'Open',
      currency, notes: body.notes,
      openedAt: new Date().toISOString(), closedAt: null,
      subtotalAmount: 0, taxAmount: 0, discountAmount: 0, promotionDiscountAmount: 0,
      grandTotalAmount: 0, paidTotal: 0, balance: 0, isCreditSale: false,
      rewardPointsEarned: 0, rewardPointsRedeemed: 0, rewardPointsRedeemedAmount: 0,
      lines: [], payments: [], promotions: [],
      heldAt: null, holdNote: null, serviceStaffId: null, serviceStaffName: null, delivery: null
    };
    return this.save({
      id, userId: user.userId, userEmail: user.email, state: 'open', order,
      message: null, serverOrderNumber: null, syncedAt: null
    });
  }

  get(orderId: string): Observable<OrderDto> {
    const s = this.find(orderId);
    return s ? of(s.order) : refuse('That sale is not on this device.');
  }

  addLine(orderId: string, body: AddOrderLineRequest): Observable<OrderDto> {
    return this.edit(orderId, o => {
      const p = this.products.get(body.productId);
      if (!p) return 'That item is not available offline. Reload the menu when the connection is back.';
      const mods = body.modifierIds.map(id => ({ id, m: this.modifiers.get(id) }));
      if (mods.some(x => !x.m)) return 'That option is not available offline.';
      const rate = this.taxRateFor(p);
      const lineId = uuid();
      o.lines.push(this.priced({
        id: lineId, productId: p.id, productSku: p.sku ?? '', productName: p.name,
        quantity: body.quantity, unitPriceAmount: p.effectivePriceAmount ?? p.basePriceAmount,
        currency: o.currency, notes: body.notes,
        subtotal: 0, taxRateId: rate?.id ?? null, taxRatePercentage: rate?.percentage ?? 0,
        taxAmount: 0, lineGrandTotal: 0,
        modifiers: mods.map(x => ({
          id: uuid(), modifierId: x.id, name: x.m!.name, priceAdjustmentAmount: x.m!.price
        }))
      }));
      return null;
    });
  }

  removeLine(orderId: string, lineId: string): Observable<OrderDto> {
    return this.edit(orderId, o => { o.lines = o.lines.filter(l => l.id !== lineId); return null; });
  }

  clearLines(orderId: string): Observable<OrderDto> {
    return this.edit(orderId, o => { o.lines = []; return null; });
  }

  setLineQuantity(orderId: string, lineId: string, quantity: number): Observable<OrderDto> {
    return this.edit(orderId, o => {
      if (!(quantity > 0)) return 'Quantity must be more than zero.';
      o.lines = o.lines.map(l => l.id === lineId ? this.priced({ ...l, quantity }) : l);
      return null;
    });
  }

  overrideLinePrice(orderId: string, lineId: string, unitPrice: number): Observable<OrderDto> {
    return this.edit(orderId, o => {
      if (!(unitPrice >= 0)) return 'Price cannot be negative.';
      o.lines = o.lines.map(l => l.id === lineId ? this.priced({ ...l, unitPriceAmount: unitPrice }) : l);
      return null;
    });
  }

  addPayment(orderId: string, body: AddPaymentRequest): Observable<OrderDto> {
    return this.edit(orderId, o => {
      if (!(body.amount > 0)) return 'Payment must be more than zero.';
      o.payments.push({
        id: uuid(), method: body.method,
        methodName: METHOD_NAMES[body.method] ?? String(body.method),
        amount: body.amount, currency: o.currency, reference: body.reference,
        paidAt: new Date().toISOString()
      });
      return null;
    });
  }

  close(orderId: string): Observable<OrderDto> {
    return this.edit(orderId, o => {
      if (o.lines.length === 0) return 'Cannot close an order with no lines.';
      if (o.paidTotal + 0.0001 < o.grandTotalAmount)
        return `Order is not fully paid. Total ${o.grandTotalAmount.toFixed(2)}, paid ${o.paidTotal.toFixed(2)}.`;
      o.status = OrderStatus.Closed;
      o.statusName = 'Closed';
      o.closedAt = new Date().toISOString();
      return null;
    }, 'closed');
  }


  /**
   * The kitchen slip for a ticket rung up offline — worked out here, since the server
   * that normally does it is the thing that's missing. Same rules: only what the kitchen
   * hasn't seen, unrouted items on the first slip.
   */
  kot(orderId: string, reprint: boolean): Observable<KotDto> {
    const s = this.find(orderId);
    if (!s) return refuse('That sale is not on this device.');
    const stations = this.stations.filter(x => x.branchId === s.order.branchId)
      .sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
    const byStation = new Map<string, KotLineDto[]>();
    const lines = s.order.lines.map(l => {
      const qty = reprint ? l.quantity : l.quantity - (l.kitchenSentQuantity ?? 0);
      if (qty === 0) return l;
      const dto: KotLineDto = { quantity: qty, productName: l.productName, modifiers: l.modifiers.map(m => m.name), notes: l.notes };
      const key = this.stationFor(l.productId, stations) ?? '';
      byStation.set(key, [...(byStation.get(key) ?? []), dto]);
      return reprint ? l : { ...l, kitchenSentQuantity: l.quantity };
    });
    const out: KotSlipDto[] = [];
    if (stations.length === 0) {
      const all = byStation.get('') ?? [];
      if (all.length) out.push({ station: 1, name: 'Kitchen', lines: all });
    } else {
      stations.forEach((st, i) => {
        const mine = byStation.get(st.id) ?? [];
        if (mine.length) out.push({ station: i + 1, name: st.name, lines: mine, printerName: st.printerName, stationId: st.id });
      });
    }
    const kot: KotDto = {
      orderId, orderNumber: s.order.orderNumber, typeName: s.order.typeName, tableCode: s.order.tableCode,
      customerName: s.order.customerName, serviceStaffName: s.order.serviceStaffName, orderNotes: s.order.notes,
      printedAt: new Date().toISOString(), isReprint: reprint, slips: out
    };
    if (reprint || out.length === 0) return of(kot);
    const next: LocalSale = { ...s, order: { ...s.order, lines } };
    return new Observable<KotDto>(sub => {
      this.save(next).subscribe({ next: () => { sub.next(kot); sub.complete(); }, error: e => sub.error(e) });
    });
  }

  /**
   * The same rule the server uses: the item's category decides, then that category's
   * parents; anything still unrouted goes to the branch's first station.
   */
  private stationFor(productId: string, stations: KitchenStationDto[]): string | null {
    if (stations.length === 0) return null;
    let at = this.categories.get(this.products.get(productId)?.categoryId ?? '');
    for (let depth = 0; at && depth < 10; depth++) {
      if (at.kitchenStationId && stations.some(x => x.id === at!.kitchenStationId)) return at.kitchenStationId;
      at = at.parentCategoryId ? this.categories.get(at.parentCategoryId) : undefined;
    }
    return stations[0].id;
  }

  /** A local ticket that is thrown away never existed as far as the server is concerned. */
  voidOrder(orderId: string): Observable<OrderDto> {
    const s = this.find(orderId);
    if (!s) return refuse('That sale is not on this device.');
    if (s.state !== 'open') return refuse('Only a ticket still being rung up can be voided offline.');
    const order: OrderDto = { ...s.order, status: OrderStatus.Voided, statusName: 'Voided', closedAt: new Date().toISOString() };
    this._sales.update(list => list.filter(x => x.id !== orderId));
    void offlineDb.delete('sales', orderId).catch(() => {});
    return of(order);
  }

  notOffline(what: string): Observable<never> {
    return refuse(`${what} isn't available on a sale rung up offline.`);
  }

  // ---- Used by the sync service ----

  mark(id: string, patch: Partial<Pick<LocalSale, 'state' | 'message' | 'serverOrderNumber' | 'syncedAt'>>): void {
    const s = this.find(id);
    if (!s) return;
    const next = { ...s, ...patch };
    this._sales.update(list => list.map(x => x.id === id ? next : x));
    void offlineDb.put('sales', id, next).catch(() => {});
  }

  dismiss(id: string): void {
    this._sales.update(list => list.filter(x => x.id !== id));
    void offlineDb.delete('sales', id).catch(() => {});
  }

  // ---- Internals ----

  private taxRateFor(p: ProductDto): TaxRateDto | undefined {
    if (!p.isTaxable) return undefined;
    return this.taxRates.find(t => t.id === p.taxRateId && t.isActive)
        ?? this.taxRates.find(t => t.isDefault && t.isActive);
  }

  private priced(l: OrderLineDto): OrderLineDto {
    const perUnit = l.unitPriceAmount + l.modifiers.reduce((n, m) => n + m.priceAdjustmentAmount, 0);
    const subtotal = round4(perUnit * l.quantity);
    const taxAmount = round4(subtotal * l.taxRatePercentage / 100);
    return { ...l, subtotal, taxAmount, lineGrandTotal: round4(subtotal + taxAmount) };
  }

  /** Apply a change to an open local ticket, re-total it and write it to disk. */
  private edit(orderId: string, change: (o: OrderDto) => string | null, then: LocalSaleState = 'open'): Observable<OrderDto> {
    const s = this.find(orderId);
    if (!s) return refuse('That sale is not on this device.');
    if (s.state !== 'open') return refuse('This sale is already finished.');

    const o: OrderDto = { ...s.order, lines: [...s.order.lines], payments: [...s.order.payments] };
    const problem = change(o);
    if (problem) return refuse(problem);

    o.subtotalAmount = round4(o.lines.reduce((n, l) => n + l.subtotal, 0));
    o.taxAmount = round4(o.lines.reduce((n, l) => n + l.taxAmount, 0));
    o.grandTotalAmount = round4(o.subtotalAmount + o.taxAmount);
    o.paidTotal = round4(o.payments.reduce((n, p) => n + p.amount, 0));
    o.balance = round4(o.grandTotalAmount - o.paidTotal);
    return this.save({ ...s, state: then, order: o });
  }

  /**
   * The ticket is only handed back once it is on disk. A sale the cashier believes is
   * recorded but that a refresh would lose is the one failure a till must not have.
   */
  private save(sale: LocalSale): Observable<OrderDto> {
    return new Observable<OrderDto>(sub => {
      offlineDb.put('sales', sale.id, sale).then(() => {
        this._sales.update(list => list.some(x => x.id === sale.id)
          ? list.map(x => x.id === sale.id ? sale : x)
          : [...list, sale]);
        sub.next(sale.order);
        sub.complete();
      }).catch(() => sub.error(new HttpErrorResponse({
        status: 422,
        error: { detail: 'This device could not save the sale, so it was not recorded. Check that browser storage is allowed.' }
      })));
    });
  }
}

