import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ReservationDto, SaveReservationRequest } from '../models';

@Injectable({ providedIn: 'root' })
export class ReservationsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/reservations`;

  /** Bookings at a branch starting in [from, to), earliest first. */
  list(branchId: string, from: string, to: string): Observable<ReservationDto[]> {
    return this.http.get<ReservationDto[]>(this.base, { params: { branchId, from, to } });
  }

  create(branchId: string, body: SaveReservationRequest): Observable<ReservationDto> {
    return this.http.post<ReservationDto>(this.base, { branchId, ...body });
  }

  update(id: string, body: SaveReservationRequest): Observable<ReservationDto> {
    return this.http.put<ReservationDto>(`${this.base}/${id}`, body);
  }

  seat(id: string): Observable<ReservationDto> { return this.act(id, 'seat'); }
  complete(id: string): Observable<ReservationDto> { return this.act(id, 'complete'); }
  cancel(id: string): Observable<ReservationDto> { return this.act(id, 'cancel'); }
  noShow(id: string): Observable<ReservationDto> { return this.act(id, 'no-show'); }

  private act(id: string, action: string): Observable<ReservationDto> {
    return this.http.post<ReservationDto>(`${this.base}/${id}/${action}`, {});
  }
}
