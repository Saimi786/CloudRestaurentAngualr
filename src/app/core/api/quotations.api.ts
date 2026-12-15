import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  OrderType,
  QuotationConversionDto,
  QuotationDto,
  QuotationStatus,
  QuotationSummaryDto,
  SaveQuotationRequest
} from '../models';

@Injectable({ providedIn: 'root' })
export class QuotationsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/quotations`;

  list(opts: { branchId?: string; status?: QuotationStatus; customerId?: string } = {}): Observable<QuotationSummaryDto[]> {
    let params = new HttpParams();
    if (opts.branchId) params = params.set('branchId', opts.branchId);
    if (opts.status !== undefined) params = params.set('status', opts.status);
    if (opts.customerId) params = params.set('customerId', opts.customerId);
    return this.http.get<QuotationSummaryDto[]>(this.base, { params });
  }

  get(id: string): Observable<QuotationDto> {
    return this.http.get<QuotationDto>(`${this.base}/${id}`);
  }

  create(branchId: string, body: SaveQuotationRequest): Observable<QuotationDto> {
    return this.http.post<QuotationDto>(this.base, { branchId, ...body });
  }

  update(id: string, body: SaveQuotationRequest): Observable<QuotationDto> {
    return this.http.put<QuotationDto>(`${this.base}/${id}`, body);
  }

  /** Turn the quotation into an open sale at the quoted prices. */
  convert(id: string, type: OrderType = OrderType.Takeaway): Observable<QuotationConversionDto> {
    return this.http.post<QuotationConversionDto>(`${this.base}/${id}/convert`, { type });
  }

  cancel(id: string): Observable<QuotationDto> {
    return this.http.post<QuotationDto>(`${this.base}/${id}/cancel`, {});
  }
}
