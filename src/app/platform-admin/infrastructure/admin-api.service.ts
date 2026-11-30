import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  EMPTY,
  Observable,
  catchError,
  from,
  map,
  mergeMap,
  switchMap,
  throwError,
  toArray,
} from 'rxjs';
import { environment } from '../../../environments/environment';
import { PlanType, PlatformUserRole } from '../../shared/domain/platform-contracts';

export interface AdminUserDto {
  id: number;
  username: string;
  email: string;
  fullName: string;
  role: string;
  status?: string;
}

export interface AdminGatewayDto {
  mac: string;
  isConnected: boolean;
  status: string;
}

export interface AdminGatewayDeviceDto {
  deviceMac: string;
  ownerUserId: number;
  plantationId: number;
  sectorId: number;
  isProvisioned: boolean;
  isActive: boolean;
}

export interface AdminGatewayDevicesDto {
  gatewayMac: string;
  devices: AdminGatewayDeviceDto[];
}

export interface AdminSensorReadingDto {
  edgeDeviceMacAddress: string;
  iotDeviceMacAddress: string;
  sensorType: string;
  value: number;
  unit?: string | null;
  measuredAt: string;
  ownerUserId?: number;
  plantationId?: number;
  sectorId?: number;
}

export interface UserDeletionOperationDto {
  operationId: string;
  userId?: number | null;
  status: string;
  expectedServices: number;
  completedServices: number;
  requestedAt: string;
  completedAt?: string | null;
  error?: string | null;
}

export interface CreateAdminUserBody {
  username: string;
  password: string;
  email: string;
  fullName: string;
  role: PlatformUserRole;
}

export interface AdminSubscriptionDto {
  planType?: string;
  planName?: string;
  price?: number;
  status?: string;
  startDate?: string;
  endDate?: string;
  billingCycle?: string;
  createdAt?: string;
  userId?: number;
  id?: number | string;
}

export interface AdminSubscriptionStatusDto extends AdminSubscriptionDto {
  userId: number;
  status: string;
}

export interface AdminPaymentDto {
  id: number;
  userId: number;
  planName: string;
  periodStart: string;
  periodEnd: string;
  amount: number;
  status: string;
  processedAt: string;
}

export interface AdminPlanDto {
  type: string;
  name: string;
  price: number;
  billingCycle: string;
  maxHectares?: number | null;
  maxSensors?: number | null;
  maxPlantationHistory?: number | null;
}

export interface UpsertAdminPlanBody {
  id?: string | null;
  name: string;
  price: number;
  billingCycle: string;
  maxHectares?: number | null;
  maxSensors?: number | null;
  maxPlantationHistory?: number | null;
}

export interface AdminPlantationDto {
  id: number;
  name?: string;
  hectares?: number;
  status?: string;
  ownerId?: number;
  palmGrowerId?: number;
  address?: string;
  coordinates?: string | null;
  estimatedSensors?: number;
  installationMessage?: string;
}

export interface AdminSectorDto {
  id?: number;
  name?: string;
  sectorName?: string;
  iotDeviceMacAddress?: string;
  status?: string;
}

export interface AdminPlantationDetailDto extends AdminPlantationDto {
  sectors?: AdminSectorDto[];
}

export interface AffiliationDto {
  agronomistId?: number;
  plantationId?: number;
  id?: number;
}

export interface SectorResponse {
  id: number;
  name: string;
  iotDeviceMacAddress?: string | null;
  status?: string;
  createdAt?: string;
  activatedAt?: string | null;
}

export interface GatewayRegistrationResponse {
  gatewayMac: string;
  ownerUserId: number;
  cloudKey: string;
  createdAt: string;
}

export interface IotRegistrationResponse {
  iotMac: string;
  ownerUserId: number;
  plantationId: number;
  sectorId: number;
  bootstrapKey: string;
  createdAt: string;
}

export interface AdminThresholdDto {
  edgeMac: string;
  iotMac: string;
  min: number;
  max: number;
  description: string;
  type: string;
}

export interface AdminAlertDto {
  id: number;
  sensorType: string;
  message: string;
  level: string;
  status: string;
  timestamp: string;
}

