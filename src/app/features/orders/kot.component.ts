import { DatePipe } from '@angular/common';
import { Component, OnDestroy, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { KotDto } from '../../core/models';

/** Where the till leaves a slip for this window to pick up. */
export const KOT_STORAGE_PREFIX = 'cr.kot.';

/**
 * The kitchen order ticket, printed from the till's own browser. The till opens this
 * window the instant the button is pressed (so the browser doesn't block it), then asks
 * the server what is new and leaves the answer in localStorage for this page to print.
 * Each kitchen station gets its own page, so a cutter separates them.
 */
@Component({
  selector: 'app-kot',
  standalone: true,
  imports: [DatePipe],
  template: `
    @if (kot(); as k) {
      <div class="no-print bar">
        <button type="button" (click)="print()">🖨 Print</button>
        <button type="button" (click)="closeWindow()">Close</button>
      </div>
      @for (slip of k.slips; track slip.station) {
        <section class="slip">
          <div class="station">{{ slip.name }}</div>
          @if (k.isReprint) { <div class="reprint">** REPRINT **</div> }
          <div class="where">
            {{ typeLabel(k.typeName) }}@if (k.tableCode) { · Table {{ k.tableCode }} }
          </div>
          <div class="meta">
            <span>{{ k.orderNumber || 'New order' }}</span>
            <span>{{ k.printedAt | date:'dd MMM, h:mm a' }}</span>
          </div>
          @if (k.serviceStaffName || k.customerName) {
            <div class="meta">
              <span>@if (k.serviceStaffName) { Server: {{ k.serviceStaffName }} }</span>
              <span>{{ k.customerName }}</span>
            </div>
          }
          <div class="rule"></div>
          @for (l of slip.lines; track $index) {
            <div class="line" [class.cancel]="l.quantity < 0">
              <span class="qty">{{ l.quantity < 0 ? 'CANCEL ' + qty(-l.quantity) : qty(l.quantity) }} ×</span>
              <span class="name">{{ l.productName }}</span>
            </div>
            @for (m of l.modifiers; track m) { <div class="sub">+ {{ m }}</div> }
            @if (l.notes) { <div class="sub note">** {{ l.notes }}</div> }
          }
          <div class="rule"></div>
          @if (k.orderNotes) { <div class="order-note">{{ k.orderNotes }}</div> }
          <div class="count">{{ slip.lines.length }} item{{ slip.lines.length === 1 ? '' : 's' }}</div>
        </section>
      }
    } @else {
      <p class="waiting">{{ failed() ? 'Nothing to print. Close this window and try again from the till.' : 'Preparing kitchen slip…' }}</p>
    }
  `,
  styles: [`
    :host { display: block; background: #fff; color: #000; font-family: 'Courier New', monospace; }
    .bar { display: flex; gap: 0.5rem; justify-content: center; padding: 0.6rem; border-bottom: 1px dashed #999; }
    .bar button { padding: 0.45rem 1rem; font-size: 0.95rem; cursor: pointer; }
    .waiting { text-align: center; padding: 2rem 1rem; font-family: sans-serif; }
    .slip { width: 100%; max-width: 300px; margin: 0 auto; padding: 10px 8px 24px; page-break-after: always; break-after: page; }
    .slip:last-child { page-break-after: auto; break-after: auto; }
    .station { text-align: center; font-size: 22px; font-weight: 700; text-transform: uppercase; border: 2px solid #000; padding: 4px; }
    .reprint { text-align: center; font-weight: 700; margin-top: 4px; }
    .where { text-align: center; font-size: 20px; font-weight: 700; margin: 8px 0 4px; }
    .meta { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
    .rule { border-top: 1px dashed #000; margin: 6px 0; }
    .line { display: flex; gap: 8px; font-size: 18px; font-weight: 700; margin-top: 6px; }
    .line .qty { white-space: nowrap; }
    .line.cancel .name { text-decoration: line-through; }
    .sub { font-size: 15px; padding-left: 28px; }
    .sub.note { font-weight: 700; }
    .order-note { font-size: 14px; font-weight: 700; margin-bottom: 4px; }
    .count { text-align: right; font-size: 12px; }
    @media print {
      .no-print { display: none !important; }
      .slip { max-width: none; }
      @page { margin: 0; }
    }
  `]
})
export class KotComponent implements OnDestroy {
  protected readonly kot = signal<KotDto | null>(null);
  protected readonly failed = signal(false);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    const key = KOT_STORAGE_PREFIX + (inject(ActivatedRoute).snapshot.paramMap.get('key') ?? '');
    const started = Date.now();
    const look = () => {
      const raw = localStorage.getItem(key);
      if (raw) {
        localStorage.removeItem(key);
        this.stop();
        try { this.kot.set(JSON.parse(raw) as KotDto); } catch { this.failed.set(true); return; }
        // Let the slip lay out, print, and get out of the cashier's way.
        setTimeout(() => this.print(), 350);
        window.addEventListener('afterprint', () => { if (window.opener) window.close(); });
      } else if (Date.now() - started > 20000) {
        this.stop();
        this.failed.set(true);
      }
    };
    this.timer = setInterval(look, 150);
    look();
  }

  ngOnDestroy(): void { this.stop(); }

  private stop(): void { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  protected print(): void { window.print(); }
  protected closeWindow(): void { window.close(); }
  protected qty(n: number): string { return Number.isInteger(n) ? String(n) : n.toFixed(2); }
  protected typeLabel(t: string): string {
    return ({ DineIn: 'DINE IN', Takeaway: 'TAKEAWAY', Delivery: 'DELIVERY' } as Record<string, string>)[t] ?? t.toUpperCase();
  }
}
