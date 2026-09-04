import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ActiveLocationService } from '../../core/active-location/active-location.service';
import { AuthService } from '../../core/auth/auth.service';
import { userMessage } from '../../core/errors/problem-details.helper';
import { NotificationService } from '../../core/notifications/notification.service';
import { VerticalService } from '../../core/vertical/vertical.service';
import { NotificationHostComponent } from '../../shared/notification-host/notification-host.component';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, FormsModule, NotificationHostComponent],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss'
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly location = inject(ActiveLocationService);
  /** Drives which vertical-specific sections appear in the sidebar. */
  protected readonly vertical = inject(VerticalService);
  private readonly notify = inject(NotificationService);
  protected readonly pickerOpen = signal(false);

  constructor() {
    // Which vertical this tenant is decides half the sidebar, so resolve it up front.
    this.vertical.ensureLoaded().subscribe();

    // Eagerly load available locations so the top-bar picker has data on first render.
    this.location.load().subscribe({
      error: err => this.notify.error(userMessage(err))
    });
  }

  logout(): void {
    this.location.clear();
    this.auth.logout();
  }

  /** Drop the support session and go back to the operator's own console session. */
  returnToPlatform(): void {
    this.location.clear();
    this.auth.endImpersonation();
  }

  togglePicker(): void { this.pickerOpen.update(v => !v); }

  pick(branchId: string): void {
    this.location.select(branchId);
    this.pickerOpen.set(false);
    const opt = this.location.current();
    if (opt) this.notify.success(`Switched to ${opt.tenantName} · ${opt.branchName}`);
  }

  initials(fullName: string): string {
    const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0][0].toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
}