export interface AdminFieldVisitDto {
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

export interface AdminFieldObservationDto {
  id: number;
  description: string;
  category: string;
  severity: string;
  photoReferencesJson: string;
  observedAt: string;
}

export interface AdminFieldInspectionDto {
  id: number;
  clientReference: string;
  visitId: number;
  sectorId: number;
  plantationId: number;
  agronomistId: number;
  inspectedAt: string;
  registeredAt: string;
  syncStatus: string;
  observations: AdminFieldObservationDto[];
  linkedAlertIds: number[];
}

export interface AdminFieldInterventionDto {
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

export interface AdminTechnicalReportDto {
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

export interface AdminRecommendationDto {
  id: number;
  content: string;
  type: string;
  status: string;
  createdAt: string;
  approvedAt?: string | null;
  publishedAt?: string | null;
}

/**
 * Admin operations for agronomist desk + palm-grower provisioning
 * (mobile grower app is separate; this console designates grower assets).
 */
@Injectable({ providedIn: 'root' })
export class AdminApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  // ── Users ──────────────────────────────────────────────
  listUsers(): Observable<AdminUserDto[]> {
    return this.http
      .get<AdminUserDto[]>(`${this.base}/admin/users`)
      .pipe(map((rows) => rows ?? []));
  }

  listGrowers(): Observable<AdminUserDto[]> {
    return this.listUsers().pipe(
      map((rows) => rows.filter((u) => (u.role || '').toLowerCase().includes('grower'))),
    );
  }

  listAgronomists(): Observable<AdminUserDto[]> {
    return this.listUsers().pipe(
      map((rows) => rows.filter((u) => (u.role || '').toLowerCase().includes('agronom'))),
    );
  }

  createUser(body: CreateAdminUserBody): Observable<AdminUserDto> {
    return this.http.post<AdminUserDto>(`${this.base}/admin/users`, body);
  }

  deleteUser(userId: number): Observable<UserDeletionOperationDto> {
    return this.http.delete<UserDeletionOperationDto>(`${this.base}/admin/users/${userId}`);
  }

  getUserDeletionStatus(operationId: string): Observable<UserDeletionOperationDto> {
    return this.http.get<UserDeletionOperationDto>(
      `${this.base}/admin/users/deletion-operations/${operationId}`,
    );
  }

  getUser(userId: number): Observable<AdminUserDto> {
    return this.http.get<AdminUserDto>(`${this.base}/admin/users/${userId}`);
  }

  updateUser(
    userId: number,
    body: { fullName: string; email: string; username?: string },
  ): Observable<AdminUserDto> {
    return this.http.patch<AdminUserDto>(`${this.base}/admin/users/${userId}`, body);
  }

  // ── Subscriptions ──────────────────────────────────────
  createSubscription(
    userId: number,
    planType: PlanType | string,
  ): Observable<AdminSubscriptionDto> {
    return this.http.post<AdminSubscriptionDto>(`${this.base}/admin/subscriptions`, {
      userId,
      planType,
    });
  }

  getSubscriptionForUser(userId: number): Observable<AdminSubscriptionStatusDto> {
    return this.http
      .get<AdminSubscriptionStatusDto>(`${this.base}/admin/subscriptions/users/${userId}`)
      .pipe(
        map((subscription) => {
          if (
            !subscription ||
            typeof subscription.status !== 'string' ||
            !subscription.status.trim()
          ) {
            throw new Error('Subscription status is missing');
          }
          return { ...subscription, userId: subscription.userId ?? userId };
        }),
      );
  }

  listSubscriptionsForUsers(users: AdminUserDto[]): Observable<AdminSubscriptionDto[]> {
    const subscribable = users.filter((u) => !(u.role || '').toLowerCase().includes('admin'));
    return from(subscribable).pipe(
      mergeMap(
        (user) =>
          this.getSubscriptionForUser(user.id).pipe(
            map((subscription) => {
              if (subscription.userId !== user.id) {
                throw new Error('Subscription user ID does not match the requested user');
              }
              return subscription;
            }),
            catchError((error: unknown) =>
              error instanceof HttpErrorResponse && error.status === 404
                ? EMPTY
                : throwError(() => error),
            ),
          ),
        6,
      ),
      toArray(),
    );
  }

