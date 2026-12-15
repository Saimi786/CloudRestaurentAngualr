import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActiveLocationService } from '../../../core/active-location/active-location.service';
import { BranchesApi } from '../../../core/api/branches.api';
import { ReservationsApi } from '../../../core/api/reservations.api';
import { TablesApi } from '../../../core/api/tables.api';
import { userMessage } from '../../../core/errors/problem-details.helper';
import { BranchDto, ReservationDto, ReservationStatus, TableDto } from '../../../core/models';
import { NotificationService } from '../../../core/notifications/notification.service';

/** Local yyyy-MM-dd, not the UTC date toISOString() would give near midnight. */
function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function localTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * The day's bookings for one branch: take a booking, give it a table, seat the party
 * when they arrive, and mark the ones who never came.
 */
@Component({
  selector: 'app-reservations',
  standalone: true,
  imports: [FormsModule, DatePipe],
  template: `
    <div class="page-header">
      <div>
        <h1>Reservations</h1>
        <p class="muted">Tables held for guests. A table can't be double-booked for overlapping times.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn" (click)="shiftDay(-1)" aria-label="Previous day">‹</button>
        <input type="date" [(ngModel)]="day" (ngModelChange)="reload()" />
        <button type="button" class="btn" (click)="shiftDay(1)" aria-label="Next day">›</button>
        <button type="button" class="btn" (click)="goToday()">Today</button>
        <select [(ngModel)]="branchId" (ngModelChange)="onBranchChange()">
          @for (b of branches(); track b.id) {
            <option [value]="b.id">{{ b.name }}</option>
          }
        </select>
        <button type="button" class="btn primary" (click)="toggleForm()">
          {{ showForm() ? 'Close' : '+ New booking' }}
        </button>
      </div>
    </div>

    @if (showForm()) {
      <section class="panel form-card">
        <h2>{{ editingId() ? 'Change booking' : 'New booking' }}</h2>
        <div class="form">
          <label class="field">
            <span>Guest name</span>
            <input [(ngModel)]="draftName" maxlength="200" placeholder="Who is it for?" />
          </label>
          <label class="field">
            <span>Phone <em class="opt">optional</em></span>
            <input [(ngModel)]="draftPhone" maxlength="30" placeholder="+92-300-…" />
          </label>
          <label class="field">
            <span>Party size</span>
            <input type="number" min="1" [(ngModel)]="draftParty" />
          </label>
          <label class="field">
            <span>Date</span>
            <input type="date" [(ngModel)]="draftDate" />
          </label>
          <label class="field">
            <span>Time</span>
            <input type="time" [(ngModel)]="draftTime" />
          </label>
          <label class="field">
            <span>Held for (minutes)</span>
            <input type="number" min="15" step="15" [(ngModel)]="draftDuration" />
          </label>
          <label class="field">
            <span>Table <em class="opt">optional — can be chosen later</em></span>
            <select [(ngModel)]="draftTableId">
              <option value="">Not assigned yet</option>
              @for (t of tables(); track t.id) {
                <option [value]="t.id" [disabled]="t.capacity < draftParty">
                  {{ t.code }} · seats {{ t.capacity }}{{ t.capacity < draftParty ? ' (too small)' : '' }}
                </option>
              }
            </select>
          </label>
          <label class="field">
            <span>Notes <em class="opt">optional</em></span>
            <input [(ngModel)]="draftNotes" maxlength="500" placeholder="Birthday, high chair, window seat…" />
          </label>
        </div>
        <div class="form-foot">
          <button type="button" class="btn primary" [disabled]="!canSave() || saving()" (click)="save()">
            {{ saving() ? 'Saving…' : (editingId() ? 'Save changes' : 'Book') }}
          </button>
        </div>
      </section>
    }

    @if (!loading() && rows().length > 0) {
      <div class="summary">
        <span class="pill booked">{{ count(0) }} booked · {{ covers() }} guests expected</span>
        @if (count(1) > 0) { <span class="pill seated">{{ count(1) }} seated</span> }
        @if (count(4) > 0) { <span class="pill noshow">{{ count(4) }} no-show</span> }
      </div>
    }

    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Guest</th>
            <th style="text-align:right;">Party</th>
            <th>Table</th>
            <th>Status</th>
            <th>Notes</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          @if (loading()) {
            <tr><td colspan="7" class="empty">Loading…</td></tr>
          } @else if (rows().length === 0) {
            <tr><td colspan="7" class="empty">No bookings for this day.</td></tr>
          } @else {
            @for (r of rows(); track r.id) {
              <tr [class.dim]="r.status === 3 || r.status === 4 || r.status === 2">
                <td class="mono">
                  <strong>{{ r.reservedFor | date:'HH:mm' }}</strong>
                  <span class="muted">–{{ r.endsAt | date:'HH:mm' }}</span>
                </td>
                <td>
                  {{ r.guestName }}
                  @if (r.phone) { <div class="muted small">{{ r.phone }}</div> }
                </td>
                <td style="text-align:right;">{{ r.partySize }}</td>
                <td>
                  @if (r.tableCode) { <span class="mono">{{ r.tableCode }}</span> }
                  @else { <span class="warn">Not assigned</span> }
                </td>
                <td><span class="badge" [class]="'badge s' + r.status">{{ label(r) }}</span></td>
                <td class="muted">{{ r.notes || '—' }}</td>
                <td class="row-actions">
                  @if (r.status === 0) {
                    <button type="button" class="link" [disabled]="busyId() === r.id || !r.tableId"
                            [title]="r.tableId ? 'The party has arrived' : 'Choose a table first'"
                            (click)="act(r, 'seat')">Seat</button>
                    <button type="button" class="link" (click)="edit(r)">Change</button>
                    <button type="button" class="link" [disabled]="busyId() === r.id"
                            (click)="act(r, 'noShow')">No-show</button>
                    <button type="button" class="link danger" [disabled]="busyId() === r.id"
                            (click)="act(r, 'cancel')">Cancel</button>
                  } @else if (r.status === 1) {
                    <button type="button" class="link" [disabled]="busyId() === r.id"
                            (click)="act(r, 'complete')">Finished</button>
                  }
                </td>
              </tr>
            }
          }
        </tbody>
      </table>
    </div>
  `,
  styles: [`
    .mono { font-family: ui-monospace, monospace; font-size: 0.85rem; }
    .small { font-size: 0.78rem; }
    .opt { font-style: normal; font-weight: 400; color: var(--c-text-muted); font-size: 0.75rem; }
    .warn { color: var(--c-warning-fg); font-weight: 600; font-size: 0.82rem; }
    .dim td { opacity: 0.6; }

    .form-card { margin-bottom: 1.25rem; }
    .form-foot {
      display: flex; justify-content: flex-end;
      margin-top: 0.85rem; padding-top: 0.85rem;
      border-top: 1px solid var(--c-border);
    }
    .actions input[type=date], .actions select {
      padding: 0.4rem 0.6rem; border: 1px solid #d1d5db; border-radius: 6px;
      font-size: 0.875rem; background: #fff;
    }

    .summary { display: flex; gap: 0.5rem; margin-bottom: 0.75rem; }
    .pill {
      padding: 0.3rem 0.75rem; border-radius: var(--radius-pill);
      font-size: 0.82rem; font-weight: 600;
    }
    .pill.booked, .badge.s0 { background: #dbeafe; color: #1d4ed8; }
    .pill.seated, .badge.s1 { background: #dcfce7; color: #15803d; }
    .pill.noshow, .badge.s4 { background: #fee2e2; color: #b91c1c; }
    .badge {
      padding: 0.15rem 0.55rem; border-radius: var(--radius-pill);
      font-size: 0.72rem; font-weight: 700;
      background: #f3f4f6; color: #6b7280;
    }

    .link {
      background: none; border: 0; cursor: pointer; padding: 0;
      color: var(--c-primary); font-size: 0.85rem;
      &:disabled { color: var(--c-text-subtle); cursor: not-allowed; }
    }
    .link.danger { color: var(--c-danger); }
    .row-actions { display: flex; gap: 0.75rem; justify-content: flex-end; white-space: nowrap; }
  `]
})
export class ReservationsComponent {
  private readonly api = inject(ReservationsApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly tablesApi = inject(TablesApi);
  private readonly location = inject(ActiveLocationService);
  private readonly notify = inject(NotificationService);

  protected readonly rows = signal<ReservationDto[]>([]);
  protected readonly branches = signal<BranchDto[]>([]);
  protected readonly tables = signal<TableDto[]>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly showForm = signal(false);
  protected readonly busyId = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);

