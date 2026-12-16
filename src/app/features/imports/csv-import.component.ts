import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ImportResultDto, ImportsApi } from '../../core/api/imports.api';
import { userMessage } from '../../core/errors/problem-details.helper';
import { NotificationService } from '../../core/notifications/notification.service';

type ImportType = 'products' | 'customers' | 'suppliers';

interface ImportSpec {
  key: ImportType;
  label: string;
  requiredColumns: string[];
  optionalColumns: string[];
  example: string;
  /** The screen that lists what was imported. */
  listLink: string;
}

@Component({
  selector: 'app-csv-import',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>Import from Excel / CSV</h1>
        <p class="muted">Bulk-import products, customers, or suppliers. Errors are reported per row — fix and re-upload.</p>
      </div>
      <div class="actions">
        <a class="btn" [routerLink]="active().listLink">Back to {{ active().label.toLowerCase() }}</a>
      </div>
    </div>

    <div class="panel">
      <div class="form-row" style="align-items:flex-end;">
        <div class="field" style="flex:1;">
          <label>What are you importing?</label>
          <select (change)="select($any($event.target).value)">
            @for (s of specs; track s.key) {
              <option [value]="s.key" [selected]="s.key === active().key">{{ s.label }}</option>
            }
          </select>
        </div>
        <div class="field" style="flex:2;">
          <label>CSV File</label>
          <input #fileInput type="file" accept=".csv,text/csv,text/plain"
                 (change)="onFile($event)" [disabled]="busy()" />
        </div>
        <button class="btn btn-primary" (click)="upload()" [disabled]="!file() || busy()">
          {{ busy() ? 'Uploading…' : 'Import' }}
        </button>
      </div>

      @if (active().key === 'products') {
        <label class="small" style="display:flex;align-items:center;gap:0.4rem;margin-top:0.6rem;">
          <input type="checkbox" [checked]="createMissing()"
                 (change)="createMissing.set($any($event.target).checked)" />
          Create categories and brands that don't exist yet
        </label>
      }

      <div class="small" style="margin:0.8rem 0;">
        <button type="button" class="btn btn-sm" (click)="downloadTemplate()">⬇ Download template</button>
        <span class="muted"> Open it in Excel, replace the sample rows with yours, then File → Save As → <strong>CSV UTF-8</strong>.</span>
      </div>

      <div class="muted small" style="margin-top:0.4rem;">
        <strong>Required columns:</strong> {{ active().requiredColumns.join(', ') }}<br />
        <strong>Optional columns:</strong> {{ active().optionalColumns.join(', ') }}
      </div>

      <details style="margin-top:0.8rem;">
        <summary class="muted small">Show example CSV</summary>
        <pre class="csv-example">{{ active().example }}</pre>
      </details>
    </div>

    @if (result(); as r) {
      <div class="panel" style="margin-top:1.5rem;">
        <h2>Result</h2>
        <div class="result-summary">
          <div class="stat">
            <div class="stat-num">{{ r.totalRows }}</div>
            <div class="stat-label">total</div>
          </div>
          <div class="stat ok">
            <div class="stat-num">{{ r.importedRows }}</div>
            <div class="stat-label">imported</div>
          </div>
          <div class="stat err" [class.zero]="r.skippedRows === 0">
            <div class="stat-num">{{ r.skippedRows }}</div>
            <div class="stat-label">skipped</div>
          </div>
        </div>

        @if (r.errors.length > 0) {
          <h3 style="margin-top:1rem;">Errors</h3>
          <table class="data-table">
            <thead>
              <tr><th>Row</th><th>Field</th><th>Message</th></tr>
            </thead>
            <tbody>
              @for (e of r.errors; track e.row + e.field) {
                <tr>
                  <td class="mono">{{ e.row }}</td>
                  <td class="mono">{{ e.field }}</td>
                  <td>{{ e.message }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>
    }
  `,
  styles: [`
    select, input[type=file] { padding:0.4rem 0.6rem; border:1px solid #d1d5db; border-radius:6px; font-size:0.9rem; background:#fff; }
    .csv-example { background:#f3f4f6; padding:0.6rem; font-size:0.8rem; border-radius:6px; overflow:auto; }
    .result-summary { display:flex; gap:2rem; padding:0.6rem 0; }
    .stat { text-align:center; }
    .stat-num { font-size:2rem; font-weight:700; }
    .stat-label { font-size:0.8rem; color:#6b7280; text-transform:uppercase; letter-spacing:0.05em; }
    .stat.ok .stat-num { color:#059669; }
    .stat.err .stat-num { color:#dc2626; }
    .stat.err.zero .stat-num { color:#6b7280; }
    .mono { font-family: ui-monospace, monospace; font-size:0.85rem; }
    .small { font-size:0.85rem; }
  `]
})
export class CsvImportComponent {
  private readonly api = inject(ImportsApi);
  private readonly notify = inject(NotificationService);

  protected readonly specs: ImportSpec[] = [
    {
      key: 'products',
      label: 'Products',
      listLink: '/catalog/products',
      requiredColumns: ['Name', 'Category', 'Unit (a unit code, e.g. PCS, KG, LTR)', 'SalePrice'],
      optionalColumns: ['SKU', 'Brand', 'CostPrice', 'Barcode', 'TrackStock (yes / no)', 'Description'],
      example:
        'Name,Category,Unit,SalePrice,SKU,Brand,CostPrice,Barcode,TrackStock,Description\n' +
        'Cheese Burger,Burgers,PCS,850,BUR-002,,420,,no,Quarter pound with cheddar\n' +
        'Cola 500ml,Drinks,PCS,120,DRK-001,,80,SAMPLE-0001,yes,'
    },
    {
      key: 'customers',
      label: 'Customers',
      listLink: '/customers',
      requiredColumns: ['FullName'],
      optionalColumns: ['Phone', 'Email', 'CustomerGroup', 'OpeningBalance', 'Notes'],
      example:
        'FullName,Phone,Email,CustomerGroup,OpeningBalance,Notes\n' +
        'Ahmed Khan,0300-1234567,ahmed@example.com,,0,Walk-in regular\n' +
        'Sara Iqbal,0333-1122334,,,500,'
    },
    {
      key: 'suppliers',
      label: 'Suppliers',
      listLink: '/suppliers',
      requiredColumns: ['FullName', 'SupplierBusinessName'],
      optionalColumns: ['Phone', 'Email', 'TaxNumber', 'OpeningBalance', 'Notes'],
      example:
        'FullName,SupplierBusinessName,Phone,Email,TaxNumber,OpeningBalance,Notes\n' +
        'Imran Sheikh,Sheikh Foods Pvt Ltd,+92-21-3456789,supply@sheikh.com,NTN-1234,0,Primary meat supplier\n' +
        'Asma Trading,Asma Trading Co,,,NTN-5678,1500,'
    }
  ];

  protected readonly active = signal<ImportSpec>(this.specs[0]);
  protected readonly file = signal<File | null>(null);
  protected readonly busy = signal(false);
  protected readonly result = signal<ImportResultDto | null>(null);

  protected readonly createMissing = signal(true);
  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  constructor() {
    // Products and Customers link here with ?type=… so the right one is already chosen.
    const type = inject(ActivatedRoute).snapshot.queryParamMap.get('type');
    if (type) this.select(type);
  }

  protected downloadTemplate(): void {
    const spec = this.active();
    // The BOM makes Excel read the file as UTF-8, so Urdu names survive.
    const url = URL.createObjectURL(new Blob(['\uFEFF' + spec.example + '\n'], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${spec.key}-template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  select(key: string): void {
    const spec = this.specs.find(s => s.key === key);
    if (spec) {
      this.active.set(spec);
      this.result.set(null);
    }
  }

  onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.file.set(input.files?.[0] ?? null);
    this.result.set(null);
  }

  upload(): void {
    const f = this.file();
    if (!f) return;
    this.busy.set(true);
    const obs =
      this.active().key === 'products' ? this.api.importProducts(f, this.createMissing()) :
      this.active().key === 'customers' ? this.api.importCustomers(f) :
      this.api.importSuppliers(f);

    obs.subscribe({
      next: r => {
        this.busy.set(false);
        this.result.set(r);
        // Forget the file, so a second click can't send it again and a corrected copy
        // with the same name is picked up fresh.
        this.file.set(null);
        const input = this.fileInput()?.nativeElement;
        if (input) input.value = '';
        if (r.skippedRows === 0)
          this.notify.success(`Imported ${r.importedRows} rows.`);
        else
          this.notify.error(`${r.importedRows} imported, ${r.skippedRows} skipped — see errors below.`);
      },
      error: err => {
        this.busy.set(false);
        this.notify.error(userMessage(err));
      }
    });
  }
}