  processPayment(userId: number, amount: number): Observable<unknown> {
    return this.http.post(`${this.base}/admin/subscriptions/users/${userId}/payments`, {
      amount,
    });
  }

  /** Create subscription + payment when the target account has no subscription yet. */
  activateAccess(userId: number, planType: string, amount: number): Observable<unknown> {
    return this.createSubscription(userId, planType).pipe(
      switchMap(() => this.processPayment(userId, amount)),
    );
  }

  listSubscriptions(): Observable<AdminSubscriptionDto[]> {
    return this.http
      .get<AdminSubscriptionDto[]>(`${this.base}/admin/subscriptions`)
      .pipe(map((rows) => rows ?? []));
  }

  cancelSubscription(userId: number): Observable<unknown> {
    return this.http.post(`${this.base}/admin/subscriptions/cancel`, { userId });
  }

  listAllPayments(): Observable<AdminPaymentDto[]> {
    return this.http
      .get<AdminPaymentDto[]>(`${this.base}/admin/subscriptions/payments`)
      .pipe(map((rows) => rows ?? []));
  }

  listAdminPlans(): Observable<AdminPlanDto[]> {
    return this.http
      .get<AdminPlanDto[]>(`${this.base}/admin/subscriptions/plans`)
      .pipe(map((rows) => rows ?? []));
  }

  createAdminPlan(body: UpsertAdminPlanBody): Observable<AdminPlanDto> {
    return this.http.post<AdminPlanDto>(`${this.base}/admin/subscriptions/plans`, body);
  }

  updateAdminPlan(planId: string, body: UpsertAdminPlanBody): Observable<AdminPlanDto> {
    return this.http.patch<AdminPlanDto>(
      `${this.base}/admin/subscriptions/plans/${encodeURIComponent(planId)}`,
      body,
    );
  }

  deleteAdminPlan(planId: string): Observable<void> {
    return this.http.delete<void>(
      `${this.base}/admin/subscriptions/plans/${encodeURIComponent(planId)}`,
    );
  }

  // ── Plantations ────────────────────────────────────────
  listPlantations(): Observable<AdminPlantationDto[]> {
    return this.http
      .get<AdminPlantationDto[]>(`${this.base}/admin/plantations`)
      .pipe(map((rows) => rows ?? []));
  }

  getPlantation(id: number): Observable<AdminPlantationDetailDto> {
    return this.http.get<AdminPlantationDetailDto>(`${this.base}/admin/plantations/${id}`);
  }

  updatePlantation(
    id: number,
    body: {
      name: string;
      hectares: number;
      address: string;
      coordinates: string | null;
    },
  ): Observable<AdminPlantationDto> {
    return this.http.patch<AdminPlantationDto>(`${this.base}/plantations/${id}`, body);
  }

  /** Create an administrator-designated plantation owned by the selected PalmGrower. */
  createPlantation(body: {
    name: string;
    hectares: number;
    address: string;
    coordinates?: string;
    palmGrowerId?: number;
  }): Observable<AdminPlantationDto> {
    return this.http.post<AdminPlantationDto>(`${this.base}/plantations`, {
      name: body.name,
      hectares: body.hectares,
      address: body.address,
      coordinates: body.coordinates ?? '',
      ...(body.palmGrowerId ? { palmGrowerId: body.palmGrowerId } : {}),
    });
  }

  assignSector(
    plantationId: number,
    body: { iotDeviceMacAddress?: string | null; sectorName: string },
  ): Observable<SectorResponse> {
    return this.http.post<SectorResponse>(
      `${this.base}/admin/plantations/${plantationId}/sectors`,
      body,
    );
  }

  // ── Edge / IoT ─────────────────────────────────────────
  registerEdgeGateway(
    edgeMac: string,
    ownerUserId: number,
    monitoringZoneId = 1,
  ): Observable<GatewayRegistrationResponse> {
    return this.http.post<GatewayRegistrationResponse>(`${this.base}/admin/edge-gateways`, {
      edgeMac,
      ownerUserId,
      monitoringZoneId,
    });
  }

