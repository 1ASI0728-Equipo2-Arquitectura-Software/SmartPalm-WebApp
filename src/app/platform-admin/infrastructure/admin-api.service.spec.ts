import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { AdminApiService } from './admin-api.service';

describe('AdminApiService — ownership and one-time credentials', () => {
  let service: AdminApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [AdminApiService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AdminApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('queries the target user subscription through the administrator endpoint', () => {
    service.getSubscriptionForUser(10).subscribe((response) => {
      expect(response.userId).toBe(10);
      expect(response.status).toBe('Active');
    });

    const request = http.expectOne(`${environment.apiUrl}/admin/subscriptions/users/10`);
    expect(request.request.method).toBe('GET');
    request.flush({ userId: 10, status: 'Active' });
  });

  it('associates subscriptions through individual user endpoints and treats only 404 as no subscription', () => {
    const next = vi.fn();
    service
      .listSubscriptionsForUsers([
        {
          id: 7,
          username: 'grower',
          fullName: 'Grower',
          email: 'g@example.com',
          role: 'PalmGrower',
        },
        { id: 8, username: 'agro', fullName: 'Agro', email: 'a@example.com', role: 'Agronomist' },
      ])
      .subscribe(next);
    http
      .expectOne(`${environment.apiUrl}/admin/subscriptions/users/8`)
      .flush({ message: 'Not found' }, { status: 404, statusText: 'Not Found' });
    http
      .expectOne(`${environment.apiUrl}/admin/subscriptions/users/7`)
      .flush({ userId: 7, planType: 'Harvest', status: 'Active' });
    expect(next).toHaveBeenCalledWith([{ userId: 7, planType: 'Harvest', status: 'Active' }]);
    http.expectNone(`${environment.apiUrl}/admin/subscriptions`);
  });

  it('propagates subscription authorization errors instead of claiming no plan', () => {
    const error = vi.fn();
    service
      .listSubscriptionsForUsers([
        {
          id: 7,
          username: 'grower',
          fullName: 'Grower',
          email: 'g@example.com',
          role: 'PalmGrower',
        },
      ])
      .subscribe({ error });
    http
      .expectOne(`${environment.apiUrl}/admin/subscriptions/users/7`)
      .flush({}, { status: 403, statusText: 'Forbidden' });
    expect(error).toHaveBeenCalledOnce();
  });

  it('rejects a subscription whose returned user ID differs from the requested user', () => {
    const error = vi.fn();
    service
      .listSubscriptionsForUsers([
        {
          id: 7,
          username: 'grower',
          fullName: 'Grower',
          email: 'g@example.com',
          role: 'PalmGrower',
        },
      ])
      .subscribe({ error });
    http
      .expectOne(`${environment.apiUrl}/admin/subscriptions/users/7`)
      .flush({ userId: 8, status: 'Active' });
    expect(error).toHaveBeenCalledOnce();
  });

  it('updates the chosen plantation via the documented endpoint', () => {
    service
      .updatePlantation(10, { name: 'Finca', hectares: 12, address: 'Pucallpa', coordinates: null })
      .subscribe();
    const request = http.expectOne(`${environment.apiUrl}/plantations/10`);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({
      name: 'Finca',
      hectares: 12,
      address: 'Pucallpa',
      coordinates: null,
    });
    request.flush({ id: 10 });
  });

  it('cancels the target user subscription through the administrator endpoint', () => {
    const next = vi.fn();
    service.cancelSubscription(10).subscribe(next);

    const request = http.expectOne(`${environment.apiUrl}/admin/subscriptions/cancel`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ userId: 10 });
    const response = { status: 'Cancelled' };
    request.flush(response);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(response);
  });

  it('registers a gateway through the administrator route', () => {
    service.registerEdgeGateway('AA:BB:CC:00:00:01', 10, 1).subscribe();

    const request = http.expectOne(`${environment.apiUrl}/admin/edge-gateways`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      edgeMac: 'AA:BB:CC:00:00:01',
      ownerUserId: 10,
      monitoringZoneId: 1,
    });
    request.flush({
      gatewayMac: 'AA:BB:CC:00:00:01',
      ownerUserId: 10,
      cloudKey: 'one-time-cloud-key',
      createdAt: new Date().toISOString(),
    });
  });

  it('registers an IoT device with the selected ownership context', () => {
    service
      .registerIotDevice('AA:BB:CC:00:00:01', {
        iotMac: 'AA:BB:CC:DD:EE:01',
        ownerUserId: 10,
        plantationId: 20,
        sectorId: 30,
      })
      .subscribe();

    const request = http.expectOne(
      `${environment.apiUrl}/admin/edge-gateways/AA%3ABB%3ACC%3A00%3A00%3A01/iot-devices`,
    );
    expect(request.request.method).toBe('POST');
    expect(request.request.body.ownerUserId).toBe(10);
    expect(request.request.body.plantationId).toBe(20);
    expect(request.request.body.sectorId).toBe(30);
    request.flush({
      iotMac: 'AA:BB:CC:DD:EE:01',
      ownerUserId: 10,
      plantationId: 20,
      sectorId: 30,
      bootstrapKey: 'one-time-bootstrap-key',
      createdAt: new Date().toISOString(),
    });
  });

  it('lists administrator gateways and returns the response', () => {
    const next = vi.fn();
    service.listAdminGateways().subscribe(next);

    const request = http.expectOne(`${environment.apiUrl}/admin/edge-gateways`);
    expect(request.request.method).toBe('GET');
    const gateways = [{ mac: 'AA:BB:CC:00:00:01', isConnected: true, status: 'Active' }];
    request.flush(gateways);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(gateways);
  });

  it('returns an empty gateway list when the response is null', () => {
    const next = vi.fn();
    service.listAdminGateways().subscribe(next);

    const request = http.expectOne(`${environment.apiUrl}/admin/edge-gateways`);
    expect(request.request.method).toBe('GET');
    request.flush(null);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith([]);
  });

  it('retrieves gateway devices with an escaped MAC in the route', () => {
    const next = vi.fn();
    service.getAdminGatewayDevices('AA:BB/CC?DD%EE').subscribe(next);

    const request = http.expectOne(
      `${environment.apiUrl}/admin/edge-gateways/AA%3ABB%2FCC%3FDD%25EE/devices`,
    );
    expect(request.request.method).toBe('GET');
    const response = {
      gatewayMac: 'AA:BB/CC?DD%EE',
      devices: [
        {
          deviceMac: '11:22:33:44:55:66',
          ownerUserId: 10,
          plantationId: 20,
          sectorId: 30,
          isProvisioned: true,
          isActive: true,
        },
      ],
    };
    request.flush(response);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(response);
  });

  it('deletes a gateway with an escaped MAC in the query', () => {
    const next = vi.fn();
    service.deleteGateway('AA:BB/CC?DD%EE').subscribe(next);

    const request = http.expectOne(
      `${environment.apiUrl}/admin/edge-gateways?mac=AA%3ABB%2FCC%3FDD%25EE`,
    );
    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toBeNull();
    request.flush(null);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(null);
  });

  it.each(['provision', 'revoke'] as const)(
    '%ss an IoT device using an escaped MAC and an empty body',
    (action) => {
      const next = vi.fn();
      const operation =
        action === 'provision'
          ? service.provisionIotDevice('AA:BB/CC?DD%EE')
          : service.revokeIotDevice('AA:BB/CC?DD%EE');
      operation.subscribe(next);

      const request = http.expectOne(
        `${environment.apiUrl}/admin/iot-devices/AA%3ABB%2FCC%3FDD%25EE/${action}`,
      );
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({});
      const response = { status: action === 'provision' ? 'Provisioned' : 'Revoked' };
      request.flush(response);
      expect(next).toHaveBeenCalledOnce();
      expect(next).toHaveBeenCalledWith(response);
    },
  );

  it('lists device readings without filters and escapes the device MAC', () => {
    const next = vi.fn();
    service.listAdminDeviceReadings('AA:BB/CC?DD%EE').subscribe(next);

    const request = http.expectOne(
      `${environment.apiUrl}/devices/AA%3ABB%2FCC%3FDD%25EE/sensor-readings`,
    );
    expect(request.request.method).toBe('GET');
    const readings = [
      {
        edgeDeviceMacAddress: '11:22:33:44:55:66',
        iotDeviceMacAddress: 'AA:BB/CC?DD%EE',
        sensorType: 'temperature',
        value: 25.5,
        unit: 'C',
        measuredAt: '2026-01-02T03:04:05Z',
      },
    ];
    request.flush(readings);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(readings);
  });

  it('returns an empty reading list when the response is null', () => {
    const next = vi.fn();
    service.listAdminDeviceReadings('AA:BB').subscribe(next);

    const request = http.expectOne(`${environment.apiUrl}/devices/AA%3ABB/sensor-readings`);
    expect(request.request.method).toBe('GET');
    request.flush(null);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith([]);
  });

  it('encodes reading date filters and retains page zero and size', () => {
    const next = vi.fn();
    service
      .listAdminDeviceReadings('AA:BB', {
        from: '2026-01-02T03:04:05+05:30',
        to: '2026-01-03T03:04:05Z',
        page: 0,
        size: 25,
      })
      .subscribe(next);

    const request = http.expectOne(
      `${environment.apiUrl}/devices/AA%3ABB/sensor-readings` +
        '?from=2026-01-02T03%3A04%3A05%2B05%3A30&to=2026-01-03T03%3A04%3A05Z&page=0&size=25',
    );
    expect(request.request.method).toBe('GET');
    request.flush([]);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith([]);
  });

  it('propagates HTTP errors from administrator operations', () => {
    const next = vi.fn();
    const error = vi.fn();
    service.revokeIotDevice('AA:BB').subscribe({ next, error });

    const request = http.expectOne(`${environment.apiUrl}/admin/iot-devices/AA%3ABB/revoke`);
    expect(request.request.method).toBe('POST');
    request.flush({ message: 'Device not found' }, { status: 404, statusText: 'Not Found' });
    expect(next).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce();
    expect(error.mock.calls[0][0]).toMatchObject({
      status: 404,
      error: { message: 'Device not found' },
    });
  });

  it('starts and polls a user deletion operation through the administrator endpoints', () => {
    service.deleteUser(10).subscribe((response) => expect(response.status).toBe('Pending'));
    const deleteRequest = http.expectOne(`${environment.apiUrl}/admin/users/10`);
    expect(deleteRequest.request.method).toBe('DELETE');
    deleteRequest.flush({
      operationId: 'operation-1',
      userId: 10,
      status: 'Pending',
      expectedServices: 7,
      completedServices: 1,
      requestedAt: new Date().toISOString(),
    });

    service
      .getUserDeletionStatus('operation-1')
      .subscribe((response) => expect(response.status).toBe('Completed'));
    const statusRequest = http.expectOne(
      `${environment.apiUrl}/admin/users/deletion-operations/operation-1`,
    );
    expect(statusRequest.request.method).toBe('GET');
    statusRequest.flush({
      operationId: 'operation-1',
      status: 'Completed',
      expectedServices: 7,
      completedServices: 7,
      requestedAt: new Date().toISOString(),
    });
  });
});
