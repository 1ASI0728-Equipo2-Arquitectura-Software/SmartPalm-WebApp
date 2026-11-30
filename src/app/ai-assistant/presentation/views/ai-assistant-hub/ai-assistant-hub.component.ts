import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, finalize, of } from 'rxjs';
import { TranslationService } from '../../../../i18n/translation.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { SensorReading } from '../../../../shared/domain/sensor-reading.model';
import { SensorReadingService } from '../../../../shared/infrastructure/sensor-reading.service';
import {
  IotDeviceContext,
  IotDeviceContextService,
} from '../../../../features/iot-device-management/infrastructure/iot-device-context.service';
import {
  AiAssistantTab,
  DiagnosisReadingInput,
  DiagnosisResponse,
  DiagnosisWindow,
  FieldVisitSummary,
  ReportDraftResult,
} from '../../../domain/model/ai-assistant.models';
import { AiAssistantApiService } from '../../../infrastructure/ai-assistant-api.service';

export function normalizeReadingForDiagnosis(reading: SensorReading): DiagnosisReadingInput | null {
  const value = Number(reading.value);
  if (!Number.isFinite(value) || !reading.recordedAt) return null;

  switch (reading.variableType) {
    case 'temperature':
      if (value < -50 || value > 80) return null;
      return { variable: 'temperature', value, unit: 'C', measuredAt: reading.recordedAt };
    case 'soil_humidity':
      if (value < 0 || value > 100) return null;
      return { variable: 'humidity', value, unit: '%', measuredAt: reading.recordedAt };
    case 'soil_moisture':
      if (value < 0 || value > 100) return null;
      return { variable: 'soilMoisture', value, unit: '%', measuredAt: reading.recordedAt };
    case 'luminosity':
      if (value < 0) return null;
      return { variable: 'light', value, unit: 'lux', measuredAt: reading.recordedAt };
    case 'soil_ph':
      if (value < 0 || value > 14) return null;
      return { variable: 'pH', value, unit: 'pH', measuredAt: reading.recordedAt };
    default:
      return null;
  }
}