  registerIotDevice(
    gatewayMac: string,
    body: {
      iotMac: string;
      ownerUserId: number;
      plantationId: number;
      sectorId: number;
    },
  ): Observable<IotRegistrationResponse> {
    return this.http.post<IotRegistrationResponse>(
      `${this.base}/admin/edge-gateways/${encodeURIComponent(gatewayMac)}/iot-devices`,
      body,
    );
  }

  listAdminGateways(): Observable<AdminGatewayDto[]> {
    return this.http
      .get<AdminGatewayDto[]>(`${this.base}/admin/edge-gateways`)
      .pipe(map((rows) => rows ?? []));
  }

  getAdminGatewayDevices(gatewayMac: string): Observable<AdminGatewayDevicesDto> {
    return this.http.get<AdminGatewayDevicesDto>(
      `${this.base}/admin/edge-gateways/${encodeURIComponent(gatewayMac)}/devices`,
    );
  }

  deleteGateway(gatewayMac: string): Observable<unknown> {
    return this.http.delete(
      `${this.base}/admin/edge-gateways?mac=${encodeURIComponent(gatewayMac)}`,
    );
  }

  provisionIotDevice(iotMac: string): Observable<unknown> {
    return this.http.post(
      `${this.base}/admin/iot-devices/${encodeURIComponent(iotMac)}/provision`,
      {},
    );
  }

  revokeIotDevice(iotMac: string): Observable<unknown> {
    return this.http.post(
      `${this.base}/admin/iot-devices/${encodeURIComponent(iotMac)}/revoke`,
      {},
    );
  }

  updateIotDevice(
    iotMac: string,
    body: { plantationId: number; sectorId: number },
  ): Observable<AdminGatewayDeviceDto> {
    return this.http.patch<AdminGatewayDeviceDto>(
      `${this.base}/admin/iot-devices/${encodeURIComponent(iotMac)}`,
      body,
    );
  }

  deleteIotDevice(iotMac: string): Observable<void> {
    return this.http.delete<void>(
      `${this.base}/admin/iot-devices/${encodeURIComponent(iotMac)}`,
    );
  }

  deleteDeviceSensorReadings(deviceMac: string): Observable<{ deviceMac: string; deletedReadings: number }> {
    return this.http.delete<{ deviceMac: string; deletedReadings: number }>(
      `${this.base}/admin/devices/${encodeURIComponent(deviceMac)}/sensor-readings`,
    );
  }

  listAdminDeviceReadings(
    deviceMac: string,
    params: { from?: string; to?: string; page?: number; size?: number } = {},
  ): Observable<AdminSensorReadingDto[]> {
    const query = new URLSearchParams();
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    if (params.page !== undefined) query.set('page', String(params.page));
    if (params.size !== undefined) query.set('size', String(params.size));
    const suffix = query.size ? `?${query.toString()}` : '';
    return this.http
      .get<AdminSensorReadingDto[]>(
        `${this.base}/devices/${encodeURIComponent(deviceMac)}/sensor-readings${suffix}`,
      )
      .pipe(map((rows) => rows ?? []));
  }

  // ── Affiliations (admin designates agronomist ↔ plantation) ──
  createAffiliation(agronomistId: number, plantationId: number): Observable<AffiliationDto> {
    return this.http.post<AffiliationDto>(`${this.base}/agronomists/plantation-affiliations`, {
      agronomistId,
      plantationId,
    });
  }

  listAffiliationsByAgronomist(agronomistId: number): Observable<AffiliationDto[]> {
    return this.http
      .get<AffiliationDto[]>(`${this.base}/agronomists/${agronomistId}/plantation-affiliations`)
      .pipe(map((rows) => rows ?? []));
  }

  listPlantationAffiliations(plantationId: number): Observable<AffiliationDto[]> {
    return this.http
      .get<AffiliationDto[]>(`${this.base}/plantations/${plantationId}/agronomist-affiliations`)
      .pipe(map((rows) => rows ?? []));
  }

  detachAffiliation(agronomistId: number, plantationId: number): Observable<void> {
    return this.http.delete<void>(
      `${this.base}/agronomists/${agronomistId}/plantation-affiliations/${plantationId}`,
    );
  }

