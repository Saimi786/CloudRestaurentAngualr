import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DeliveryDto, ServiceStaffDto } from '../models';

@Injectable({ providedIn: 'root' })
export class DeliveriesApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/deliveries`;

  /** The dispatch board for a branch. */
  list(branchId: string, activeOnly = true): Observable<DeliveryDto[]> {
    return this.http.get<DeliveryDto[]>(this.base, { params: { branchId, activeOnly } });
  }

  /** The signed-in rider's own run. */
  mine(activeOnly = true): Observable<DeliveryDto[]> {
    return this.http.get<DeliveryDto[]>(`${this.base}/mine`, { params: { activeOnly } });
  }

  riders(branchId: string): Observable<ServiceStaffDto[]> {
    return this.http.get<ServiceStaffDto[]>(`${this.base}/riders`, { params: { branchId } });
  }

  assign(id: string, riderId: string | null): Observable<DeliveryDto> {
    return this.http.post<DeliveryDto>(`${this.base}/${id}/assign`, { riderId });
  }

  pickUp(id: string): Observable<DeliveryDto> { return this.http.post<DeliveryDto>(`${this.base}/${id}/pick-up`, {}); }
  delivered(id: string): Observable<DeliveryDto> { return this.http.post<DeliveryDto>(`${this.base}/${id}/delivered`, {}); }
  failed(id: string, reason: string | null): Observable<DeliveryDto> {
    return this.http.post<DeliveryDto>(`${this.base}/${id}/failed`, { reason });
  }
  /** The rider handed the money in: record it and close the sale. 0 = cash. */
  settle(id: string, method = 0): Observable<DeliveryDto> {
    return this.http.post<DeliveryDto>(`${this.base}/${id}/settle`, { method });
  }
  retry(id: string): Observable<DeliveryDto> { return this.http.post<DeliveryDto>(`${this.base}/${id}/retry`, {}); }
}