@Component({
  selector: 'app-ai-assistant-hub',
  imports: [DatePipe, DecimalPipe, RouterLink],
  templateUrl: './ai-assistant-hub.component.html',
})
export class AiAssistantHubComponent implements OnInit {
  private readonly aiApi = inject(AiAssistantApiService);
  private readonly sensorReadings = inject(SensorReadingService);
  private readonly iotContext = inject(IotDeviceContextService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly t = inject(TranslationService);

  readonly activeTab = signal<AiAssistantTab>('diagnosis');

  // ── Shared IoT context ────────────────────────────────────────────
  readonly availableContexts = this.iotContext.availableContexts;
  readonly activeContext = signal<IotDeviceContext | null>(null);
  readonly contextLoading = signal(false);
  readonly contextError = signal('');

  readonly activeSectorId = computed(() => this.activeContext()?.sectorId ?? 0);
  readonly activeDeviceMac = computed(() => this.activeContext()?.deviceMac ?? '');

  // ── Tab 1: Sensor Diagnosis ───────────────────────────────────────
  readonly selectedWindow = signal<DiagnosisWindow>('last50');
  readonly diagnosisLoading = signal(false);
  readonly diagnosisError = signal('');
  readonly diagnosisResult = signal<DiagnosisResponse | null>(null);
  readonly analyzedReadingCount = signal(0);

  // ── Tab 2: Visit Report Draft ─────────────────────────────────────
  readonly visitsLoading = signal(false);
  readonly visitsError = signal('');
  readonly completedVisits = signal<FieldVisitSummary[]>([]);
  readonly selectedVisitId = signal(0);
  readonly draftLoading = signal(false);
  readonly draftError = signal('');
  readonly draftResult = signal<ReportDraftResult | null>(null);
  readonly copiedFeedback = signal(false);

  ngOnInit(): void {
    const tabParam = this.route.snapshot.queryParamMap.get('tab');
    if (tabParam === 'report-draft' || tabParam === 'diagnosis') {
      this.activeTab.set(tabParam);
    }

    this.loadDeviceContext();
    this.loadCompletedVisits();
  }

  selectTab(tab: AiAssistantTab): void {
    this.activeTab.set(tab);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  onSelectDevice(deviceMac: string): void {
    const selected = this.iotContext.selectContext(deviceMac);
    if (selected) {
      this.activeContext.set(selected);
      this.diagnosisResult.set(null);
      this.diagnosisError.set('');
    }
  }

  onSelectWindow(window: DiagnosisWindow): void {
    this.selectedWindow.set(window);
  }

  runSensorDiagnosis(): void {
    const ctx = this.activeContext();
    if (!ctx || ctx.sectorId <= 0 || !ctx.deviceMac) {
      this.diagnosisError.set(this.t.translate('ai.diagnosis.noContext'));
      return;
    }

    this.diagnosisLoading.set(true);
    this.diagnosisError.set('');
    this.diagnosisResult.set(null);

    const win = this.selectedWindow();
    const now = new Date();
    const hoursMap: Record<Exclude<DiagnosisWindow, 'last50'>, number> = {
      '6h': 6,
      '24h': 24,
      '72h': 72,
    };

    const queryParams =
      win === 'last50'
        ? { deviceMac: ctx.deviceMac, size: 50 }
        : {
            deviceMac: ctx.deviceMac,
            from: new Date(now.getTime() - hoursMap[win] * 3600_000).toISOString(),
            to: now.toISOString(),
            size: 200,
          };

    this.sensorReadings
      .list(queryParams)
      .pipe(catchError(() => of({ readings: [], totalElements: 0, totalPages: 0, page: 1, size: 0 })))
      .subscribe((res) => {
        const normalized = (res.readings ?? [])
          .map(normalizeReadingForDiagnosis)
          .filter((r): r is DiagnosisReadingInput => r !== null);

        if (!normalized.length) {
          this.diagnosisLoading.set(false);
          this.diagnosisError.set(this.t.translate('ai.diagnosis.noReadings'));
          return;
        }

        const timestamps = normalized
          .map((r) => new Date(r.measuredAt).getTime())
          .filter((ms) => Number.isFinite(ms));
        const minMs = Math.min(...timestamps);
        const maxMs = Math.max(...timestamps);

        const fromIso =
          win === 'last50'
            ? new Date(minMs - 60_000).toISOString()
            : queryParams.from ?? new Date(minMs - 60_000).toISOString();
        const toIso =
          win === 'last50'
            ? new Date(Math.max(maxMs + 60_000, minMs + 120_000)).toISOString()
            : queryParams.to ?? new Date(maxMs + 60_000).toISOString();

        this.analyzedReadingCount.set(normalized.length);
        this.aiApi
          .analyzeSectorDiagnosis(ctx.sectorId, {
            from: fromIso,
            to: toIso,
            readings: normalized,
          })
          .pipe(finalize(() => this.diagnosisLoading.set(false)))
          .subscribe({
            next: (response) => this.diagnosisResult.set(response),
            error: (err: unknown) =>
              this.diagnosisError.set(
                getApiErrorMessage(err, this.t.translate('ai.diagnosis.error')),
              ),
          });
      });
  }

  createRecommendationFromDiagnosis(): void {
    const result = this.diagnosisResult();
    const sectorId = this.activeSectorId();
    if (!result || sectorId <= 0) return;

    this.router.navigate(['/recomendaciones/new'], {
      state: {
        prefillSectorId: sectorId,
        prefillTitle: this.t
          .translate('ai.diagnosis.prefillTitle')
          .replace('{{sectorId}}', String(sectorId)),
        prefillDescription: result.diagnosis,
      },
    });
  }

  onSelectVisit(visitId: number): void {
    this.selectedVisitId.set(Number(visitId) || 0);
    this.draftResult.set(null);
    this.draftError.set('');
  }

  generateVisitDraft(): void {
    const visitId = this.selectedVisitId();
    if (visitId <= 0) return;

    this.draftLoading.set(true);
    this.draftError.set('');
    this.draftResult.set(null);
    this.copiedFeedback.set(false);

    this.aiApi
      .generateVisitReportDraft(visitId)
      .pipe(finalize(() => this.draftLoading.set(false)))
      .subscribe({
        next: (draft) => this.draftResult.set(draft),
        error: (err: unknown) =>
          this.draftError.set(getApiErrorMessage(err, this.t.translate('ai.draft.error'))),
      });
  }

  copyDraftToClipboard(): void {
    const draft = this.draftResult();
    if (!draft) return;

    const lines: string[] = [
      draft.title,
      `Visita #${draft.visit.id} (${draft.visit.status})`,
      '',
      'HALLAZGOS:',
      ...draft.findings.map(
        (f) => `- [Sector #${f.sectorId} | Obs ${f.observationIds.map((id) => `#${id}`).join(', ')}] ${f.text}`,
      ),
    ];

    if (draft.interpretation.length) {
      lines.push('', 'INTERPRETACIÓN:', ...draft.interpretation.map((i) => `- ${i}`));
    }
    if (draft.outstandingChecks.length) {
      lines.push('', 'VERIFICACIONES PENDIENTES:', ...draft.outstandingChecks.map((c) => `- ${c}`));
    }
    if (draft.limitations.length) {
      lines.push('', 'LIMITACIONES:', ...draft.limitations.map((l) => `- ${l}`));
    }

    navigator.clipboard?.writeText(lines.join('\n')).then(() => {
      this.copiedFeedback.set(true);
      setTimeout(() => this.copiedFeedback.set(false), 2500);
    });
  }

  metricLabel(variable: string): string {
    const map: Record<string, string> = {
      temperature: this.t.translate('ai.metric.temperature'),
      humidity: this.t.translate('ai.metric.humidity'),
      soilMoisture: this.t.translate('ai.metric.soilMoisture'),
      light: this.t.translate('ai.metric.light'),
      pH: this.t.translate('ai.metric.ph'),
    };
    return map[variable] ?? variable;
  }

  private loadDeviceContext(): void {
    this.contextLoading.set(true);
    this.contextError.set('');
    this.iotContext
      .resolve()
      .pipe(finalize(() => this.contextLoading.set(false)))
      .subscribe({
        next: (ctx) => this.activeContext.set(ctx),
        error: (err: unknown) =>
          this.contextError.set(getApiErrorMessage(err, this.t.translate('ai.diagnosis.noContext'))),
      });
  }

  private loadCompletedVisits(): void {
    this.visitsLoading.set(true);
    this.visitsError.set('');
    this.aiApi
      .listCompletedVisits()
      .pipe(finalize(() => this.visitsLoading.set(false)))
      .subscribe({
        next: (visits) => {
          this.completedVisits.set(visits ?? []);
          if (visits?.length && this.selectedVisitId() === 0) {
            this.selectedVisitId.set(visits[0].id);
          }
        },
        error: (err: unknown) =>
          this.visitsError.set(getApiErrorMessage(err, this.t.translate('ai.draft.visitsError'))),
      });
  }
}