  deleteAdminPlantation(plantationId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/admin/plantations/${plantationId}`);
  }

  removeAdminSector(plantationId: number, sectorId: number): Observable<unknown> {
    return this.http.delete(
      `${this.base}/admin/plantations/${plantationId}/sectors/${sectorId}`,
    );
  }

  // ── Sensor Thresholds ──────────────────────────────────
  getAdminDeviceThresholds(deviceMac: string): Observable<AdminThresholdDto[]> {
    return this.http
      .get<AdminThresholdDto[]>(
        `${this.base}/admin/devices/${encodeURIComponent(deviceMac)}/thresholds`,
      )
      .pipe(map((rows) => rows ?? []));
  }

  updateAdminDeviceThreshold(
    deviceMac: string,
    body: { type: string; min: number; max: number; description?: string },
  ): Observable<unknown> {
    return this.http.patch(
      `${this.base}/admin/devices/${encodeURIComponent(deviceMac)}/thresholds`,
      body,
    );
  }

  // ── Alerts ─────────────────────────────────────────────
  listAllAlerts(): Observable<AdminAlertDto[]> {
    return this.http
      .get<AdminAlertDto[]>(`${this.base}/alerts`)
      .pipe(map((rows) => rows ?? []));
  }

  acknowledgeAlert(alertId: number): Observable<void> {
    return this.http.patch<void>(`${this.base}/alerts/${alertId}`, {});
  }

  // ── Field Visits & Inspections ─────────────────────────
  listFieldVisits(params?: { plantationId?: number; status?: string }): Observable<AdminFieldVisitDto[]> {
    const query = new URLSearchParams();
    if (params?.plantationId) query.set('plantationId', String(params.plantationId));
    if (params?.status) query.set('status', params.status);
    const suffix = query.size ? `?${query.toString()}` : '';
    return this.http
      .get<AdminFieldVisitDto[]>(`${this.base}/field/visits${suffix}`)
      .pipe(map((rows) => rows ?? []));
  }

  planFieldVisit(body: {
    plantationId: number;
    agronomistId: number;
    scheduledDate: string;
    objectives: string;
  }): Observable<AdminFieldVisitDto> {
    return this.http.post<AdminFieldVisitDto>(`${this.base}/field/visits`, body);
  }

  startFieldVisit(visitId: number, agronomistId: number): Observable<AdminFieldVisitDto> {
    return this.http.patch<AdminFieldVisitDto>(`${this.base}/field/visits/${visitId}/start`, {
      agronomistId,
    });
  }

  completeFieldVisit(visitId: number, agronomistId: number): Observable<AdminFieldVisitDto> {
    return this.http.patch<AdminFieldVisitDto>(`${this.base}/field/visits/${visitId}/complete`, {
      agronomistId,
    });
  }

  cancelFieldVisit(
    visitId: number,
    agronomistId: number,
    reason: string,
  ): Observable<AdminFieldVisitDto> {
    return this.http.patch<AdminFieldVisitDto>(`${this.base}/field/visits/${visitId}/cancel`, {
      agronomistId,
      reason,
    });
  }

  listInspectionsByPlantation(plantationId: number): Observable<AdminFieldInspectionDto[]> {
    return this.http
      .get<AdminFieldInspectionDto[]>(`${this.base}/field/plantations/${plantationId}/inspections`)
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
  ): Observable<AdminFieldInspectionDto> {
    return this.http.post<AdminFieldInspectionDto>(
      `${this.base}/field/visits/${visitId}/inspections`,
      body,
    );
  }

  // ── Field Interventions ────────────────────────────────
  listInterventionsByPlantation(plantationId: number): Observable<AdminFieldInterventionDto[]> {
    return this.http
      .get<AdminFieldInterventionDto[]>(
        `${this.base}/field/plantations/${plantationId}/interventions`,
      )
      .pipe(map((rows) => rows ?? []));
  }

  registerFieldIntervention(body: {
    plantationId: number;
    sectorId: number | null;
    registeredBy: number;
    performedBy: string;
    type: string;
    description: string;
    executionDate: string;
  }): Observable<AdminFieldInterventionDto> {
    return this.http.post<AdminFieldInterventionDto>(`${this.base}/field/interventions`, body);
  }

  verifyIntervention(
    id: number,
    agronomistId: number,
    notes: string,
  ): Observable<AdminFieldInterventionDto> {
    return this.http.patch<AdminFieldInterventionDto>(
      `${this.base}/field/interventions/${id}/verify`,
      { agronomistId, notes },
    );
  }

  rejectIntervention(
    id: number,
    agronomistId: number,
    notes: string,
  ): Observable<AdminFieldInterventionDto> {
    return this.http.patch<AdminFieldInterventionDto>(
      `${this.base}/field/interventions/${id}/reject`,
      { agronomistId, notes },
    );
  }

  // ── Technical Reports ──────────────────────────────────
  listReportsBySector(sectorId: number): Observable<AdminTechnicalReportDto[]> {
    return this.http
      .get<AdminTechnicalReportDto[]>(`${this.base}/sectors/${sectorId}/reports`)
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
  ): Observable<AdminTechnicalReportDto> {
    return this.http.post<AdminTechnicalReportDto>(
      `${this.base}/sectors/${sectorId}/reports`,
      body,
    );
  }

  publishReport(reportId: number): Observable<AdminTechnicalReportDto> {
    return this.http.patch<AdminTechnicalReportDto>(
      `${this.base}/reports/${reportId}/publication`,
      {},
    );
  }

  updateReportContent(
    reportId: number,
    body: { title: string; content: string; findings: string | null },
  ): Observable<AdminTechnicalReportDto> {
    return this.http.patch<AdminTechnicalReportDto>(`${this.base}/reports/${reportId}`, body);
  }

  deleteReport(reportId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/reports/${reportId}`);
  }

