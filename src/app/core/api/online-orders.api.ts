import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  GuestOrderRequest, OnlineOrderReceiptDto, OnlineOrderRequestDto, PublicMenuDto
} from '../models';

/** Staff side of guest ordering. */
@Injectable({ providedIn: 'root' })
export class OnlineOrdersApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/online-orders`;

  list(branchId: string, pendingOnly = true): Observable<OnlineOrderRequestDto[]> {
    return this.http.get<OnlineOrderRequestDto[]>(this.base, { params: { branchId, pendingOnly } });
  }
  accept(id: string): Observable<OnlineOrderRequestDto> {
    return this.http.post<OnlineOrderRequestDto>(`${this.base}/${id}/accept`, {});
  }
  reject(id: string, reason: string | null): Observable<OnlineOrderRequestDto> {
    return this.http.post<OnlineOrderRequestDto>(`${this.base}/${id}/reject`, { reason });
  }
  settings(): Observable<{ enabled: boolean }> {
    return this.http.get<{ enabled: boolean }>(`${this.base}/settings`);
  }
  setEnabled(enabled: boolean): Observable<{ enabled: boolean }> {
    return this.http.put<{ enabled: boolean }>(`${this.base}/settings`, { enabled });
  }
}

/** What a guest's phone talks to. No sign-in. */
@Injectable({ providedIn: 'root' })
export class PublicMenuApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/public/menu`;

  menu(branchId: string, table: string | null): Observable<PublicMenuDto> {
    const params: Record<string, string> = {};
    if (table) params['table'] = table;
    return this.http.get<PublicMenuDto>(`${this.base}/${branchId}`, { params });
  }
  order(branchId: string, body: GuestOrderRequest): Observable<OnlineOrderReceiptDto> {
    return this.http.post<OnlineOrderReceiptDto>(`${this.base}/${branchId}/orders`, body);
  }
  status(branchId: string, id: string): Observable<OnlineOrderReceiptDto> {
    return this.http.get<OnlineOrderReceiptDto>(`${this.base}/${branchId}/orders/${id}`);
  }
}
