import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ContactPaymentDto,
  CustomerBalanceRowDto,
  CustomerReceivableDto,
  RecordCustomerReceiptRequest,
  RecordSupplierPaymentRequest,
  SupplierBalanceRowDto,
  SupplierPayableDto,
  SupplierStatementDto
} from '../models';

/**
 * Paying a supplier / collecting from a customer as one action against the contact,
 * instead of opening each bill in turn.
 */
@Injectable({ providedIn: 'root' })
export class PaymentsApi {
  private readonly http = inject(HttpClient);
  private readonly supplierBase = `${environment.apiBaseUrl}/supplier-payments`;
  private readonly customerBase = `${environment.apiBaseUrl}/customer-payments`;

  // ---- suppliers (money out) ----
  supplierBalances(onlyWithBalance = true): Observable<SupplierBalanceRowDto[]> {
    const params = new HttpParams().set('onlyWithBalance', onlyWithBalance);
    return this.http.get<SupplierBalanceRowDto[]>(`${this.supplierBase}/balances`, { params });
  }

  supplierPayable(supplierId: string): Observable<SupplierPayableDto> {
    return this.http.get<SupplierPayableDto>(`${this.supplierBase}/payable/${supplierId}`);
  }

  supplierStatement(supplierId: string): Observable<SupplierStatementDto> {
    return this.http.get<SupplierStatementDto>(`${this.supplierBase}/statement/${supplierId}`);
  }

  supplierHistory(contactId?: string): Observable<ContactPaymentDto[]> {
    let params = new HttpParams();
    if (contactId) params = params.set('contactId', contactId);
    return this.http.get<ContactPaymentDto[]>(this.supplierBase, { params });
  }

  paySupplier(body: RecordSupplierPaymentRequest): Observable<ContactPaymentDto> {
    return this.http.post<ContactPaymentDto>(this.supplierBase, body);
  }

  // ---- customers (money in) ----
  customerBalances(onlyWithBalance = true): Observable<CustomerBalanceRowDto[]> {
    const params = new HttpParams().set('onlyWithBalance', onlyWithBalance);
    return this.http.get<CustomerBalanceRowDto[]>(`${this.customerBase}/balances`, { params });
  }

  customerReceivable(customerId: string): Observable<CustomerReceivableDto> {
    return this.http.get<CustomerReceivableDto>(`${this.customerBase}/receivable/${customerId}`);
  }

  customerHistory(contactId?: string): Observable<ContactPaymentDto[]> {
    let params = new HttpParams();
    if (contactId) params = params.set('contactId', contactId);
    return this.http.get<ContactPaymentDto[]>(this.customerBase, { params });
  }

  receiveFromCustomer(body: RecordCustomerReceiptRequest): Observable<ContactPaymentDto> {
    return this.http.post<ContactPaymentDto>(this.customerBase, body);
  }
}
