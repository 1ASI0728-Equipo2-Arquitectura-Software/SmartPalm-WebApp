import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  DiagnosisRequest,
  DiagnosisResponse,
  FieldVisitSummary,
  RecommendationExplanationResult,
  ReportDraftResult,
} from '../domain/model/ai-assistant.models';

@Injectable({ providedIn: 'root' })
export class AiAssistantApiService {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiUrl;

  /** POST /api/v1/sectors/{sectorId}/recommendations/diagnosis */
  analyzeSectorDiagnosis(sectorId: number, body: DiagnosisRequest): Observable<DiagnosisResponse> {
    return this.http.post<DiagnosisResponse>(
      `${this.api}/sectors/${sectorId}/recommendations/diagnosis`,
      body,
    );
  }

  /** GET /api/v1/field/visits?status=Completed */
  listCompletedVisits(): Observable<FieldVisitSummary[]> {
    const params = new HttpParams().set('status', 'Completed');
    return this.http.get<FieldVisitSummary[]>(`${this.api}/field/visits`, { params });
  }

  /** POST /api/v1/field/visits/{visitId}/report-draft (no body) */
  generateVisitReportDraft(visitId: number): Observable<ReportDraftResult> {
    return this.http.post<ReportDraftResult>(
      `${this.api}/field/visits/${visitId}/report-draft`,
      null,
    );
  }

  /** POST /api/v1/recommendations/{recommendationId}/explanation (must have no body) */
  explainRecommendation(recommendationId: number): Observable<RecommendationExplanationResult> {
    return this.http.post<RecommendationExplanationResult>(
      `${this.api}/recommendations/${recommendationId}/explanation`,
      null,
    );
  }
}
