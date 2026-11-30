import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

export interface AgronomistSectorDto {
  id: number;
  name?: string;
  sectorName?: string;
  iotDeviceMacAddress?: string | null;
  status?: string;
}

export interface AgronomistPlantationDto {
  id: number;
  name?: string;
  hectares?: number;
  status?: string;
  address?: string;
  coordinates?: string | null;
  palmGrowerId?: number;
  ownerId?: number;
  sectors?: AgronomistSectorDto[];
}

export interface AgronomistAffiliationDto {
  id?: number;
  agronomistId?: number;
  plantationId: number;
}

export interface AgronomistAlertDto {
  id: number;
  sensorType: string;
  message: string;
  level: string;
  status: string;
  timestamp: string;
}

export interface AgronomistFieldVisitDto {
  id: number;
  plantationId: number;
  agronomistId: number;
  scheduledDate: string;
  actualDate?: string | null;
  status: string;
  objectives: string;
  cancellationReason?: string | null;
  createdAt: string;
  completedAt?: string | null;
}

export interface AgronomistObservationDto {
  id: number;
  description: string;
  category: string;
  severity: string;
  photoReferences: string[];
  observedAt: string;
}

export interface AgronomistInspectionDto {
  id: number;
  clientReference: string;
  visitId: number;
  sectorId: number;
  plantationId: number;
  agronomistId: number;
  inspectedAt: string;
  registeredAt: string;
  syncStatus: string;
  observations: AgronomistObservationDto[];
  linkedAlertIds: number[];
}

export interface AgronomistInterventionDto {
  id: number;
  plantationId: number;
  sectorId?: number | null;
  registeredBy: number;
  performedBy: string;
  type: string;
  description: string;
  executionDate: string;
  createdAt: string;
  status: string;
  recommendationId?: number | null;
  inspectionId?: number | null;
  verifiedBy?: number | null;
  verificationNotes?: string | null;
}

export interface AgronomistReportDto {
  id: number;
  agronomistId: number;
  sectorId: number;
  interventionId?: number | null;
  title: string;
  content: string;
  findings?: string | null;
  status: string;
  createdAt: string;
  publishedAt?: string | null;
}

