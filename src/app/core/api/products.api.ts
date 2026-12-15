import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  CreateProductRequest,
  ProductBarcodeDto,
  ProductDto,
  SetProductBarcodesRequest,
  UpdateProductRequest
} from '../models';

@Injectable({ providedIn: 'root' })
export class ProductsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiBaseUrl}/products`;

  list(opts: {
    categoryId?: string;
    search?: string;
    includeInactive?: boolean;
    /** Ask for prices resolved at this branch — price rules are branch-scoped. */
    branchId?: string;
    /** ...and this order type (dine-in 0, takeaway 1, delivery 2): a rule can price them apart. */
    orderType?: number;
  } = {}): Observable<ProductDto[]> {
    let params = new HttpParams().set('includeInactive', opts.includeInactive ?? false);
    if (opts.categoryId) params = params.set('categoryId', opts.categoryId);
    if (opts.search) params = params.set('search', opts.search);
    if (opts.branchId) params = params.set('branchId', opts.branchId);
    if (opts.orderType !== undefined) params = params.set('orderType', opts.orderType);
    return this.http.get<ProductDto[]>(this.base, { params });
  }

  get(id: string): Observable<ProductDto> {
    return this.http.get<ProductDto>(`${this.base}/${id}`);
  }

  create(body: CreateProductRequest): Observable<ProductDto> {
    return this.http.post<ProductDto>(this.base, body);
  }

  update(body: UpdateProductRequest): Observable<ProductDto> {
    return this.http.put<ProductDto>(`${this.base}/${body.id}`, body);
  }

  /**
   * Reprice without reposting the whole product. Used by the recipe screen, which knows
   * the dish's cost from its ingredients.
   */
  setPrice(id: string, body: { basePriceAmount: number; costPriceAmount?: number | null }): Observable<void> {
    return this.http.put<void>(`${this.base}/${id}/price`, body);
  }

  deactivate(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }

  setAvailability(id: string, isAvailable: boolean): Observable<void> {
    return this.http.put<void>(`${this.base}/${id}/availability`, { isAvailable });
  }

  uploadImage(id: string, file: File): Observable<{ imageUrl: string }> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<{ imageUrl: string }>(`${this.base}/${id}/image`, form);
  }

  setBarcodes(id: string, body: SetProductBarcodesRequest): Observable<ProductBarcodeDto[]> {
    return this.http.put<ProductBarcodeDto[]>(`${this.base}/${id}/barcodes`, body);
  }

  // POS scan resolver. Returns null on 404 so the caller can fall back to a
  // normal name/SKU search without a try/catch on the subscription path.
  getByBarcode(code: string): Observable<ProductDto | null> {
    return new Observable<ProductDto | null>(sub => {
      const params = new HttpParams().set('code', code);
      const inner = this.http.get<ProductDto>(`${this.base}/by-barcode`, { params }).subscribe({
        next: v => { sub.next(v); sub.complete(); },
        error: err => {
          if (err?.status === 404) { sub.next(null); sub.complete(); }
          else sub.error(err);
        }
      });
      return () => inner.unsubscribe();
    });
  }
}
