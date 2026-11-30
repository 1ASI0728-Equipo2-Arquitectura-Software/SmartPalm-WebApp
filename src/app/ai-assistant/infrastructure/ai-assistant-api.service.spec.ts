import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { AiAssistantApiService } from './ai-assistant-api.service';

describe('AiAssistantApiService', () => {
  let service: AiAssistantApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), AiAssistantApiService],
    });
    service = TestBed.inject(AiAssistantApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('posts sector sensor diagnosis to AgronomyService', () => {
    const body = {
      from: '2026-11-30T00:00:00Z',
      to: '2026-11-30T06:00:00Z',
      readings: [{ variable: 'temperature' as const, value: 30.3, unit: 'C' as const, measuredAt: '2026-11-30T01:30:00Z' }],
    };
    let result: unknown;
    service.analyzeSectorDiagnosis(1, body).subscribe((r) => (result = r));

    const req = http.expectOne(`${environment.apiUrl}/sectors/1/recommendations/diagnosis`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(body);
    req.flush({
      summary: { from: body.from, to: body.to, metrics: [], excludedCount: 0, missingVariables: [] },
      diagnosis: 'Temperatura estable en Sector #1.',
    });
    expect(result).toBeTruthy();
  });

  it('lists completed visits with status=Completed query param', () => {
    service.listCompletedVisits().subscribe();
    const req = http.expectOne(`${environment.apiUrl}/field/visits?status=Completed`);
    expect(req.request.method).toBe('GET');
    req.flush([]);
  });

  it('posts visit report-draft with null body', () => {
    service.generateVisitReportDraft(1).subscribe();
    const req = http.expectOne(`${environment.apiUrl}/field/visits/1/report-draft`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toBeNull();
    req.flush({
      visit: { id: 1, status: 'Completed' },
      title: 'Borrador Visita #1',
      findings: [],
      interpretation: [],
      outstandingChecks: [],
      sources: [],
      limitations: [],
      soilMoistureContext: [],
    });
  });

  it('posts recommendation explanation with null body', () => {
    service.explainRecommendation(3).subscribe();
    const req = http.expectOne(`${environment.apiUrl}/recommendations/3/explanation`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toBeNull();
    req.flush({
      recommendation: { id: 3, sectorId: 1, content: 'Riego 45 min' },
      explanation: {
        whatWasRecommended: 'Aumentar riego',
        why: 'Humedad baja',
        whatIsUnclear: '',
        questionsForAgronomist: ['¿Qué presión usar?'],
      },
      sources: [],
      limitations: [],
      isAiGenerated: true,
    });
  });
});
