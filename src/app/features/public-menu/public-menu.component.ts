import { DecimalPipe } from '@angular/common';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { PublicMenuApi } from '../../core/api/online-orders.api';
import { userMessage } from '../../core/errors/problem-details.helper';
import { OnlineOrderReceiptDto, PublicMenuDto, PublicMenuItemDto } from '../../core/models';

/**
 * What a guest sees after scanning a QR code: the menu, and — where the restaurant has
 * switched ordering on — a basket they can send. No sign-in, built for a phone.
 */
@Component({
  selector: 'app-public-menu',
  standalone: true,
  imports: [FormsModule, DecimalPipe],
  template: `
    <main class="pm">
      @if (loading()) {
        <p class="state">Loading the menu…</p>
      } @else if (!menu()) {
        <p class="state">{{ loadError() || 'This menu is not available.' }}</p>
      } @else if (receipt()) {
        @if (receipt(); as r) {
        <section class="done">
          <h1>{{ menu()!.businessName }}</h1>
          @if (r.status === 0) {
            <div class="big">⏳</div>
            <h2>Order sent</h2>
            <p>Waiting for the restaurant to confirm. Keep this page open.</p>
          } @else if (r.status === 1) {
            <div class="big">✅</div>
            <h2>Order confirmed</h2>
            <p>The kitchen has your order@if (r.orderNumber) { ({{ r.orderNumber }}) }.</p>
          } @else {
            <div class="big">❌</div>
            <h2>Order declined</h2>
            <p>{{ r.rejectionReason || 'Sorry, the restaurant could not take this order.' }}</p>
          }
          <p class="muted">Estimated total {{ r.estimatedTotal | number:'1.2-2' }} {{ r.currency }}</p>
          <button type="button" class="btn" (click)="startOver()">Back to the menu</button>
        </section>
        }
      } @else {
        @if (menu(); as m) {
          <header class="top">
            <h1>{{ m.businessName }}</h1>
            <p class="muted">{{ m.branchName }}@if (m.tableCode) { · Table {{ m.tableCode }} }</p>
          </header>

          @if (m.categories.length === 0) { <p class="state">The menu is empty right now.</p> }
          @for (c of m.categories; track c.name) {
            <section>
              <h2>{{ c.name }}</h2>
              @for (i of c.items; track i.id) {
                <div class="item">
                  @if (i.imageUrl) { <img [src]="i.imageUrl" alt="" loading="lazy" /> }
                  <div class="info">
                    <div class="name">{{ i.name }}</div>
                    @if (i.description) { <div class="muted desc">{{ i.description }}</div> }
                    <div class="price">{{ i.price | number:'1.0-2' }} {{ m.currency }}</div>
                  </div>
                  @if (m.acceptsOrders) {
                    <div class="qty">
                      @if (qty(i.id) > 0) {
                        <button type="button" (click)="change(i, -1)" [attr.aria-label]="'Remove one ' + i.name">−</button>
                        <span aria-live="polite">{{ qty(i.id) }}</span>
                      }
                      <button type="button" (click)="change(i, 1)" [attr.aria-label]="'Add ' + i.name">+</button>
                    </div>
                  }
                </div>
              }
            </section>
          }

          @if (m.acceptsOrders && count() > 0) {
            <section class="checkout">
              <h2>Your order</h2>
              @for (l of lines(); track l.item.id) {
                <div class="line"><span>{{ l.qty }} × {{ l.item.name }}</span><span>{{ l.qty * l.item.price | number:'1.0-2' }}</span></div>
              }
              <div class="line total"><span>Total</span><span>{{ total() | number:'1.0-2' }} {{ m.currency }}</span></div>

              @if (!m.tableCode) {
                <div class="types" role="radiogroup" aria-label="Order type">
                  <button type="button" role="radio" [attr.aria-checked]="type === 1" [class.on]="type === 1" (click)="type = 1">Takeaway</button>
                  <button type="button" role="radio" [attr.aria-checked]="type === 2" [class.on]="type === 2" (click)="type = 2">Delivery</button>
                </div>
              }
              <label>Your name <input [(ngModel)]="name" maxlength="100" autocomplete="name" /></label>
              @if (!m.tableCode) {
                <label>Phone <input [(ngModel)]="phone" maxlength="30" type="tel" autocomplete="tel" /></label>
                @if (type === 2) {
                  <label>Delivery address <textarea [(ngModel)]="address" maxlength="500" rows="2" autocomplete="street-address"></textarea></label>
                }
              }
              <label>Notes <span class="muted">(optional)</span> <input [(ngModel)]="notes" maxlength="300" /></label>
              @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
              <button type="button" class="btn send" [disabled]="sending()" (click)="send()">
                {{ sending() ? 'Sending…' : 'Send order' }}
              </button>
              <p class="muted fine">Prices are confirmed by the restaurant when they accept your order.</p>
            </section>
          }
        }
      }
    </main>
  `,
  styles: [`
    :host { display: block; min-height: 100vh; background: #f8fafc; color: #111827; }
    .pm { max-width: 560px; margin: 0 auto; padding: 1rem 1rem 3rem; font-size: 1rem; }
    .muted { color: #6b7280; }
    .state { text-align: center; padding: 3rem 1rem; color: #6b7280; }
    .top { text-align: center; padding: 0.5rem 0 1rem; }
    h1 { margin: 0; font-size: 1.5rem; }
    h2 { font-size: 1.05rem; margin: 1.25rem 0 0.5rem; }
    .top p { margin: 0.25rem 0 0; }
    .item { display: flex; gap: 0.75rem; align-items: center; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 0.75rem; margin-bottom: 0.5rem; }
    .item img { width: 64px; height: 64px; object-fit: cover; border-radius: 8px; flex: none; }
    .info { flex: 1; min-width: 0; }
    .name { font-weight: 600; }
    .desc { font-size: 0.85rem; }
    .price { font-weight: 700; margin-top: 0.15rem; }
    .qty { display: flex; align-items: center; gap: 0.5rem; flex: none; }
    .qty button { width: 44px; height: 44px; border-radius: 50%; border: 1px solid #d1d5db; background: #fff; font-size: 1.25rem; cursor: pointer; }
    .qty span { min-width: 1.25rem; text-align: center; font-weight: 700; }
    .checkout { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 0.25rem 1rem 1rem; margin-top: 1.5rem; }
    .line { display: flex; justify-content: space-between; padding: 0.25rem 0; }
    .line.total { font-weight: 700; border-top: 1px solid #e5e7eb; margin-top: 0.35rem; padding-top: 0.6rem; }
    label { display: block; font-size: 0.85rem; font-weight: 600; margin-top: 0.75rem; }
    input, textarea { display: block; width: 100%; box-sizing: border-box; margin-top: 0.25rem; padding: 0.7rem; border: 1px solid #d1d5db; border-radius: 8px; font: inherit; font-weight: 400; }
    .types { display: flex; gap: 0.5rem; margin-top: 0.75rem; }
    .types button { flex: 1; padding: 0.7rem; border: 1px solid #d1d5db; background: #fff; border-radius: 8px; font: inherit; cursor: pointer; }
    .types button.on { background: #111827; color: #fff; border-color: #111827; }
    .btn { padding: 0.8rem 1.25rem; border-radius: 8px; border: 1px solid #d1d5db; background: #fff; font: inherit; font-weight: 600; cursor: pointer; }
    .btn.send { width: 100%; margin-top: 1rem; background: #16a34a; border-color: #16a34a; color: #fff; }
    .btn:disabled { opacity: 0.6; }
    .error { color: #b91c1c; font-weight: 600; margin: 0.75rem 0 0; }
    .fine { font-size: 0.78rem; text-align: center; margin: 0.6rem 0 0; }
    .done { text-align: center; padding-top: 2rem; }
    .big { font-size: 3rem; margin-top: 1.5rem; }
  `]
})
export class PublicMenuComponent implements OnDestroy {
  private readonly api = inject(PublicMenuApi);
  private readonly route = inject(ActivatedRoute);
  private readonly branchId = this.route.snapshot.paramMap.get('branchId') ?? '';
  private readonly table = this.route.snapshot.queryParamMap.get('table');