  /** Guests still expected today: the booked ones, not those already in or gone. */
  protected readonly covers = computed(() =>
    this.rows().filter(r => r.status === ReservationStatus.Booked)
      .reduce((n, r) => n + r.partySize, 0));

  protected branchId = this.location.currentId() ?? '';
  protected day = localDate(new Date());

  protected draftName = '';
  protected draftPhone = '';
  protected draftParty = 2;
  protected draftDate = this.day;
  protected draftTime = '19:00';
  protected draftDuration = 90;
  protected draftTableId = '';
  protected draftNotes = '';

  constructor() {
    this.branchesApi.list().subscribe({
      next: list => {
        this.branches.set(list);
        if (!this.branchId && list.length) this.branchId = list[0].id;
        this.onBranchChange();
      },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected count(status: number): number {
    return this.rows().filter(r => r.status === status).length;
  }

  protected label(r: ReservationDto): string {
    return r.status === ReservationStatus.NoShow ? 'No-show' : r.statusName;
  }

  protected onBranchChange(): void {
    if (!this.branchId) { this.loading.set(false); return; }
    this.tablesApi.list({ branchId: this.branchId }).subscribe({
      next: list => this.tables.set(list.filter(t => t.isActive)),
      error: () => this.tables.set([])
    });
    this.reload();
  }

  protected reload(): void {
    if (!this.branchId || !this.day) return;
    // The day as the person at the desk sees it: local midnight to local midnight.
    const from = new Date(`${this.day}T00:00:00`);
    const to = new Date(from); to.setDate(from.getDate() + 1);
    this.loading.set(true);
    this.api.list(this.branchId, from.toISOString(), to.toISOString()).subscribe({
      next: list => { this.rows.set(list); this.loading.set(false); },
      error: err => { this.loading.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected shiftDay(delta: number): void {
    const d = new Date(`${this.day}T00:00:00`);
    d.setDate(d.getDate() + delta);
    this.day = localDate(d);
    this.reload();
  }

  protected goToday(): void {
    this.day = localDate(new Date());
    this.reload();
  }

  protected toggleForm(): void {
    this.showForm.update(v => !v);
    if (this.showForm()) this.resetDraft();
  }

  protected edit(r: ReservationDto): void {
    const when = new Date(r.reservedFor);
    this.editingId.set(r.id);
    this.draftName = r.guestName;
    this.draftPhone = r.phone ?? '';
    this.draftParty = r.partySize;
    this.draftDate = localDate(when);
    this.draftTime = localTime(when);
    this.draftDuration = r.durationMinutes;
    this.draftTableId = r.tableId ?? '';
    this.draftNotes = r.notes ?? '';
    this.showForm.set(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  protected canSave(): boolean {
    return !!this.branchId && !!this.draftName.trim() && this.draftParty >= 1
        && !!this.draftDate && !!this.draftTime;
  }

  protected save(): void {
    if (!this.canSave()) return;
    const body = {
      tableId: this.draftTableId || null,
      customerId: null,
      guestName: this.draftName.trim(),
      phone: this.draftPhone.trim() || null,
      partySize: Number(this.draftParty),
      reservedFor: new Date(`${this.draftDate}T${this.draftTime}:00`).toISOString(),
      durationMinutes: Number(this.draftDuration) || null,
      notes: this.draftNotes.trim() || null
    };
    const id = this.editingId();
    this.saving.set(true);
    (id ? this.api.update(id, body) : this.api.create(this.branchId, body)).subscribe({
      next: saved => {
        this.saving.set(false);
        this.showForm.set(false);
        this.notify.success(`${saved.guestName}, party of ${saved.partySize} — ${id ? 'updated' : 'booked'}.`);
        // Show the day the booking landed on, which may not be the one on screen.
        this.day = this.draftDate;
        this.resetDraft();
        this.reload();
      },
      error: err => { this.saving.set(false); this.notify.error(userMessage(err)); }
    });
  }

  protected act(r: ReservationDto, action: 'seat' | 'complete' | 'cancel' | 'noShow'): void {
    if (action === 'cancel' && !confirm(`Cancel the booking for ${r.guestName}?`)) return;
    if (action === 'noShow' && !confirm(`Mark ${r.guestName} as a no-show? This frees the table.`)) return;
    this.busyId.set(r.id);
    this.api[action](r.id).subscribe({
      next: () => { this.busyId.set(null); this.reload(); },
      error: err => { this.busyId.set(null); this.notify.error(userMessage(err)); }
    });
  }

  private resetDraft(): void {
    this.editingId.set(null);
    this.draftName = '';
    this.draftPhone = '';
    this.draftParty = 2;
    this.draftDate = this.day;
    this.draftTime = '19:00';
    this.draftDuration = 90;
    this.draftTableId = '';
    this.draftNotes = '';
  }
}
