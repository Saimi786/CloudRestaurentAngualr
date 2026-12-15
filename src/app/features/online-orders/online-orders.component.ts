import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import QRCode from 'qrcode';
import { ActiveLocationService } from '../../core/active-location/active-location.service';
import { BranchesApi } from '../../core/api/branches.api';
import { OnlineOrdersApi } from '../../core/api/online-orders.api';
import { OrdersApi } from '../../core/api/orders.api';
import { PrintAgentService } from '../../core/printing/print-agent.service';
import { TablesApi } from '../../core/api/tables.api';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import { BranchDto, OnlineOrderRequestDto } from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

interface QrCard { label: string; url: string; image: string; }

/**
 * Guest ordering, staff side: the queue of orders guests sent from the public menu, the
 * switch that lets them send any, and the QR codes that take them to the menu.
 */
@Component({
  selector: 'app-online-orders',
  standalone: true,
  imports: [FormsModule, DatePipe, DecimalPipe],
  template: `
    <div class="page-header no-print">
      <div>
        <h1>QR menu &amp; online orders</h1>
        <p class="muted">Guests scan a code to read the menu. With ordering on, they can send an order for you to accept.</p>
      </div>
      <div class="actions">
        <select [(ngModel)]="branchId" (ngModelChange)="onBranchChange()" aria-label="Branch">
          @for (b of branches(); track b.id) { <option [value]="b.id">{{ b.name }}</option> }
        </select>
        <button type="button" class="btn" (click)="reload()">Refresh</button>
      </div>
    </div>

    <div class="panel switch no-print">
      <div>
        <strong>Online ordering is {{ enabled() ? 'on' : 'off' }}</strong>
        <div class="muted small">
          {{ enabled()
            ? 'Anyone with a menu link can send an order. Nothing reaches the kitchen until you accept it.'
            : 'The menu can be read, but guests cannot send orders.' }}
        </div>
      </div>
      @if (canSwitch) {
        <button type="button" class="btn" [class.primary]="!enabled()" [disabled]="switching()" (click)="toggle()">
          {{ enabled() ? 'Turn off' : 'Turn on' }}
        </button>
      }
    </div>

    <div class="panel no-print">
      <div class="panel-head">
        <h2>{{ showHistory ? 'Recent requests' : 'Waiting for you' }} @if (!showHistory && rows().length) { <span class="count">{{ rows().length }}</span> }</h2>
        <label class="chk"><input type="checkbox" [(ngModel)]="showHistory" (ngModelChange)="reload()" /> Show answered</label>
      </div>
      @if (loading()) {
        <p class="empty">Loading…</p>
      } @else if (rows().length === 0) {
        <p class="empty">{{ showHistory ? 'No requests yet.' : 'No orders waiting.' }}</p>
      } @else {
        <div class="cards">
          @for (r of rows(); track r.id) {
            <article class="req" [class.done]="r.status !== 0">
              <header>
                <strong>{{ r.tableCode ? 'Table ' + r.tableCode : r.typeName }}</strong>
                <span class="muted small">{{ r.createdAt | date:'shortTime' }}</span>
              </header>
              <div class="who">{{ r.guestName }}@if (r.phone) { · {{ r.phone }} }</div>
              @if (r.address) { <div class="muted small">{{ r.address }}</div> }
              <ul>
                @for (l of r.lines; track l.productId) {
                  <li><span>{{ l.quantity | number:'1.0-2' }} × {{ l.productName }}</span><span class="mono">{{ l.quantity * l.unitPrice | number:'1.2-2' }}</span></li>
                }
              </ul>
              @if (r.notes) { <div class="note">“{{ r.notes }}”</div> }
              <footer>
                <span class="mono total">{{ r.estimatedTotal | number:'1.2-2' }} {{ r.currency }}</span>
                @if (r.status === 0) {
                  <span class="btns">
                    <button type="button" class="btn" [disabled]="busyId() === r.id" (click)="reject(r)">Decline</button>
                    <button type="button" class="btn primary" [disabled]="busyId() === r.id" (click)="accept(r)">Accept</button>
                  </span>
                } @else if (r.status === 1) {
                  <button type="button" class="btn" (click)="open(r)">Accepted · open {{ r.orderNumber ?? 'order' }}</button>
                } @else {
                  <span class="declined">Declined@if (r.rejectionReason) { : {{ r.rejectionReason }} }</span>
                }
              </footer>
            </article>
          }
        </div>
      }
    </div>

    <div class="panel">
      <div class="panel-head no-print">
        <h2>QR codes</h2>
        <button type="button" class="btn" (click)="print()">Print</button>
      </div>
      <p class="muted small no-print">One code per table orders to that table. The general code is for takeaway and delivery.</p>
      <div class="qrs">
        @for (q of codes(); track q.url) {
          <figure>
            <img [src]="q.image" [alt]="'QR code for ' + q.label" width="160" height="160" />
            <figcaption>{{ q.label }}</figcaption>
            <a class="small no-print" [href]="q.url" target="_blank" rel="noopener">Open menu</a>
          </figure>
        }
      </div>
    </div>
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .small { font-size: 0.78rem; }
    .panel { margin-bottom: 1rem; }
    .switch { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
    .panel-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem; }
    .panel-head h2 { margin: 0; }
    .count { background: #dc2626; color: #fff; border-radius: 999px; padding: 0 0.5rem; font-size: 0.8rem; }
    .chk { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.85rem; }
    .actions select { padding: 0.4rem 0.6rem; border: 1px solid #d1d5db; border-radius: 6px; font-size: 0.875rem; background: #fff; }
    .empty { color: var(--c-text-muted); text-align: center; padding: 1rem 0; margin: 0; }
    .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 0.75rem; }
    .req { border: 1px solid var(--c-border); border-radius: 8px; padding: 0.75rem; display: flex; flex-direction: column; gap: 0.35rem; }
    .req.done { opacity: 0.75; }
    .req header, .req footer, .req li { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
    .req ul { list-style: none; margin: 0.25rem 0; padding: 0; font-size: 0.875rem; }
    .req footer { margin-top: auto; padding-top: 0.5rem; border-top: 1px solid var(--c-border); flex-wrap: wrap; }
    .note { font-style: italic; font-size: 0.82rem; }
    .total { font-weight: 700; }
    .btns { display: flex; gap: 0.35rem; }
    .declined { color: #b91c1c; font-size: 0.82rem; font-weight: 600; }
    .qrs { display: flex; flex-wrap: wrap; gap: 1rem; }
    .qrs figure { margin: 0; text-align: center; border: 1px solid var(--c-border); border-radius: 8px; padding: 0.75rem; break-inside: avoid; }
    .qrs figcaption { font-weight: 700; margin: 0.25rem 0; }
    @media print { .no-print { display: none !important; } .panel { border: 0; box-shadow: none; } }
  `]
})
export class OnlineOrdersComponent implements OnDestroy {
  private readonly api = inject(OnlineOrdersApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly tablesApi = inject(TablesApi);
  private readonly location = inject(ActiveLocationService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly ordersApi = inject(OrdersApi);
  private readonly printAgent = inject(PrintAgentService);

  protected readonly canSwitch = ['SuperAdmin', 'TenantAdmin', 'BranchManager'].some(r => this.auth.hasRole(r));
  protected readonly rows = signal<OnlineOrderRequestDto[]>([]);
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly codes = signal<QrCard[]>([]);
  protected readonly enabled = signal(false);
  protected readonly switching = signal(false);
  protected readonly loading = signal(true);
  protected readonly busyId = signal<string | null>(null);

  protected branchId = this.location.currentId() ?? '';
  protected showHistory = false;
  private readonly timer = setInterval(() => this.reload(true), 20_000);

  constructor() {
    this.api.settings().subscribe({
      next: s => this.enabled.set(s.enabled),
      error: err => this.notify.error(userMessage(err))
    });
    this.branchesApi.list().subscribe({
      next: list => {
        this.branches.set(list);
        if (!this.branchId && list.length) this.branchId = list[0].id;
        this.onBranchChange();
      },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  ngOnDestroy(): void { clearInterval(this.timer); }

  protected onBranchChange(): void {
    if (!this.branchId) { this.loading.set(false); return; }
    this.reload();
    this.tablesApi.list({ branchId: this.branchId }).subscribe({
      next: tables => void this.buildCodes(tables.filter(t => t.isActive).map(t => t.code)),
      error: () => void this.buildCodes([])
    });
  }

  private async buildCodes(tableCodes: string[]): Promise<void> {
    const base = `${window.location.origin}/menu/${this.branchId}`;
    const targets = [
      { label: 'Takeaway & delivery', url: base },
      ...tableCodes.map(c => ({ label: `Table ${c}`, url: `${base}?table=${encodeURIComponent(c)}` }))
    ];
    const cards = await Promise.all(targets.map(async t => ({
      ...t, image: await QRCode.toDataURL(t.url, { width: 320, margin: 1 })
    })));
    this.codes.set(cards);
  }

  protected reload(quiet = false): void {
    if (!this.branchId) return;
    if (!quiet) this.loading.set(true);
    this.api.list(this.branchId, !this.showHistory).subscribe({
      next: list => { this.rows.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); if (!quiet) this.notify.error(userMessage(err)); }
    });
  }

  protected toggle(): void {
    this.switching.set(true);
    this.api.setEnabled(!this.enabled()).subscribe({
      next: s => { this.enabled.set(s.enabled); this.switching.set(false); },
      error: err => { this.switching.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected accept(r: OnlineOrderRequestDto): void {
    this.busyId.set(r.id);
    this.api.accept(r.id).subscribe({
      next: a => {
        this.busyId.set(null);
        this.notify.success(`Accepted${a.orderNumber ? ' as ' + a.orderNumber : ''}. It is on the kitchen's screen.`);
        if (a.orderId) this.printKitchenSlips(a.orderId);
        this.reload(true);
      },
      error: err => { this.busyId.set(null); this.notify.error(userMessage(err)); }
    });
  }

  /**
   * With the print agent on this PC the accepted order's slips go straight to the
   * station printers. Without it the slip stays owed, and the till shows it waiting on
   * the order's Kitchen button.
   */
  private printKitchenSlips(orderId: string): void {
    if (!this.printAgent.available()) {
      this.notify.info('To print its kitchen slip, open the order on the till and press Kitchen.');
      return;
    }
    this.ordersApi.kot(orderId, false).subscribe({
      next: async kot => {
        for (const slip of kot.slips) {
          if (!slip.printerName) {
            this.notify.error(`${slip.name} has no printer set, so its slip was not printed. Reprint it from the till.`);
            continue;
          }
          try { await this.printAgent.print(slip.printerName, this.printAgent.kotLines(kot, slip)); }
          catch (e) { this.notify.error(`${slip.name} slip did not print: ${(e as Error).message} Reprint it from the till.`); }
        }
      },
      error: err => this.notify.error(userMessage(err))
    });
  }

  protected reject(r: OnlineOrderRequestDto): void {
    const reason = prompt('Tell the guest why (optional):');
    if (reason === null) return;
    this.busyId.set(r.id);
    this.api.reject(r.id, reason.trim() || null).subscribe({
      next: () => { this.busyId.set(null); this.reload(true); },
      error: err => { this.busyId.set(null); this.notify.error(userMessage(err)); }
    });
  }

  protected open(r: OnlineOrderRequestDto): void {
    if (r.orderId) void this.router.navigate(['/pos'], { queryParams: { order: r.orderId } });
  }

  protected print(): void { window.print(); }
}