  protected readonly menu = signal<PublicMenuDto | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly error = signal('');
  protected readonly sending = signal(false);
  protected readonly receipt = signal<OnlineOrderReceiptDto | null>(null);
  private readonly basket = signal<Record<string, number>>({});

  protected readonly lines = computed(() => {
    const b = this.basket();
    const items = (this.menu()?.categories ?? []).flatMap(c => c.items);
    return items.filter(i => b[i.id] > 0).map(i => ({ item: i, qty: b[i.id] }));
  });
  protected readonly count = computed(() => this.lines().reduce((n, l) => n + l.qty, 0));
  protected readonly total = computed(() => this.lines().reduce((n, l) => n + l.qty * l.item.price, 0));

  protected type = 1;
  protected name = '';
  protected phone = '';
  protected address = '';
  protected notes = '';
  private poll: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.api.menu(this.branchId, this.table).subscribe({
      next: m => { this.menu.set(m); this.loading.set(false); },
      error: err => {
        this.loading.set(false);
        this.loadError.set(err.status === 404 ? 'This menu is not available.' : userMessage(err));
      }
    });
  }

  ngOnDestroy(): void { this.stopPolling(); }

  protected qty(id: string): number { return this.basket()[id] ?? 0; }

  protected change(i: PublicMenuItemDto, by: number): void {
    const next = Math.max(0, Math.min(50, this.qty(i.id) + by));
    this.basket.update(b => ({ ...b, [i.id]: next }));
  }

  protected send(): void {
    const m = this.menu();
    if (!m) return;
    if (!this.name.trim()) { this.error.set('Please enter your name.'); return; }
    if (!m.tableCode && !this.phone.trim()) { this.error.set('Please enter a phone number.'); return; }
    if (!m.tableCode && this.type === 2 && !this.address.trim()) { this.error.set('Please enter the delivery address.'); return; }

    this.error.set('');
    this.sending.set(true);
    this.api.order(this.branchId, {
      tableCode: m.tableCode,
      type: m.tableCode ? 0 : this.type,
      guestName: this.name.trim(),
      phone: this.phone.trim() || null,
      address: this.type === 2 ? this.address.trim() || null : null,
      notes: this.notes.trim() || null,
      lines: this.lines().map(l => ({ productId: l.item.id, quantity: l.qty, notes: null }))
    }).subscribe({
      next: r => {
        this.sending.set(false);
        this.receipt.set(r);
        window.scrollTo({ top: 0 });
        this.poll = setInterval(() => this.refresh(), 8000);
      },
      error: err => {
        this.sending.set(false);
        this.error.set(err.status === 429
          ? 'Too many tries. Please wait a minute and send again.'
          : userMessage(err));
      }
    });
  }

  private refresh(): void {
    const r = this.receipt();
    if (!r) return;
    this.api.status(this.branchId, r.id).subscribe({
      next: s => { this.receipt.set(s); if (s.status !== 0) this.stopPolling(); },
      error: () => { /* keep the last known state; the next tick tries again */ }
    });
  }

  protected startOver(): void {
    this.stopPolling();
    this.receipt.set(null);
    this.basket.set({});
  }

  private stopPolling(): void {
    if (this.poll) { clearInterval(this.poll); this.poll = null; }
  }
}
