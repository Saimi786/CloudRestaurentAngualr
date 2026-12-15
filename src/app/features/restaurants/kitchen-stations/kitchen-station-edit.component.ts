import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BranchesApi } from '../../../core/api/branches.api';
import { KitchenStationsApi } from '../../../core/api/kitchen-stations.api';
import { applyServerErrors, userMessage } from '../../../core/errors/problem-details.helper';
import { BranchDto } from '../../../core/models';
import { NotificationService } from '../../../core/notifications/notification.service';
import { PrintAgentService } from '../../../core/printing/print-agent.service';

@Component({
  selector: 'app-kitchen-station-edit',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>{{ isEdit() ? 'Edit Station' : 'New Kitchen Station' }}</h1>
        <p class="muted">A place in the kitchen that makes part of an order — Grill, Bar, Tandoor. Each category is assigned to a station (Catalog → Categories); its items then show on this station's screen and print on its printer.</p>
      </div>
      <a class="btn" routerLink="/restaurant/kitchen-stations">← Back</a>
    </div>

    <form class="form panel" [formGroup]="form" (ngSubmit)="submit()">
      <div class="form-row">
        <div class="field" [class.invalid]="invalid('branchId')">
          <label>Branch</label>
          <select formControlName="branchId" [attr.disabled]="isEdit() ? '' : null">
            <option value="">— select —</option>
            @for (b of branches(); track b.id) {
              <option [value]="b.id">{{ b.name }}</option>
            }
          </select>
          @if (invalid('branchId')) { <div class="field-error">{{ errorOf('branchId') }}</div> }
          @if (isEdit()) { <small class="muted">Branch is fixed once a station is created.</small> }
        </div>
        <div class="field" [class.invalid]="invalid('name')">
          <label>Name</label>
          <input formControlName="name" placeholder="e.g. Grill" />
          @if (invalid('name')) { <div class="field-error">{{ errorOf('name') }}</div> }
        </div>
        <div class="field" [class.invalid]="invalid('displayOrder')">
          <label>Display Order</label>
          <input type="number" min="0" formControlName="displayOrder" />
        </div>
      </div>

      <div class="field" [class.invalid]="invalid('description')">
        <label>Description</label>
        <textarea rows="2" formControlName="description"></textarea>
      </div>

      <div class="field" [class.invalid]="invalid('printerName')">
        <label>Slip printer</label>
        <div class="printer-pick">
          <input formControlName="printerName" maxlength="200" list="agent-printers" placeholder="e.g. Kitchen-Printer  or  tcp://192.168.1.50:9100" />
          <button type="button" class="btn" [disabled]="!agent.available() || !form.controls.printerName.value" (click)="testPrint()">Test</button>
        </div>
        <datalist id="agent-printers">
          @for (p of agent.printers() ?? []; track p) { <option [value]="p"></option> }
        </datalist>
        @if (virtualPrinter()) {
          <div class="field-error">This is not a slip printer — nothing will come out of it. Pick the thermal printer in the kitchen.</div>
        }
        @if (agent.printers(); as found) {
          <small class="muted">Print agent is running on this PC — {{ found.length }} printer{{ found.length === 1 ? '' : 's' }} found. Pick the one in this station, named as Windows names it; or type <code>tcp://ip:9100</code> for a network printer.</small>
        } @else {
          <small class="muted">The print agent is not running on this PC, so the printers can't be listed here. Without the agent, slips open in the browser's print window instead. Leave empty if this station only uses a screen.</small>
        }
      </div>

      <div class="form-actions">
        <a class="btn" routerLink="/restaurant/kitchen-stations">Cancel</a>
        <button type="submit" class="btn btn-primary" [disabled]="saving()">
          {{ saving() ? 'Saving…' : (isEdit() ? 'Save changes' : 'Create station') }}
        </button>
      </div>
    </form>
  `,
  styles: [`
    .printer-pick { display: flex; gap: 0.4rem; }
    .printer-pick input { flex: 1; min-width: 0; }
  `]
})
export class KitchenStationEditComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(KitchenStationsApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);

  protected readonly id = signal<string | null>(null);
  protected readonly isEdit = computed(() => this.id() !== null);
  protected readonly saving = signal(false);
  protected readonly branches = signal<BranchDto[]>([]);

  protected readonly form = this.fb.nonNullable.group({
    branchId: ['', [Validators.required]],
    name: ['', [Validators.required, Validators.maxLength(100)]],
    displayOrder: [0, [Validators.required, Validators.min(0)]],
    description: ['', [Validators.maxLength(500)]],
    printerName: ['', [Validators.maxLength(200)]]
  });

  protected readonly agent = inject(PrintAgentService);

  /** Windows lists these as printers, but they make files, not paper. */
  protected virtualPrinter(): boolean {
    return /print to pdf|xps document|onenote|^fax$|anydesk/i.test(this.form.controls.printerName.value.trim());
  }

  protected testPrint(): void {
    const printer = this.form.controls.printerName.value.trim();
    if (!printer) return;
    const station = this.form.controls.name.value.trim() || 'Kitchen';
    this.agent.print(printer, [
      { text: station.toUpperCase(), bold: true, size: 1, align: 'center' },
      { text: 'TEST SLIP', bold: true, align: 'center' },
      { rule: true },
      { text: 'If you can read this, slips for this' },
      { text: 'station will print here.' },
      { text: new Date().toLocaleString() },
      { rule: true }
    ]).then(
      () => this.virtualPrinter()
        ? this.notify.info(`Sent to "${printer}", but that is not a slip printer, so nothing will print.`)
        : this.notify.success(`Test slip sent to "${printer}". Check the paper came out.`),
      (e: Error) => this.notify.error(`Could not print on "${printer}": ${e.message}`)
    );
  }

  constructor() {
    this.branchesApi.list().subscribe(list => this.branches.set(list));

    const routeId = this.route.snapshot.paramMap.get('id');
    if (routeId && routeId !== 'new') {
      this.id.set(routeId);
      this.api.get(routeId).subscribe(s => {
        this.form.patchValue({
          branchId: s.branchId,
          name: s.name,
          displayOrder: s.displayOrder,
          description: s.description ?? '',
          printerName: s.printerName ?? ''
        });
        this.form.controls.branchId.disable();
      });
    }
  }

  invalid(field: string): boolean {
    const c = this.form.get(field);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  errorOf(field: string): string {
    const c = this.form.get(field);
    if (!c?.errors) return '';
    if (c.errors['server']) return c.errors['server'];
    if (c.errors['required']) return 'Required.';
    if (c.errors['maxlength']) return 'Too long.';
    if (c.errors['min']) return 'Must be 0 or greater.';
    return 'Invalid.';
  }

  submit(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.saving.set(true);
    const raw = this.form.getRawValue();
    const description = raw.description.trim() || null;
    const printerName = raw.printerName.trim() || null;

    const obs = this.isEdit()
      ? this.api.update({ id: this.id()!, name: raw.name.trim(), displayOrder: raw.displayOrder, description, printerName })
      : this.api.create({ branchId: raw.branchId, name: raw.name.trim(), displayOrder: raw.displayOrder, description, printerName });

    obs.subscribe({
      next: () => {
        this.notify.success(this.isEdit() ? 'Station updated.' : 'Station created.');
        this.router.navigate(['/restaurant/kitchen-stations']);
      },
      error: err => {
        this.saving.set(false);
        if (!applyServerErrors(this.form, err)) this.notify.error(userMessage(err));
      }
    });
  }
}
