import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { finalize, map, switchMap } from 'rxjs/operators';
import {
  AdminApiService,
  AdminSubscriptionDto,
  AdminUserDto,
} from '../../../infrastructure/admin-api.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

@Component({
  selector: 'app-admin-subscriptions',
  imports: [RouterLink, FormsModule],
  templateUrl: './admin-subscriptions.component.html',
})
export class AdminSubscriptionsComponent implements OnInit {
  private readonly api = inject(AdminApiService);
  readonly t = inject(TranslationService);

  readonly users = signal<AdminUserDto[]>([]);
  readonly subscriptions = signal<AdminSubscriptionDto[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly success = signal('');
  readonly searchQuery = signal('');
  readonly statusFilter = signal<'all' | 'active' | 'pending' | 'cancelled'>('all');
  readonly busyUserId = signal<number | null>(null);

  readonly filteredSubscriptions = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const filter = this.statusFilter();

    return this.subscriptions().filter((sub) => {
      const status = this.normalizedStatus(sub);
      if (filter === 'active' && status !== 'active') return false;
      if (filter === 'pending' && status !== 'pending') return false;
      if (filter === 'cancelled' && status !== 'cancelled' && status !== 'canceled') return false;

      if (!query) return true;
      const user = this.userFor(sub);
      const haystack = [
        user?.fullName || '',
        user?.username || '',
        user?.email || '',
        sub.planType || '',
        sub.planName || '',
        sub.status || '',
        sub.userId != null ? String(sub.userId) : '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  });

  ngOnInit(): void {
    this.reload();
  }

  reload(clearMessages = true): void {
    this.loading.set(true);
    if (clearMessages) {
      this.error.set('');
      this.success.set('');
    }
    this.api
      .listUsers()
      .pipe(
        switchMap((users) =>
          this.api.listSubscriptionsForUsers(users).pipe(map((subscriptions) => ({ users, subscriptions }))),
        ),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ users, subscriptions }) => {
          this.users.set(users);
          this.subscriptions.set(subscriptions);
        },
        error: (e) => {
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.access.errorLoad')));
        },
      });
  }

  userFor(subscription: AdminSubscriptionDto): AdminUserDto | undefined {
    return this.users().find((u) => u.id === subscription.userId);
  }

  displayUserName(subscription: AdminSubscriptionDto): string {
    const u = this.userFor(subscription);
    if (!u) return subscription.userId ? `#${subscription.userId}` : '—';
    return (u.fullName || u.username || '').trim() || `#${u.id}`;
  }

  normalizedStatus(subscription: AdminSubscriptionDto): string {
    return (subscription.status || '').trim().toLowerCase();
  }

  isPending(subscription: AdminSubscriptionDto): boolean {
    return this.normalizedStatus(subscription) === 'pending';
  }

  isActive(subscription: AdminSubscriptionDto): boolean {
    return this.normalizedStatus(subscription) === 'active';
  }

  isCancelled(subscription: AdminSubscriptionDto): boolean {
    const s = this.normalizedStatus(subscription);
    return s === 'cancelled' || s === 'canceled';
  }

  statusBadgeStyle(subscription: AdminSubscriptionDto): string {
    if (this.isActive(subscription)) {
      return 'background: var(--color-emerald-15); color: var(--color-brand-primary)';
    }
    if (this.isPending(subscription)) {
      return 'background: #FEF3C7; color: #92400E';
    }
    return 'background: var(--color-danger-10); color: var(--color-danger)';
  }

  cancelSubscription(subscription: AdminSubscriptionDto): void {
    const userId = subscription.userId;
    if (!userId || this.busyUserId() !== null) return;
    const msg = this.t
      .translate('admin.access.cancelConfirm')
      .replace('{{name}}', this.displayUserName(subscription));
    if (typeof window !== 'undefined' && !window.confirm(msg)) return;
    this.busyUserId.set(userId);
    this.error.set('');
    this.success.set('');
    this.api
      .cancelSubscription(userId)
      .pipe(finalize(() => this.busyUserId.set(null)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.access.cancelSubmitted'));
          this.reload(false);
        },
        error: (e) => {
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.access.cancelError')));
        },
      });
  }

  reactivateSubscription(subscription: AdminSubscriptionDto): void {
    const userId = subscription.userId;
    if (!userId || this.busyUserId() !== null) return;
    const planType = (subscription.planType || subscription.planName || 'Seed').trim();
    this.busyUserId.set(userId);
    this.error.set('');
    this.success.set('');
    this.api
      .createSubscription(userId, planType)
      .pipe(finalize(() => this.busyUserId.set(null)))
      .subscribe({
        next: () => {
          this.success.set(
            this.t
              .translate('admin.access.reactivationSubmitted')
              .replace('{{name}}', this.displayUserName(subscription)),
          );
          this.reload(false);
        },
        error: (e) => {
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.access.errorActivate')));
        },
      });
  }
}