  // ── Field Deletes & Observations ───────────────────────
  deleteFieldVisit(visitId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/field/visits/${visitId}`);
  }

  deleteFieldInspection(inspectionId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/field/inspections/${inspectionId}`);
  }

  addInspectionObservation(
    inspectionId: number,
    observation: {
      description: string;
      category: string;
      severity: string;
      photoReferences: string[];
      observedAt: string;
    },
  ): Observable<AdminFieldInspectionDto> {
    return this.http.post<AdminFieldInspectionDto>(
      `${this.base}/field/inspections/${inspectionId}/observations`,
      { observation },
    );
  }

  deleteFieldIntervention(interventionId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/field/interventions/${interventionId}`);
  }

  // ── Recommendations ────────────────────────────────────
  listSectorRecommendations(sectorId: number): Observable<AdminRecommendationDto[]> {
    return this.http
      .get<AdminRecommendationDto[]>(`${this.base}/sectors/${sectorId}/recommendations`)
      .pipe(map((rows) => rows ?? []));
  }

  listGeneralRecommendations(): Observable<AdminRecommendationDto[]> {
    return this.http
      .get<AdminRecommendationDto[]>(`${this.base}/recommendations/general`)
      .pipe(map((rows) => rows ?? []));
  }

  createSectorRecommendation(
    sectorId: number,
    body: { agronomistId: number; content: string; reportId?: number | null },
  ): Observable<AdminRecommendationDto> {
    return this.http.post<AdminRecommendationDto>(
      `${this.base}/sectors/${sectorId}/recommendations`,
      body,
    );
  }

  createGeneralRecommendation(body: {
    agronomistId: number;
    content: string;
    reportId?: number | null;
  }): Observable<AdminRecommendationDto> {
    return this.http.post<AdminRecommendationDto>(`${this.base}/recommendations/general`, body);
  }

  updateRecommendationContent(
    recommendationId: number,
    content: string,
  ): Observable<AdminRecommendationDto> {
    return this.http.patch<AdminRecommendationDto>(
      `${this.base}/recommendations/${recommendationId}`,
      { content },
    );
  }

  approveRecommendation(recommendationId: number): Observable<AdminRecommendationDto> {
    return this.http.patch<AdminRecommendationDto>(
      `${this.base}/recommendations/${recommendationId}/approval`,
      {},
    );
  }

  publishRecommendation(recommendationId: number): Observable<AdminRecommendationDto> {
    return this.http.patch<AdminRecommendationDto>(
      `${this.base}/recommendations/${recommendationId}/publication`,
      {},
    );
  }

  deleteRecommendation(recommendationId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/recommendations/${recommendationId}`);
  }
}