@Injectable({ providedIn: 'root' })
export class AgronomistOperationsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  // ── Affiliated Plantations ──────────────────────────────
  listAffiliatedPlantations(agronomistId: number): Observable<AgronomistPlantationDto[]> {
    if (!agronomistId || agronomistId <= 0) return of([]);
    return this.http
      .get<AgronomistAffiliationDto[]>(
        `${this.base}/agronomists/${agronomistId}/plantation-affiliations`,
      )
      .pipe(
        map((affs) => [...new Set((affs ?? []).map((a) => a.plantationId).filter((id) => id > 0))]),
        switchMap((ids) => {
          if (!ids.length) return of([] as AgronomistPlantationDto[]);
          return forkJoin(
            ids.map((id) =>
              this.http
                .get<AgronomistPlantationDto>(`${this.base}/plantations/${id}`)
                .pipe(catchError(() => of(null))),
            ),
          ).pipe(
            map((rows) => rows.filter((p): p is AgronomistPlantationDto => p !== null)),
          );
        }),
      );
  }

  // ── Alerts ──────────────────────────────────────────────
  listAlerts(): Observable<AgronomistAlertDto[]> {
    return this.http
      .get<AgronomistAlertDto[]>(`${this.base}/alerts`)
      .pipe(map((rows) => rows ?? []));
  }

  acknowledgeAlert(alertId: number): Observable<void> {
    return this.http.patch<void>(`${this.base}/alerts/${alertId}`, {});
  }

  // ── Field Visits & Inspections ──────────────────────────
  listVisits(params?: {
    agronomistId?: number;
    plantationId?: number;
    status?: string;
  }): Observable<AgronomistFieldVisitDto[]> {
    const query = new URLSearchParams();
    if (params?.agronomistId) query.set('agronomistId', String(params.agronomistId));
    if (params?.plantationId) query.set('plantationId', String(params.plantationId));
    if (params?.status) query.set('status', params.status);
    const suffix = query.size ? `?${query.toString()}` : '';
    return this.http
      .get<AgronomistFieldVisitDto[]>(`${this.base}/field/visits${suffix}`)
      .pipe(map((rows) => rows ?? []));
  }

  planVisit(body: {
    plantationId: number;
    agronomistId: number;
    scheduledDate: string;
    objectives: string;
  }): Observable<AgronomistFieldVisitDto> {
    return this.http.post<AgronomistFieldVisitDto>(`${this.base}/field/visits`, body);
  }

  startVisit(visitId: number, agronomistId: number): Observable<AgronomistFieldVisitDto> {
    return this.http.patch<AgronomistFieldVisitDto>(`${this.base}/field/visits/${visitId}/start`, {
      agronomistId,
    });
  }

  completeVisit(visitId: number, agronomistId: number): Observable<AgronomistFieldVisitDto> {
    return this.http.patch<AgronomistFieldVisitDto>(
      `${this.base}/field/visits/${visitId}/complete`,
      { agronomistId },
    );
  }

  cancelVisit(
    visitId: number,
    agronomistId: number,
    reason: string,
  ): Observable<AgronomistFieldVisitDto> {
    return this.http.patch<AgronomistFieldVisitDto>(`${this.base}/field/visits/${visitId}/cancel`, {
      agronomistId,
      reason,
    });
  }

  listInspections(plantationId: number): Observable<AgronomistInspectionDto[]> {
    return this.http
      .get<AgronomistInspectionDto[]>(
        `${this.base}/field/plantations/${plantationId}/inspections`,
      )
      .pipe(map((rows) => rows ?? []));
  }

  registerInspection(
    visitId: number,
    body: {
      clientReference: string;
      sectorId: number;
      agronomistId: number;
      observations: {
        description: string;
        category: string;
        severity: string;
        photoReferences: string[];
        observedAt: string;
      }[];
      inspectedAt: string;
      linkedAlertIds: number[];
      offline: boolean;
    },
  ): Observable<AgronomistInspectionDto> {
    return this.http.post<AgronomistInspectionDto>(
      `${this.base}/field/visits/${visitId}/inspections`,
      body,
    );
  }

  addObservation(
    inspectionId: number,
    observation: {
      description: string;
      category: string;
      severity: string;
      photoReferences: string[];
      observedAt: string;
    },
  ): Observable<AgronomistInspectionDto> {
    return this.http.post<AgronomistInspectionDto>(
      `${this.base}/field/inspections/${inspectionId}/observations`,
      { observation },
    );
  }

  // ── Interventions ───────────────────────────────────────
  listInterventions(plantationId: number): Observable<AgronomistInterventionDto[]> {
    return this.http
      .get<AgronomistInterventionDto[]>(
        `${this.base}/field/plantations/${plantationId}/interventions`,
      )
      .pipe(map((rows) => rows ?? []));
  }

  registerIntervention(body: {
    plantationId: number;
    sectorId: number | null;
    registeredBy: number;
    performedBy: string;
    type: string;
    description: string;
    executionDate: string;
    originRecommendationId?: number | null;
  }): Observable<AgronomistInterventionDto> {
    return this.http.post<AgronomistInterventionDto>(`${this.base}/field/interventions`, body);
  }

  verifyIntervention(
    id: number,
    agronomistId: number,
    notes: string,
  ): Observable<AgronomistInterventionDto> {
    return this.http.patch<AgronomistInterventionDto>(
      `${this.base}/field/interventions/${id}/verify`,
      { agronomistId, notes },
    );
  }

  rejectIntervention(
    id: number,
    agronomistId: number,
    notes: string,
  ): Observable<AgronomistInterventionDto> {
    return this.http.patch<AgronomistInterventionDto>(
      `${this.base}/field/interventions/${id}/reject`,
      { agronomistId, notes },
    );
  }

  // ── Technical Reports ───────────────────────────────────
  listReportsBySector(sectorId: number): Observable<AgronomistReportDto[]> {
    return this.http
      .get<AgronomistReportDto[]>(`${this.base}/sectors/${sectorId}/reports`)
      .pipe(map((rows) => rows ?? []));
  }

  createReport(
    sectorId: number,
    body: {
      agronomistId: number;
      title: string;
      content: string;
      interventionId: number | null;
      findings: string | null;
    },
  ): Observable<AgronomistReportDto> {
    return this.http.post<AgronomistReportDto>(`${this.base}/sectors/${sectorId}/reports`, body);
  }

  updateReport(
    reportId: number,
    body: { title: string; content: string; findings: string | null },
  ): Observable<AgronomistReportDto> {
    return this.http.patch<AgronomistReportDto>(`${this.base}/reports/${reportId}`, body);
  }

  publishReport(reportId: number): Observable<AgronomistReportDto> {
    return this.http.patch<AgronomistReportDto>(
      `${this.base}/reports/${reportId}/publication`,
      {},
    );
  }
}
