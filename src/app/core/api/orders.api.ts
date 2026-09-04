import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  AddOrderLineRequest, AddPaymentRequest, OpenOrderRequest, OrderDto, OrderStatus, OrderSummaryDto
} from '../models';

@Injectable({ providedIn: 'root' })
export class OrdersApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/orders`;

  list(opts: { branchId?: string; status?: OrderStatus; customerId?: string; limit?: number } = {}): Observable<OrderSummaryDto[]> {
    let params = new HttpParams();
    if (opts.branchId) params = params.set('branchId', opts.branchId);
    if (opts.status !== undefined) params = params.set('status', opts.status);
    if (opts.customerId) params = params.set('customerId', opts.customerId);
    if (opts.limit) params = params.set('limit', opts.limit);
    return this.http.get<OrderSummaryDto[]>(this.base, { params });
  }

  get(id: string): Observable<OrderDto> {
    return this.http.get<OrderDto>(`${this.base}/${id}`);
  }

  open(body: OpenOrderRequest): Observable<OrderDto> {
    return this.http.post<OrderDto>(this.base, body);
  }

  addLine(orderId: string, body: AddOrderLineRequest): Observable<OrderDto> {
    return this.http.post<OrderDto>(`${this.base}/${orderId}/lines`, body);
  }

  removeLine(orderId: string, lineId: string): Observable<OrderDto> {
    return this.http.delete<OrderDto>(`${this.base}/${orderId}/lines/${lineId}`);
  }

  /** Change a line's quantity in place, keeping its modifiers and any price override. */
  setLineQuantity(orderId: string, lineId: string, quantity: number): Observable<OrderDto> {
    return this.http.put<OrderDto>(`${this.base}/${orderId}/lines/${lineId}/quantity`, { quantity });
  }

  /** Attach a customer to an open ticket, or pass null to go back to a walk-in. */
  setCustomer(orderId: string, customerId: string | null): Observable<OrderDto> {
    return this.http.put<OrderDto>(`${this.base}/${orderId}/customer`, { customerId });
  }

  /** Empty the cart but keep the ticket open. */
  clearLines(orderId: string): Observable<OrderDto> {
    return this.http.delete<OrderDto>(`${this.base}/${orderId}/lines`);
  }

  addPayment(orderId: string, body: AddPaymentRequest): Observable<OrderDto> {
    return this.http.post<OrderDto>(`${this.base}/${orderId}/payments`, body);
  }

  setDiscount(orderId: string, discountAmount: number): Observable<OrderDto> {
    return this.http.post<OrderDto>(`${this.base}/${orderId}/discount`, { discountAmount });
  }

  overrideLinePrice(orderId: string, lineId: string, unitPrice: number): Observable<OrderDto> {
    return this.http.put<OrderDto>(`${this.base}/${orderId}/lines/${lineId}/price`, { unitPrice });
  }

  redeemPoints(orderId: string, points: number): Observable<OrderDto> {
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
    const params = onCredit ? new HttpParams().set('onCredit', true) : undefined;
    return this.http.post<OrderDto>(`${this.base}/${orderId}/close`, {}, { params });
  }

  voidOrder(orderId: string): Observable<OrderDto> {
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
