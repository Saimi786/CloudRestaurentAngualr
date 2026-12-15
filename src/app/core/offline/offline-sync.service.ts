import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { userMessage } from '../errors/problem-details.helper';
import { ConnectivityService, isUnreachable } from './connectivity.service';
import { LocalOrdersService, LocalSale } from './local-orders.service';

interface OfflineSaleResult {
  orderId: string;
  orderNumber: string | null;
  needsReview: boolean;
  message: string | null;
}

/**
 * Sends sales rung up offline to the server, oldest first, whenever it can be reached.
 * Each sale goes with its own id, which the server remembers — so a send that was cut
 * off half-way can simply be sent again.
 */
@Injectable({ providedIn: 'root' })
export class OfflineSyncService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly local = inject(LocalOrdersService);

  readonly syncing = signal(false);

  constructor() {
    // The moment the server is back, or a sale is finished while it is reachable, or
    // someone signs in with sales waiting: send.
    effect(() => {
      const online = this.connectivity.online();
      const waiting = this.local.waiting();
      const signedIn = this.auth.isAuthenticated();
      if (online && waiting > 0 && signedIn) untracked(() => void this.syncAll());
    });
    // A sale that failed for a passing reason gets another go without anyone asking.
    setInterval(() => {
      if (this.connectivity.online() && this.local.waiting() > 0 && this.auth.isAuthenticated()) void this.syncAll();
    }, 60_000);
  }

  /** Put a refused sale back in the queue and try again. */
  retry(id: string): void {
    this.local.mark(id, { state: 'closed', message: null });
    void this.syncAll();
  }

  async syncAll(): Promise<void> {
    if (this.syncing()) return;
    await this.local.ready;
    const me = this.auth.user()?.userId;
    if (!me) return;

    this.syncing.set(true);
    try {
      // Only the signed-in person's own sales: the cash belongs in their drawer, and the
      // server would put it in whoever sent it.
      const mine = this.local.sales().filter(s => s.state === 'closed' && s.userId === me);
      for (const sale of mine) {
        if (!(await this.send(sale))) break;
      }
    } finally {
      this.syncing.set(false);
    }
  }

  /** Returns false when the server stopped answering, so the rest should wait. */
  private async send(sale: LocalSale): Promise<boolean> {
    const o = sale.order;
    try {
      const res = await firstValueFrom(this.http.post<OfflineSaleResult>(
        `${environment.apiBaseUrl}/orders/offline-sync`, {
          clientSaleId: sale.id,
          branchId: o.branchId,
          type: o.type,
          tableId: o.tableId,
          customerId: o.customerId,
          notes: o.notes,
          soldAt: o.closedAt ?? o.openedAt,
          lines: o.lines.map(l => ({
            productId: l.productId, quantity: l.quantity, unitPrice: l.unitPriceAmount,
            notes: l.notes, modifierIds: l.modifiers.map(m => m.modifierId)
          })),
          payments: o.payments.map(p => ({ method: p.method, amount: p.amount, reference: p.reference })),
          completed: true
        }));
      this.local.mark(sale.id, {
        state: res.needsReview ? 'review' : 'synced',
        message: res.message,
        serverOrderNumber: res.orderNumber,
        syncedAt: new Date().toISOString()
      });
      return true;
    } catch (err) {
      if (isUnreachable(err)) return false;
      // Signed out mid-send: the sale stays queued for the next sign-in.
      if (err instanceof HttpErrorResponse && err.status === 401) return false;
      this.local.mark(sale.id, { state: 'rejected', message: userMessage(err) });
      return true;
    }
  }
}
