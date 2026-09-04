import { Component, ElementRef, HostListener, inject, input, signal } from '@angular/core';

/**
 * The "Actions ▾" menu that hangs off a table row.
 *
 * Positioned against the viewport rather than the trigger's offset parent: a row lives
 * inside <c>.data-table</c> (overflow:hidden, for its rounded corners) and often a
 * <c>.table-scroll</c> wrapper too, and an absolutely positioned panel is clipped by
 * either of them. Content is projected, so each list decides its own items:
 *
 * <app-row-menu>
 *   <a class="menu-item" [routerLink]="…">Edit</a>
 *   <button class="menu-item danger" (click)="…">Deactivate</button>
 * </app-row-menu>
 */
@Component({
  selector: 'app-row-menu',
  standalone: true,
  template: `
    <div class="menu-wrap">
      <button type="button" class="btn btn-sm" (click)="toggle($event)"
              [attr.aria-expanded]="open()">
        {{ label() }} ▾
      </button>

      @if (open() && pos(); as p) {
        <div class="menu" [style.top.px]="p.top" [style.left.px]="p.left"
             role="menu" (click)="close()">
          <ng-content />
        </div>
      }
    </div>
  `,
  styles: [`
    .menu-wrap { display: inline-block; }

    .menu {
      position: fixed; z-index: 200;
      transform: translateX(-100%);
      min-width: 190px;
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-md, 0 12px 28px rgba(15, 23, 42, 0.16));
      padding: 0.25rem;
      text-align: left;
    }

    /* Styled here so every list's items look the same without repeating the rules. */
    ::ng-deep .menu .menu-item {
      display: flex; align-items: center; gap: 0.5rem;
      width: 100%;
      padding: 0.45rem 0.6rem;
      border: none; background: none; cursor: pointer;
      font: inherit; font-size: 0.85rem; color: var(--c-text);
      text-decoration: none; text-align: left;
      border-radius: var(--radius-sm);
    }
    ::ng-deep .menu .menu-item:hover { background: var(--c-surface-alt); }
    ::ng-deep .menu .menu-item.strong { font-weight: 650; color: var(--c-primary-active); }
    ::ng-deep .menu .menu-item.danger { color: var(--c-danger); }
    ::ng-deep .menu .menu-item.danger:hover { background: var(--c-danger-soft); }
    ::ng-deep .menu .menu-sep { height: 1px; background: var(--c-divider); margin: 0.25rem 0; }
  `]
})
export class RowMenuComponent {
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly label = input('Actions');
  /** Rough panel height, used only to decide whether to flip above the trigger. */
  readonly estimatedHeight = input(250);

  protected readonly open = signal(false);
  protected readonly pos = signal<{ top: number; left: number } | null>(null);

  protected toggle(event: Event): void {
    // Keep this click from reaching the document handler that closes the menu.
    event.stopPropagation();
    if (this.open()) { this.close(); return; }

    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const h = this.estimatedHeight();
    // Flip above when the panel wouldn't fit below — rows near the bottom of a long
    // list would otherwise open off-screen.
    const top = rect.bottom + h > window.innerHeight
      ? Math.max(8, rect.top - h)
      : rect.bottom + 4;

    this.pos.set({ top, left: rect.right });
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
    this.pos.set(null);
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(e: Event): void {
    if (!this.host.nativeElement.contains(e.target as Node)) this.close();
  }

  // A viewport-anchored panel doesn't travel with its row, so it must not outlive a scroll.
  @HostListener('document:scroll')
  @HostListener('window:resize')
  protected onViewportChange(): void { this.close(); }

  @HostListener('document:keydown.escape')
  protected onEscape(): void { this.close(); }
}
