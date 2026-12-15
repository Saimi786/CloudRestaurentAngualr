import { Injectable, signal } from '@angular/core';
import { KotDto, KotSlipDto } from '../models';

/** One printed line. size: 0 normal, 1 tall, 2 tall and wide. */
export interface AgentLine {
  text?: string;
  bold?: boolean;
  size?: 0 | 1 | 2;
  align?: 'left' | 'center' | 'right';
  rule?: boolean;
}

const AGENT = 'http://127.0.0.1:17777';

/**
 * Talks to the print agent — a small program on the till's PC that can do the one thing
 * a web page cannot: send a slip to a particular printer without asking. When it is
 * running, kitchen slips go straight to the kitchen's printer; when it isn't, the till
 * falls back to the browser's own print window.
 */
@Injectable({ providedIn: 'root' })
export class PrintAgentService {
  private readonly _printers = signal<string[] | null>(null);
  /** Printers Windows knows about on this PC; null while the agent can't be reached. */
  readonly printers = this._printers.asReadonly();
  available(): boolean { return this._printers() !== null; }

  constructor() {
    void this.refresh();
    setInterval(() => void this.refresh(), 30_000);
  }

  async refresh(): Promise<void> {
    try {
      const res = await fetch(`${AGENT}/status`, { cache: 'no-store' });
      const body = await res.json() as { printers?: string[] };
      this._printers.set(res.ok ? body.printers ?? [] : null);
    } catch {
      this._printers.set(null);
    }
  }

  /** Resolves when the slip is with the printer; rejects with a message fit to show. */
  async print(printer: string, lines: AgentLine[]): Promise<void> {
    let res: Response;
    try {
      res = await fetch(`${AGENT}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printer, lines })
      });
    } catch {
      this._printers.set(null);
      throw new Error('The print agent on this PC is not running.');
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null) as { detail?: string } | null;
      throw new Error(body?.detail ?? `The printer "${printer}" refused the slip.`);
    }
  }

  /** A kitchen slip laid out for an 80mm thermal printer. */
  kotLines(kot: KotDto, slip: KotSlipDto): AgentLine[] {
    const qty = (n: number) => Number.isInteger(n) ? String(n) : n.toFixed(2);
    const type = ({ DineIn: 'DINE IN', Takeaway: 'TAKEAWAY', Delivery: 'DELIVERY' } as Record<string, string>)[kot.typeName]
      ?? kot.typeName.toUpperCase();
    const when = new Date(kot.printedAt).toLocaleString([], { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });

    const out: AgentLine[] = [{ text: slip.name.toUpperCase(), bold: true, size: 2, align: 'center' }];
    if (kot.isReprint) out.push({ text: '** REPRINT **', bold: true, align: 'center' });
    out.push({ text: kot.tableCode ? `${type} - TABLE ${kot.tableCode}` : type, bold: true, size: 1, align: 'center' });
    out.push({ text: `${kot.orderNumber ?? 'New order'}   ${when}` });
    if (kot.serviceStaffName) out.push({ text: `Server: ${kot.serviceStaffName}` });
    if (kot.customerName) out.push({ text: `Customer: ${kot.customerName}` });
    out.push({ rule: true });
    for (const l of slip.lines) {
      out.push({
        text: l.quantity < 0 ? `CANCEL ${qty(-l.quantity)} x ${l.productName}` : `${qty(l.quantity)} x ${l.productName}`,
        bold: true, size: 1
      });
      for (const m of l.modifiers) out.push({ text: `   + ${m}` });
      if (l.notes) out.push({ text: `   ** ${l.notes}`, bold: true });
    }
    out.push({ rule: true });
    if (kot.orderNotes) out.push({ text: kot.orderNotes, bold: true });
    out.push({ text: `${slip.lines.length} item${slip.lines.length === 1 ? '' : 's'}`, align: 'right' });
    return out;
  }
}
