import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  KotDto,
  AddOrderLineRequest, AddPaymentRequest, OpenOrderRequest, OrderDto, OrderStatus, OrderSummaryDto,
  ServiceStaffDto, SetDeliveryRequest
} from '../models';
import { ConnectivityService, isUnreachable } from '../offline/connectivity.service';
import { LocalOrdersService } from '../offline/local-orders.service';

@Injectable({ providedIn: 'root' })
export class OrdersApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/orders`;
  // A ticket started without a connection lives on the device until it is finished and
  // sent. Every call about such a ticket goes to the device, online or not, so one
  // ticket is never half here and half on the server.
  private readonly local = inject(LocalOrdersService);
  private readonly connectivity = inject(ConnectivityService);

  list(opts: { branchId?: string; status?: OrderStatus; customerId?: string; limit?: number } = {}): Observable<OrderSummaryDto[]> {
    let params = new HttpParams();
    if (opts.branchId) params = params.set('branchId', opts.branchId);
    if (opts.status !== undefined) params = params.set('status', opts.status);
    if (opts.customerId) params = params.set('customerId', opts.customerId);
    if (opts.limit) params = params.set('limit', opts.limit);
    return this.http.get<OrderSummaryDto[]>(this.base, { params });
  }

  get(id: string): Observable<OrderDto> {
    // Wait for the device's sales to be read back: a receipt opens in a new window and
    // asks before they are.
    return from(this.local.ready).pipe(switchMap(() => this.local.owns(id)
      ? this.local.get(id)
      : this.http.get<OrderDto>(`${this.base}/${id}`)));
  }

  open(body: OpenOrderRequest): Observable<OrderDto> {
    if (!this.connectivity.online()) return this.local.open(body);
    // Believed online but the request never arrived: ring it up here instead of failing.
    return this.http.post<OrderDto>(this.base, body).pipe(
      catchError(err => isUnreachable(err) ? this.local.open(body) : throwError(() => err)));
  }

  addLine(orderId: string, body: AddOrderLineRequest): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.addLine(orderId, body);
    return this.http.post<OrderDto>(`${this.base}/${orderId}/lines`, body);
  }

  removeLine(orderId: string, lineId: string): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.removeLine(orderId, lineId);
    return this.http.delete<OrderDto>(`${this.base}/${orderId}/lines/${lineId}`);
  }

  /** Change a line's quantity in place, keeping its modifiers and any price override. */
  setLineQuantity(orderId: string, lineId: string, quantity: number): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.setLineQuantity(orderId, lineId, quantity);
    return this.http.put<OrderDto>(`${this.base}/${orderId}/lines/${lineId}/quantity`, { quantity });
  }

  /** Attach a customer to an open ticket, or pass null to go back to a walk-in. */
  setCustomer(orderId: string, customerId: string | null): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.notOffline('Attaching a customer');
    return this.http.put<OrderDto>(`${this.base}/${orderId}/customer`, { customerId });
  }

  /** Empty the cart but keep the ticket open. */
  clearLines(orderId: string): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.clearLines(orderId);
    return this.http.delete<OrderDto>(`${this.base}/${orderId}/lines`);
  }

  addPayment(orderId: string, body: AddPaymentRequest): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.addPayment(orderId, body);
    return this.http.post<OrderDto>(`${this.base}/${orderId}/payments`, body);
  }

  setDiscount(orderId: string, discountAmount: number): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.notOffline('A discount');
    return this.http.post<OrderDto>(`${this.base}/${orderId}/discount`, { discountAmount });
  }

  overrideLinePrice(orderId: string, lineId: string, unitPrice: number): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.overrideLinePrice(orderId, lineId, unitPrice);
    return this.http.put<OrderDto>(`${this.base}/${orderId}/lines/${lineId}/price`, { unitPrice });
  }

  redeemPoints(orderId: string, points: number): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.notOffline('Redeeming points');
    return this.http.post<OrderDto>(`${this.base}/${orderId}/redeem-points`, { points });
  }

  redeemPreview(orderId: string): Observable<RewardRedemptionPreviewDto> {
    return this.http.get<RewardRedemptionPreviewDto>(`${this.base}/${orderId}/redeem-preview`);
  }

  /**
   * Finalise the ticket. `onCredit` closes it with money still owing, charged to the
   * customer's account instead of collected now.
   */
  close(orderId: string, onCredit = false): Observable<OrderDto> {
    if (this.local.owns(orderId)) {
      return onCredit ? this.local.notOffline('Selling on account') : this.local.close(orderId);
    }
    const params = onCredit ? new HttpParams().set('onCredit', true) : undefined;
    return this.http.post<OrderDto>(`${this.base}/${orderId}/close`, {}, { params });
  }

  /** Set the ticket aside at the till, with an optional note to find it by. */
  hold(orderId: string, note: string | null): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.notOffline('Holding');
    return this.http.post<OrderDto>(`${this.base}/${orderId}/hold`, { note });
  }

  /** Bring a held ticket back onto the till; clears the hold and its note. */
  resume(orderId: string): Observable<OrderDto> {
    return this.http.post<OrderDto>(`${this.base}/${orderId}/resume`, {});
  }

  /** Staff who can be recorded as having served an order at this branch. */
  serviceStaff(branchId: string): Observable<ServiceStaffDto[]> {
    return this.http.get<ServiceStaffDto[]>(`${this.base}/service-staff`, { params: { branchId } });
  }

  /** Record who served an open order, or pass null to clear it. */
  setServiceStaff(orderId: string, userId: string | null): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.notOffline('Choosing the server');
    return this.http.put<OrderDto>(`${this.base}/${orderId}/service-staff`, { userId });
  }

  /** Record or correct where a delivery order is going. */
  setDelivery(orderId: string, body: SetDeliveryRequest): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.notOffline('A delivery address');
    return this.http.put<OrderDto>(`${this.base}/${orderId}/delivery`, body);
  }

  /**
   * Send to kitchen: what the kitchen hasn't been told yet, as slips to print, marked as
   * sent. With `reprint` the whole order comes back and nothing is marked.
   */
  kot(orderId: string, reprint = false): Observable<KotDto> {
    if (this.local.owns(orderId)) return this.local.kot(orderId, reprint);
    return this.http.post<KotDto>(`${this.base}/${orderId}/kot`, {}, { params: { reprint } });
  }

  voidOrder(orderId: string): Observable<OrderDto> {
    if (this.local.owns(orderId)) return this.local.voidOrder(orderId);
    return this.http.post<OrderDto>(`${this.base}/${orderId}/void`, {});
  }
}

export interface RewardRedemptionPreviewDto {
  enabled: boolean;
  name: string;
  customerBalance: number;
  maxRedeemable: number;
  redeemValuePerPoint: number;
  maxRedemptionAmount: number;
  minRedeemPoints: number | null;
  minOrderForRedeem: number | null;
  orderEligible: boolean;
  ineligibleReason: string | null;
}
