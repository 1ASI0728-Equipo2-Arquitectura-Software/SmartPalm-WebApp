import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs/operators';
import {
  AgronomistAlertDto,
  AgronomistOperationsApiService,
} from '../../../../field-technical-management/infrastructure/agronomist-operations-api.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

@Component({
  selector: 'app-agronomist-alerts',
  imports: [RouterLink, FormsModule, DatePipe],
  templateUrl: './agronomist-alerts.component.html',
})
export class AgronomistAlertsComponent implements OnInit {
  private readonly api = inject(AgronomistOperationsApiService);
  readonly t = inject(TranslationService);

  readonly alerts = signal<AgronomistAlertDto[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly success = signal('');
  readonly statusFilter = signal<'all' | 'pending' | 'acknowledged'>('all');
  readonly levelFilter = signal<'all' | 'critical' | 'warning'>('all');
  readonly acknowledgingId = signal<number | null>(null);

  readonly filteredAlerts = computed(() => {
    const status = this.statusFilter();
    const level = this.levelFilter();
    return this.alerts().filter((alert) => {
      const s = (alert.status || '').toLowerCase();
      const l = (alert.level || '').toLowerCase();
      if (status === 'pending' && s !== 'pending') return false;
      if (status === 'acknowledged' && s !== 'acknowledged') return false;
      if (level === 'critical' && !l.includes('crit')) return false;
      if (level === 'warning' && !l.includes('warn')) return false;
      return true;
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
      .listAlerts()
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (rows) => this.alerts.set(rows),
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.alerts.errorLoad'))),
      });
  }

  isPending(alert: AgronomistAlertDto): boolean {
    return (alert.status || '').toLowerCase() === 'pending';
  }

  levelBadgeStyle(level: string): string {
    const l = (level || '').toLowerCase();
    if (l.includes('crit')) return 'background: var(--color-danger-10); color: var(--color-danger)';
    if (l.includes('warn')) return 'background: #FEF3C7; color: #92400E';
    return 'background: var(--color-bg-soft-2); color: var(--color-text-secondary)';
  }

  statusBadgeStyle(status: string): string {
    if ((status || '').toLowerCase() === 'acknowledged') {
      return 'background: var(--color-emerald-15); color: var(--color-brand-primary)';
    }
    return 'background: #FEF3C7; color: #92400E';
  }

  acknowledge(alert: AgronomistAlertDto): void {
    if (!this.isPending(alert) || this.acknowledgingId() !== null) return;
    this.acknowledgingId.set(alert.id);
    this.error.set('');
    this.success.set('');
    this.api
      .acknowledgeAlert(alert.id)
      .pipe(finalize(() => this.acknowledgingId.set(null)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.alerts.acknowledged'));
          this.reload(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.alerts.errorAck'))),
      });
  }
}
