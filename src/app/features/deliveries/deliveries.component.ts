import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { ActiveLocationService } from '../../core/active-location/active-location.service';
import { DeliveriesApi } from '../../core/api/deliveries.api';
import { BranchesApi } from '../../core/api/branches.api';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import { BranchDto, DeliveryDto, DeliveryStatus, ServiceStaffDto } from '../../core/models';
import { NotificationService } from '../../core/notifications/notification.service';

/**
 * Delivery dispatch. A dispatcher sees every delivery at a branch and hands each to a
 * rider; someone who is only a rider sees their own run and moves it along.
 */
@Component({
  selector: 'app-deliveries',
  standalone: true,
  imports: [FormsModule, DatePipe, DecimalPipe],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ dispatcher ? 'Delivery dispatch' : 'My deliveries' }}</h1>
        <p class="muted">
          {{ dispatcher
            ? 'Delivery orders with an address. Assign a rider, then follow each one to the door.'
            : 'The deliveries given to you. Mark each one as you pick it up and hand it over.' }}
        </p>
      </div>
      <div class="actions">
        <label class="chk"><input type="checkbox" [(ngModel)]="showAll" (ngModelChange)="reload()" /> Show finished</label>
        @if (dispatcher) {
          <select [(ngModel)]="branchId" (ngModelChange)="onBranchChange()" aria-label="Branch">
            @for (b of branches(); track b.id) { <option [value]="b.id">{{ b.name }}</option> }
          </select>
        }
        <button type="button" class="btn" (click)="reload()">Refresh</button>
      </div>
    </div>

    <div class="summary">
      <span class="pill s0">{{ count(0) }} waiting</span>
      <span class="pill s1">{{ count(1) }} assigned</span>
      <span class="pill s2">{{ count(2) }} out</span>
      @if (awaitingCash() > 0) { <span class="pill s0">{{ awaitingCash() | number:'1.2-2' }} to collect from riders</span> }
    </div>

    <div class="panel">
      <table class="data-table">
        <thead>
          <tr>
            <th>Order</th>
            <th>Deliver to</th>
            <th style="text-align:right;">Collect</th>
            <th>Status</th>
            <th>Rider</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          @if (loading()) {
            <tr><td colspan="6" class="empty">Loading…</td></tr>
          } @else if (rows().length === 0) {
            <tr><td colspan="6" class="empty">
              {{ dispatcher ? 'No deliveries. A delivery order appears here once it has an address.' : 'Nothing assigned to you right now.' }}
            </td></tr>
          } @else {
            @for (d of rows(); track d.id) {
              <tr [class.dim]="d.status >= 3 && d.orderStatus !== 0">
                <td>
                  <div class="mono">{{ d.orderNumber ?? '—' }}</div>
                  <div class="muted small">{{ d.orderedAt | date:'shortTime' }} · {{ d.orderStatusName }}</div>
                </td>
                <td>
                  <div>{{ d.address }}</div>
                  <div class="muted small">
                    {{ d.contactName ?? d.customerName ?? '' }}
                    @if (d.contactPhone) { · <a [href]="'tel:' + d.contactPhone">{{ d.contactPhone }}</a> }
                  </div>
                  @if (d.notes) { <div class="muted small">{{ d.notes }}</div> }
                  @if (d.failureReason) { <div class="warn small">Failed: {{ d.failureReason }}</div> }
                </td>
                <td style="text-align:right;" class="mono">
                  @if (d.amountToCollect > 0) { {{ d.amountToCollect | number:'1.2-2' }} } @else { <span class="muted">Paid</span> }
                </td>
                <td><span class="badge" [class]="'badge s' + d.status">{{ label(d.status) }}</span></td>
                <td>
                  @if (dispatcher && d.status <= 1) {
                    <select #sel [ngModel]="d.riderId ?? ''" (ngModelChange)="assign(d, $event, sel)"
                            [disabled]="busyId() === d.id" aria-label="Rider">
                      <option value="">Unassigned</option>
                      @for (r of riders(); track r.id) { <option [value]="r.id">{{ r.fullName }}</option> }
                    </select>
                  } @else {
                    {{ d.riderName ?? '—' }}
                  }
                </td>
                <td><div class="row-actions">
                  @if (d.status === 1) {
                    <button type="button" class="btn primary" [disabled]="busyId() === d.id" (click)="act(d, 'pickUp')">Out for delivery</button>
                  }
                  @if (d.status === 2) {
                    <button type="button" class="btn primary" [disabled]="busyId() === d.id" (click)="act(d, 'delivered')">Delivered</button>
                  }
                  @if (d.status === 1 || d.status === 2) {
                    <button type="button" class="btn" [disabled]="busyId() === d.id" (click)="fail(d)">Failed</button>
                  }
                  @if (dispatcher && d.status === 3 && d.orderStatus === 0) {
                    <button type="button" class="btn primary" [disabled]="busyId() === d.id" (click)="act(d, 'settle')"
                            title="The rider has handed in the money: record it as cash and close the sale">
                      {{ d.amountToCollect > 0 ? 'Cash received' : 'Close sale' }}
                    </button>
                  }
                  @if (dispatcher && d.status === 4) {
                    <button type="button" class="btn" [disabled]="busyId() === d.id" (click)="act(d, 'retry')">Try again</button>
                  }
                </div></td>
              </tr>
            }
          }
        </tbody>
      </table>
      @if (dispatcher && riders().length === 0 && !loading()) {
        <p class="muted small hint">No riders at this branch yet. Give a user the Rider role under Users to assign deliveries.</p>
      }
    </div>
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .small { font-size: 0.78rem; }
    .warn { color: var(--c-warning-fg); font-weight: 600; }
    .dim td { opacity: 0.6; }
    .hint { margin: 0.75rem 0 0; }
    .chk { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.85rem; }
    .actions select, td select {
      padding: 0.4rem 0.6rem; border: 1px solid #d1d5db; border-radius: 6px;
      font-size: 0.875rem; background: #fff;
    }
    .summary { display: flex; gap: 0.5rem; margin-bottom: 0.75rem; }
    .pill { padding: 0.3rem 0.75rem; border-radius: var(--radius-pill); font-size: 0.82rem; font-weight: 600; }
    .badge {
      padding: 0.15rem 0.55rem; border-radius: var(--radius-pill);
      font-size: 0.72rem; font-weight: 700; background: #f3f4f6; color: #6b7280; white-space: nowrap;
    }
    .s0 { background: #fef3c7; color: #92400e; }
    .s1 { background: #dbeafe; color: #1d4ed8; }
    .s2 { background: #ede9fe; color: #6d28d9; }
    .badge.s3 { background: #dcfce7; color: #15803d; }
    .badge.s4 { background: #fee2e2; color: #b91c1c; }
    .row-actions { display: flex; gap: 0.35rem; justify-content: flex-end; }
    .row-actions .btn { white-space: nowrap; }
  `]
})
export class DeliveriesComponent implements OnDestroy {
  private readonly api = inject(DeliveriesApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly location = inject(ActiveLocationService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);

  /** Riders get their own run; everyone who can ring up a sale gets the board. */
  protected readonly dispatcher = ['SuperAdmin', 'TenantAdmin', 'BranchManager', 'Cashier']
    .some(r => this.auth.hasRole(r));

  protected readonly rows = signal<DeliveryDto[]>([]);
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly riders = signal<ServiceStaffDto[]>([]);
  protected readonly loading = signal(true);
  protected readonly busyId = signal<string | null>(null);
  private readonly counts = computed(() => {
    const c: Record<number, number> = {};
    for (const d of this.rows()) c[d.status] = (c[d.status] ?? 0) + 1;
    return c;
  });

  /** Delivered, but the sale is still open: the rider has the money. */
  protected readonly awaitingCash = computed(() => this.rows()
    .filter(d => d.status === 3 && d.orderStatus === 0).reduce((s, d) => s + d.amountToCollect, 0));

  protected branchId = this.location.currentId() ?? '';
  protected showAll = false;
  // A board nobody refreshes is a board that lies; half a minute is fresh enough.
  private readonly timer = setInterval(() => this.reload(true), 30_000);

  constructor() {
    if (!this.dispatcher) { this.reload(); return; }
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

  protected count(status: number): number { return this.counts()[status] ?? 0; }

  protected label(s: DeliveryStatus): string {
    return ['Waiting', 'Assigned', 'Out for delivery', 'Delivered', 'Failed'][s] ?? String(s);
  }

  protected onBranchChange(): void {
    if (!this.branchId) { this.loading.set(false); return; }
    this.api.riders(this.branchId).subscribe({
      next: r => this.riders.set(r),
      error: err => this.notify.error(userMessage(err))
    });
    this.reload();
  }

  protected reload(quiet = false): void {
    if (this.dispatcher && !this.branchId) return;
    if (!quiet) this.loading.set(true);
    const call = this.dispatcher ? this.api.list(this.branchId, !this.showAll) : this.api.mine(!this.showAll);
    call.subscribe({
      next: list => { this.rows.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); if (!quiet) this.notify.error(userMessage(err)); }
    });
  }

  protected assign(d: DeliveryDto, riderId: string, select: HTMLSelectElement): void {
    this.run(d, this.api.assign(d.id, riderId || null), () => { select.value = d.riderId ?? ''; });
  }

  protected act(d: DeliveryDto, action: 'pickUp' | 'delivered' | 'retry' | 'settle'): void {
    this.run(d, this.api[action](d.id));
  }

  protected fail(d: DeliveryDto): void {
    const reason = prompt('Why couldn\'t it be delivered? (optional)');
    if (reason === null) return;
    this.run(d, this.api.failed(d.id, reason.trim() || null));
  }

  private run(d: DeliveryDto, call: Observable<DeliveryDto>, onError?: () => void): void {
    this.busyId.set(d.id);
    call.subscribe({
      next: () => { this.busyId.set(null); this.reload(true); },
      error: err => { this.busyId.set(null); onError?.(); this.notify.error(userMessage(err)); }
    });
  }
}
