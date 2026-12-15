import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, signal } from '@angular/core';
import { environment } from '../../../environments/environment';

/**
 * True when a failure means "the server could not be reached" rather than "the server
 * said no". Status 0 is no network at all; 502–504 is a proxy standing in front of an
 * API that is down — for the till those are the same thing.
 */
export function isUnreachable(err: unknown): boolean {
  return err instanceof HttpErrorResponse && [0, 502, 503, 504].includes(err.status);
}

/**
 * Whether the API can be reached right now. The browser's own online flag only knows
 * about the network card, so this also listens to what real requests report, and while
 * offline it knocks on the API every few seconds to notice the moment it is back.
 */
@Injectable({ providedIn: 'root' })
export class ConnectivityService {
  private readonly _online = signal(navigator.onLine);
  readonly online = this._online.asReadonly();
  private probe: ReturnType<typeof setInterval> | null = null;

  constructor() {
    window.addEventListener('offline', () => this.reportFailure());
    window.addEventListener('online', () => void this.check());
    if (!navigator.onLine) this.startProbing();
  }

  /** A request just failed to reach the server. */
  reportFailure(): void {
    this._online.set(false);
    this.startProbing();
  }

  /** A request just got an answer from the server. */
  reportSuccess(): void {
    if (!this._online()) this._online.set(true);
    if (this.probe) { clearInterval(this.probe); this.probe = null; }
  }

  private startProbing(): void {
    if (this.probe) return;
    this.probe = setInterval(() => void this.check(), 8000);
  }

  private async check(): Promise<void> {
    try {
      const res = await fetch(`${environment.apiBaseUrl}/ping`, { cache: 'no-store' });
      if ([502, 503, 504].includes(res.status)) this.reportFailure();
      else this.reportSuccess();
    } catch {
      this.reportFailure();
    }
  }
}
