import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, switchMap, tap, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { DeviceContext } from '../../../shared/domain/platform-contracts';
import { AuthService } from '../../../shared/infrastructure/auth.service';
import { EdgeGatewayService, GatewayDevice } from './edge-gateway-api.service';

export interface IotDeviceContext extends DeviceContext {
  gatewayMac: string;
  deviceMac: string;
  gatewayConnected?: boolean;
  /** True because this context is always resolved from the live API. */
  resolvedFromApi: true;
}

/**
 * Resolves all accessible gateways/devices and their ownership context from the API.
 * Prioritizes connected and provisioned active devices over unprovisioned ones,
 * and allows switching between multiple devices/plantations.
 */
@Injectable({ providedIn: 'root' })
export class IotDeviceContextService {
  private readonly edge = inject(EdgeGatewayService);
  private readonly auth = inject(AuthService);
  private cache: IotDeviceContext | null = null;
  private cachedUserId: string | null = null;

  readonly availableContexts = signal<IotDeviceContext[]>([]);

  private syncUserScope(): void {
    const currentId = this.auth.currentUser?.id ? String(this.auth.currentUser.id) : null;
    if (currentId !== this.cachedUserId) {
      this.cache = null;
      this.availableContexts.set([]);
      this.cachedUserId = currentId;
    }
  }

  private pickBestContext(contexts: IotDeviceContext[]): IotDeviceContext | null {
    if (!contexts.length) return null;
    return (
      contexts.find((c) => c.gatewayConnected && c.isActive && c.isProvisioned) ??
      contexts.find((c) => c.isActive && c.isProvisioned) ??
      contexts.find((c) => c.isActive) ??
      contexts[0]
    );
  }

  /** Cached resolve (refresh=false) or force re-fetch (refresh=true). */
  resolve(options?: { refresh?: boolean }): Observable<IotDeviceContext> {
    this.syncUserScope();

    if (this.cache && !options?.refresh) {
      return of(this.cache);
    }

    if (!environment.features.iotStatus && !environment.features.sensors) {
      return throwError(() => new Error('Live IoT monitoring is disabled.'));
    }

    const previousSelectedMac = this.cache?.deviceMac ?? null;

    return this.edge.listGateways().pipe(
      switchMap((gateways) => {
        if (!gateways.length) {
          this.availableContexts.set([]);
          return throwError(() => new Error('No registered edge gateways were found.'));
        }

        return forkJoin(
          gateways.map((gateway) =>
            this.edge.getDevices(gateway.mac).pipe(
              catchError(() => of({ gatewayMac: gateway.mac, devices: [] as GatewayDevice[] })),
              map((result) =>
                (result?.devices ?? []).map(
                  (device) =>
                    ({
                      gatewayMac: gateway.mac,
                      gatewayConnected: gateway.isConnected,
                      deviceMac: device.deviceMac,
                      iotMac: device.deviceMac,
                      ownerUserId: device.ownerUserId ?? 0,
                      plantationId: device.plantationId ?? 0,
                      sectorId: device.sectorId ?? 0,
                      isProvisioned: device.isProvisioned ?? false,
                      isActive: device.isActive ?? true,
                      provisionedAt: device.provisionedAt,
                      revokedAt: device.revokedAt,
                      resolvedFromApi: true,
                    }) satisfies IotDeviceContext,
                ),
              ),
            ),
          ),
        ).pipe(
          map((groups) => {
            const all = groups.flat().sort(
              (a, b) =>
                a.plantationId - b.plantationId ||
                a.sectorId - b.sectorId ||
                a.deviceMac.localeCompare(b.deviceMac),
            );
            this.availableContexts.set(all);
            if (!all.length) {
              throw new Error('No registered IoT devices were found for this account.');
            }
            const preserved = previousSelectedMac
              ? all.find((c) => c.deviceMac === previousSelectedMac && c.isActive)
              : undefined;
            return preserved ?? this.pickBestContext(all)!;
          }),
        );
      }),
      tap((ctx) => {
        this.cache = ctx;
      }),
      switchMap((ctx) =>
        ctx.isActive
          ? of(ctx)
          : throwError(() => new Error('The registered IoT device is inactive.')),
      ),
    );
  }

  selectContext(deviceMac: string): IotDeviceContext | null {
    this.syncUserScope();
    const match = this.availableContexts().find((c) => c.deviceMac === deviceMac);
    if (!match) return null;
    this.cache = match;
    return match;
  }

  clearCache(): void {
    this.cache = null;
    this.cachedUserId = null;
    this.availableContexts.set([]);
  }
}
