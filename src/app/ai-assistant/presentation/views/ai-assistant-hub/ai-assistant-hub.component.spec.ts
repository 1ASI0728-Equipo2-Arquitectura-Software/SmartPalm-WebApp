import { describe, it, expect, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { TranslationService } from '../../../../i18n/translation.service';
import { SensorReadingService } from '../../../../shared/infrastructure/sensor-reading.service';
import { IotDeviceContextService } from '../../../../features/iot-device-management/infrastructure/iot-device-context.service';
import { AiAssistantApiService } from '../../../infrastructure/ai-assistant-api.service';
import {
  AiAssistantHubComponent,
  normalizeReadingForDiagnosis,
} from './ai-assistant-hub.component';

describe('normalizeReadingForDiagnosis', () => {
  it('normalizes SensorReading units to backend DiagnosisSummary contract', () => {
    expect(
      normalizeReadingForDiagnosis({
        id: 1,
        deviceId: 1,
        plantationId: 1,
        monitoringZoneId: 1,
        userId: 4,
        label: 'Temperature',
        variableType: 'temperature',
        value: 30.3,
        unit: '°C',
        recordedAt: '2026-11-30T01:30:00Z',
      }),
    ).toEqual({
      variable: 'temperature',
      value: 30.3,
      unit: 'C',
      measuredAt: '2026-11-30T01:30:00Z',
    });

    expect(
      normalizeReadingForDiagnosis({
        id: 2,
        deviceId: 1,
        plantationId: 1,
        monitoringZoneId: 1,
        userId: 4,
        label: 'SoilMoisture',
        variableType: 'soil_moisture',
        value: 19,
        unit: '%',
        recordedAt: '2026-11-30T01:30:00Z',
      }),
    ).toEqual({
      variable: 'soilMoisture',
      value: 19,
      unit: '%',
      measuredAt: '2026-11-30T01:30:00Z',
    });
  });
});

describe('AiAssistantHubComponent', () => {
  function setup() {
    const aiApi = {
      analyzeSectorDiagnosis: vi.fn(() =>
        of({
          summary: {
            from: '2026-11-30T00:00:00Z',
            to: '2026-11-30T06:00:00Z',
            metrics: [
              {
                variable: 'soilMoisture',
                unit: '%',
                count: 5,
                minimum: 19,
                maximum: 21,
                average: 20,
                latest: 19,
                latestAt: '2026-11-30T01:30:00Z',
              },
            ],
            excludedCount: 0,
            missingVariables: ['light'],
          },
          diagnosis: 'Déficit hídrico moderado detectado en Sector #1.',
        }),
      ),
      listCompletedVisits: vi.fn(() =>
        of([
          {
            id: 1,
            plantationId: 1,
            agronomistId: 3,
            scheduledDate: '2026-11-30',
            objectives: 'Evaluación hídrica',
            status: 'Completed',
          },
        ]),
      ),
      generateVisitReportDraft: vi.fn(() =>
        of({
          visit: { id: 1, status: 'Completed' },
          title: 'Informe Borrador — Visita #1',
          findings: [{ sectorId: 1, text: 'Humedad baja en Sector Norte.', observationIds: [10] }],
          interpretation: ['Se requiere riego suplementario.'],
          outstandingChecks: ['Confirmar recuperación a las 24h.'],
          sources: [
            {
              observationId: 10,
              inspectionId: 1,
              sectorId: 1,
              observedAtUtc: '2026-11-30T14:00:00Z',
              description: 'Humedad del suelo en 19%',
            },
          ],
          limitations: ['Borrador generado por IA.'],
          soilMoistureContext: [
            {
              sectorId: 1,
              referenceObservationId: 10,
              observedAtUtc: '2026-11-30T14:00:00Z',
              windowFromUtc: '2026-11-29T14:00:00Z',
              windowToUtc: '2026-11-30T14:00:00Z',
              source: 'IngestionService',
              origin: 'Sensor',
              status: 'Corroborated',
              before: {
                sampleCount: 4,
                medianPercent: 19,
                firstMeasuredAtUtc: '2026-11-29T14:00:00Z',
                lastMeasuredAtUtc: '2026-11-30T01:00:00Z',
              },
              after: {
                sampleCount: 4,
                medianPercent: 26,
                firstMeasuredAtUtc: '2026-11-30T15:00:00Z',
                lastMeasuredAtUtc: '2026-11-30T18:00:00Z',
              },
              deltaPercentagePoints: 7,
              assessment: 'Recuperación positiva de humedad tras riego.',
              nextCheck: 'Verificar mañana a las 08:00.',
              direction: 'Up',
              levelBefore: 'Low',
              levelAfter: 'Normal',
              threshold: { status: 'Configured', minPercent: 20, maxPercent: 80 },
            },
          ],
        }),
      ),
    };

    const sensorReadings = {
      list: vi.fn(() =>
        of({
          readings: [
            {
              id: 1,
              deviceId: 1,
              plantationId: 1,
              monitoringZoneId: 1,
              userId: 4,
              label: 'SoilMoisture',
              variableType: 'soil_moisture' as const,
              value: 19,
              unit: '%',
              recordedAt: '2026-11-30T01:30:00Z',
            },
          ],
          totalElements: 1,
          totalPages: 1,
          page: 1,
          size: 50,
        }),
      ),
    };

    const ctx = {
      gatewayMac: '24:6F:28:A1:74:8C',
      deviceMac: '30:76:F5:A5:88:F8',
      iotMac: '30:76:F5:A5:88:F8',
      ownerUserId: 4,
      plantationId: 1,
      sectorId: 1,
      isProvisioned: true,
      isActive: true,
      resolvedFromApi: true as const,
    };

    const iotContext = {
      availableContexts: signal([ctx]),
      resolve: vi.fn(() => of(ctx)),
      selectContext: vi.fn(() => ctx),
    };

    TestBed.configureTestingModule({
      imports: [AiAssistantHubComponent],
      providers: [
        provideRouter([]),
        { provide: AiAssistantApiService, useValue: aiApi },
        { provide: SensorReadingService, useValue: sensorReadings },
        { provide: IotDeviceContextService, useValue: iotContext },
        { provide: TranslationService, useValue: { translate: (k: string) => k } },
      ],
    });

    return { aiApi, sensorReadings };
  }

  it('runs sensor diagnosis and renders metrics and diagnosis text', async () => {
    const { aiApi } = setup();
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(AiAssistantHubComponent);
    fixture.detectChanges();

    fixture.componentInstance.runSensorDiagnosis();
    fixture.detectChanges();

    expect(aiApi.analyzeSectorDiagnosis).toHaveBeenCalled();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Déficit hídrico moderado detectado en Sector #1.');
  });

  it('generates visit report draft and renders citations and soil moisture corroboration', async () => {
    const { aiApi } = setup();
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(AiAssistantHubComponent);
    fixture.detectChanges();

    fixture.componentInstance.selectTab('report-draft');
    fixture.componentInstance.generateVisitDraft();
    fixture.detectChanges();

    expect(aiApi.generateVisitReportDraft).toHaveBeenCalledWith(1);
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Informe Borrador — Visita #1');
    expect(text).toContain('Obs #10');
    expect(text).toContain('Recuperación positiva de humedad tras riego.');
  });
});
