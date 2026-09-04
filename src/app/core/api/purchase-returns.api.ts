import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  PurchaseReturnDto,
  PurchaseReturnListItemDto,
  RecordPurchaseReturnRequest
} from '../models';

@Injectable({ providedIn: 'root' })
export class PurchaseReturnsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/purchase-returns`;

  list(opts: { branchId?: string; supplierId?: string; from?: string; to?: string } = {})
    : Observable<PurchaseReturnListItemDto[]> {
    let params = new HttpParams();
    if (opts.branchId) params = params.set('branchId', opts.branchId);
    if (opts.supplierId) params = params.set('supplierId', opts.supplierId);
    if (opts.from) params = params.set('from', opts.from);
    if (opts.to) params = params.set('to', opts.to);
    return this.http.get<PurchaseReturnListItemDto[]>(this.base, { params });
  }

  get(id: string): Observable<PurchaseReturnDto> {
    return this.http.get<PurchaseReturnDto>(`${this.base}/${id}`);
  }

  record(request: RecordPurchaseReturnRequest): Observable<PurchaseReturnDto> {
    return this.http.post<PurchaseReturnDto>(this.base, request);
  }
}
