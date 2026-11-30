import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { interval } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { CropMonitoringDashboardStore } from '../../../application/crop-monitoring-dashboard.store';
import { TranslationService } from '../../../../i18n/translation.service';

@Component({
  selector: 'app-dashboard',
  imports: [DatePipe, DecimalPipe, RouterLink],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit {
  readonly store = inject(CropMonitoringDashboardStore);
  private readonly router = inject(Router);
  private readonly t = inject(TranslationService);
  private readonly destroyRef = inject(DestroyRef);
  readonly features = environment.features;

  get headingText(): string {
    return this.t.translate('dashboard.heading.agronomist');
  }

  get subtitleText(): string {
    return this.t.translate('dashboard.subtitle.agronomist');
  }

  get loadingText(): string {
    return this.t.translate('dashboard.loading');
  }

  get refreshLabel(): string {
    return this.t.translate('dashboard.refresh');
  }

  get sectorChipLabel(): string {
    return this.t
      .translate('dashboard.context.sectorChip')
      .replace('{{id}}', String(this.store.sectorId()));
  }

  get kpiPendingLabel(): string {
    return this.t.translate('dashboard.kpi.pendingRecs');
  }
  get kpiPublishedLabel(): string {
    return this.t.translate('dashboard.kpi.publishedRecs');
  }
  get kpiInterventionsLabel(): string {
    return this.t.translate('dashboard.kpi.interventions');
  }
  get kpiGatewaysLabel(): string {
    return this.t.translate('dashboard.kpi.gateways');
  }
  get kpiHealthLabel(): string {
    return this.t.translate('dashboard.kpi.sectorHealth');
  }

  get deviceSectionLabel(): string {
    return this.t.translate('dashboard.devices.agronomist');
  }
  get connectedLabel(): string {
    return this.t.translate('dashboard.devices.connected');
  }
  get disconnectedLabel(): string {
    return this.t.translate('dashboard.devices.disconnected');
  }
  get noGatewaysLabel(): string {
    return this.t.translate('dashboard.noGateways');
  }

  get trendsHeading(): string {
    return this.t.translate('dashboard.trends.heading');
  }
  get trendsSubtitle(): string {
    return this.t.translate('dashboard.trends.subtitle');
  }
  get trendsEmptyLabel(): string {
    return this.t.translate('dashboard.trends.empty');
  }
  get trendsInsufficientLabel(): string {
    return this.t.translate('dashboard.trends.insufficient');
  }

  samplesLabel(n: number): string {
    return this.t.translate('dashboard.trends.samples').replace('{{n}}', String(n));
  }

  trendLabel(trend: 'up' | 'down' | 'stable'): string {
    if (trend === 'up') return this.t.translate('dashboard.trend.up');
    if (trend === 'down') return this.t.translate('dashboard.trend.down');
    return this.t.translate('dashboard.trend.stable');
  }

  get healthSectionLabel(): string {
    return this.t.translate('dashboard.health.agronomist');
  }

  get readingsHeading(): string {
    return this.t.translate('dashboard.readings.agronomist');
  }
  get noRecentReadingsLabel(): string {
    return this.t.translate('dashboard.noRecentReadings');
  }

  get recommendationsHeading(): string {
    return this.t.translate('dashboard.recommendations');
  }
  get interventionsHeading(): string {
    return this.t.translate('dashboard.interventions');
  }
  get pendingQueueHeading(): string {
    return this.t.translate('dashboard.pendingQueue');
  }
  get viewAllLabel(): string {
    return this.t.translate('dashboard.viewAll');
  }
  get emptyPendingLabel(): string {
    return this.t.translate('dashboard.emptyPending');
  }
  get emptyPublishedLabel(): string {
    return this.t.translate('dashboard.emptyPublished');
  }
  get emptyInterventionsLabel(): string {
    return this.t.translate('dashboard.emptyInterventions');
  }

  get tableHeaderVariable(): string {
    return this.t.translate('dashboard.table.variable');
  }
  get tableHeaderValue(): string {
    return this.t.translate('dashboard.table.value');
  }
  get tableHeaderIotMac(): string {
    return this.t.translate('dashboard.table.iotMac');
  }
  get tableHeaderTime(): string {
    return this.t.translate('dashboard.table.time');
  }

  get quickMonitoring(): string {
    return this.t.translate('dashboard.quick.monitoring');
  }
  get quickMonitoringHint(): string {
    return this.t.translate('dashboard.quick.monitoringHint');
  }
  get quickRecommendations(): string {
    return this.t.translate('dashboard.quick.recommendations');
  }
  get quickRecommendationsHint(): string {
    return this.t.translate('dashboard.quick.recommendationsHint');
  }
  get quickInterventions(): string {
    return this.t.translate('dashboard.quick.interventions');
  }
  get quickInterventionsHint(): string {
    return this.t.translate('dashboard.quick.interventionsHint');
  }

  get aiBadgeLabel(): string {
    return this.t.translate('dashboard.ai.badge');
  }
  get aiHeading(): string {
    return this.t.translate('dashboard.ai.heading');
  }
  get aiSubtitle(): string {
    return this.t.translate('dashboard.ai.subtitle');
  }
  get aiDiagnosisBtn(): string {
    return this.t.translate('dashboard.ai.diagnosisBtn');
  }
  get aiReportDraftBtn(): string {
    return this.t.translate('dashboard.ai.reportDraftBtn');
  }

  statusLabel(status: string): string {
    if (status === 'pending_review') return this.t.translate('dashboard.recStatus.pending');
    if (status === 'approved') return this.t.translate('dashboard.recStatus.approved');
    if (status === 'published') return this.t.translate('dashboard.recStatus.published');
    return status;
  }

  ngOnInit(): void {
    this.store.loadAll();
    interval(30_000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.store.refreshGateways());
  }

  refresh(): void {
    this.store.loadAll();
  }

  navigateToMonitoring(): void {
    this.router.navigate(['/monitoreo']);
  }

  navigateToRecommendations(): void {
    this.router.navigate(['/recomendaciones']);
  }

  navigateToInterventions(): void {
    this.router.navigate(['/intervenciones']);
  }

  navigateToAiDiagnosis(): void {
    this.router.navigate(['/asistente-ia'], { queryParams: { tab: 'diagnosis' } });
  }

  navigateToAiReportDraft(): void {
    this.router.navigate(['/asistente-ia'], { queryParams: { tab: 'report-draft' } });
  }
}
