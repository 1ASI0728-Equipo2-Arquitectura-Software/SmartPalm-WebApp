import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { EMPTY, forkJoin, of, Subject, throwError, timer } from 'rxjs';
import { catchError, finalize, map, switchMap, tap, throwIfEmpty } from 'rxjs/operators';
import {
  AdminApiService,
  AdminGatewayDeviceDto,
  AdminPlantationDetailDto,
  AdminPlantationDto,
  AdminSensorReadingDto,
  AdminSubscriptionDto,
  AdminThresholdDto,
  AdminUserDto,
} from '../../../infrastructure/admin-api.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

interface AdminFieldDevice extends AdminGatewayDeviceDto {
  gatewayMac: string;
  gatewayStatus: string;
  isConnected: boolean;
  ownerName: string;
  ownerUsername: string;
  plantationName: string;
  sectorName: string;
  plantationDetailError: string;
}

const nonBlank = Validators.pattern(/\S/);
const positiveInteger = (control: AbstractControl) =>
  Number.isInteger(control.value) && control.value > 0 ? null : { positiveInteger: true };
const positiveArea = (control: AbstractControl) =>
  typeof control.value === 'number' && Number.isFinite(control.value) && control.value >= 0.1
    ? null : { positiveArea: true };

@Component({
  selector: 'app-admin-field',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './admin-field.component.html',
})
export class AdminFieldComponent implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly fb = inject(FormBuilder);
  private readonly t = inject(TranslationService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly plantations = signal<AdminPlantationDto[]>([]);
  readonly growers = signal<AdminUserDto[]>([]);
  readonly subscriptions = signal<AdminSubscriptionDto[]>([]);
  readonly devices = signal<AdminFieldDevice[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly log = signal<string[]>([]);
  /** Raw one-time credentials are kept only in component memory for physical setup. */
  readonly gatewayCloudKey = signal('');
  readonly iotBootstrapKey = signal('');
  readonly selectedGrowerId = signal<number | null>(null);
  readonly selectedDevice = signal<AdminFieldDevice | null>(null);
  readonly readings = signal<AdminSensorReadingDto[]>([]);
  readonly readingsLoading = signal(false);
  readonly readingsError = signal('');
  readonly thresholds = signal<AdminThresholdDto[]>([]);
  readonly thresholdsLoading = signal(false);
  readonly thresholdsError = signal('');
  readonly editingThresholdType = signal<string | null>(null);
  readonly savingThreshold = signal(false);
  readonly thresholdForm = this.fb.nonNullable.group({
    min: [0, [Validators.required]],
    max: [100, [Validators.required]],
    description: [''],
  });
  private readonly readingRequests = new Subject<string>();

  readonly activeGrowers = computed(() => {
    const activeIds = new Set(this.subscriptions()
      .filter((subscription) => (subscription.status || '').toLowerCase() === 'active')
      .map((subscription) => subscription.userId));
    return this.growers().filter((grower) => activeIds.has(grower.id));
  });

  readonly availablePlantations = computed(() => {
    const growerId = this.selectedGrowerId();
    return this.plantations().filter((plantation) =>
      growerId === null || (plantation.palmGrowerId ?? plantation.ownerId) === growerId);
  });

  readonly deviceGroups = computed(() => {
    const filterId = this.selectedGrowerId();
    const groups = new Map<number, { ownerId: number; ownerName: string; ownerUsername: string; devices: AdminFieldDevice[] }>();
    for (const device of this.devices()) {
      if (filterId !== null && device.ownerUserId !== filterId) continue;
      let group = groups.get(device.ownerUserId);
      if (!group) {
        group = { ownerId: device.ownerUserId, ownerName: device.ownerName, ownerUsername: device.ownerUsername, devices: [] };
        groups.set(device.ownerUserId, group);
      }
      group.devices.push(device);
    }
    return Array.from(groups.values());
  });

  readonly assigningMode = signal(false);
  readonly editingDeviceMac = signal<string | null>(null);
  readonly savingDeviceEdit = signal(false);

  readonly deviceEditForm = this.fb.nonNullable.group({
    plantationId: [0, [Validators.required, Validators.min(1)]],
    sectorId: [0, [Validators.required, Validators.min(1)]],
  });

  form = this.fb.nonNullable.group({
    plantationName: ['', [Validators.required, nonBlank]],
    hectares: [12, [Validators.required, positiveArea]],
    address: ['Pucallpa', [Validators.required, nonBlank]],
    ownerUserId: [0],
    sectorName: ['Sector Norte', [Validators.required, nonBlank]],
    iotMac: ['', [Validators.required, Validators.pattern(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i)]],
    gatewayMac: ['', [Validators.required, Validators.pattern(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i)]],
    monitoringZoneId: this.fb.control<number | null>(null, [Validators.required, positiveInteger]),
    existingPlantationId: [0],
  });

  ngOnInit(): void {
    const requestedUserId = Number(this.route.snapshot.queryParamMap.get('userId'));
    if (Number.isInteger(requestedUserId) && requestedUserId > 0) {
      this.selectedGrowerId.set(requestedUserId);
      this.form.patchValue({ ownerUserId: requestedUserId });
    }
    this.route.queryParamMap
      ?.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const view = params.get('view');
        const userId = Number(params.get('userId'));
        if (Number.isInteger(userId) && userId > 0 && this.selectedGrowerId() !== userId) {
          this.selectGrower(userId);
        }
        this.assigningMode.set(view === 'assign');
        if (view === 'assign') this.syncIotMacState();
      });
    this.readingRequests.pipe(
      switchMap((deviceMac) => deviceMac ? timer(0, 30_000).pipe(
        tap(() => {
          this.readingsLoading.set(true);
          this.readingsError.set('');
        }),
        switchMap(() => this.api.listAdminDeviceReadings(deviceMac, { size: 50 }).pipe(
          catchError((error) => {
            this.readingsError.set(getApiErrorMessage(error, this.t.translate('admin.field.readingsError')));
            return of([] as AdminSensorReadingDto[]);
          }),
          tap((rows) => {
            this.readings.set(rows);
            this.readingsLoading.set(false);
          }),
        )),
      ) : EMPTY),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();
    this.form.controls.existingPlantationId.valueChanges.pipe(
      tap((id) => this.syncPlantationValidators(id)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();
    this.syncIotMacState();
    this.form.controls.gatewayMac.valueChanges.pipe(
      tap(() => this.syncIotMacState()),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();
    this.reloadPlantations();
  }

  private syncIotMacState(): void {
    const gatewayValid =
      this.form.controls.gatewayMac.valid && this.form.controls.gatewayMac.value.trim().length > 0;
    if (gatewayValid) {
      if (this.form.controls.iotMac.disabled) this.form.controls.iotMac.enable({ emitEvent: false });
    } else if (this.form.controls.iotMac.enabled) {
      this.form.controls.iotMac.disable({ emitEvent: false });
    }
  }

  openAssignForGrower(growerId: number): void {
    this.selectGrower(growerId);
    this.assigningMode.set(true);
    this.syncIotMacState();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { userId: growerId, view: 'assign' },
    });
  }

  closeAssignMode(): void {
    this.assigningMode.set(false);
    this.reloadPlantations();
    const growerId = this.selectedGrowerId();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: growerId ? { userId: growerId } : {},
    });
  }

  startEditDevice(device: AdminFieldDevice): void {
    this.error.set('');
    this.success.set('');
    this.editingDeviceMac.set(device.deviceMac);
    this.deviceEditForm.reset({
      plantationId: device.plantationId,
      sectorId: device.sectorId,
    });
  }

  saveDeviceEdit(): void {
    const mac = this.editingDeviceMac();
    if (!mac || this.deviceEditForm.invalid) {
      this.deviceEditForm.markAllAsTouched();
      return;
    }
    const raw = this.deviceEditForm.getRawValue();
    this.savingDeviceEdit.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .updateIotDevice(mac, {
        plantationId: Number(raw.plantationId),
        sectorId: Number(raw.sectorId),
      })
      .pipe(finalize(() => this.savingDeviceEdit.set(false)))
      .subscribe({
        next: () => {
          this.editingDeviceMac.set(null);
          this.success.set(this.t.translate('admin.field.deviceUpdated'));
          this.reloadPlantations();
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.field.deviceUpdateError'))),
      });
  }

  deleteIotDeviceAndData(device: AdminFieldDevice): void {
    const confirmation = this.t
      .translate('admin.field.deleteDeviceConfirm')
      .replace('{{mac}}', device.deviceMac);
    if (typeof window !== 'undefined' && !window.confirm(confirmation)) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .deleteIotDevice(device.deviceMac)
      .pipe(
        switchMap(() =>
          this.api.deleteDeviceSensorReadings(device.deviceMac).pipe(catchError(() => of(null))),
        ),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: () => {
          if (this.selectedDevice()?.deviceMac === device.deviceMac) {
            this.selectedDevice.set(null);
            this.readings.set([]);
            this.readingRequests.next('');
          }
          this.success.set(this.t.translate('admin.field.deviceDeleted'));
          this.reloadPlantations();
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.field.deviceDeleteError'))),
      });
  }

  get title(): string {
    return this.t.translate('admin.field.title');
  }
  get subtitle(): string {
    return this.t.translate('admin.field.subtitle');
  }
  get plantationBlock(): string {
    return this.t.translate('admin.field.plantationBlock');
  }
  get devicesBlock(): string {
    return this.t.translate('admin.field.devicesBlock');
  }
  get existingLabel(): string {
    return this.t.translate('admin.field.existing');
  }
  get createNewLabel(): string {
    return this.t.translate('admin.field.createNew');
  }
  get nameLabel(): string {
    return this.t.translate('admin.field.name');
  }
  get hectaresLabel(): string {
    return this.t.translate('admin.field.hectares');
  }
  get addressLabel(): string {
    return this.t.translate('admin.field.address');
  }
  get ownerLabel(): string {
    return this.t.translate('admin.field.owner');
  }
  get sectorNameLabel(): string {
    return this.t.translate('admin.field.sectorName');
  }
  get iotMacLabel(): string {
    return this.t.translate('admin.field.iotMac');
  }
  get gatewayMacLabel(): string {
    return this.t.translate('admin.field.gatewayMac');
  }
  get zoneIdLabel(): string {
    return this.t.translate('admin.field.zoneId');
  }
  get logTitle(): string {
    return this.t.translate('admin.field.logTitle');
  }
  get submitLabel(): string {
    return this.saving()
      ? this.t.translate('admin.field.running')
      : this.t.translate('admin.field.run');
  }
  get fieldHint(): string {
    return this.t.translate('admin.field.hint');
  }

  tr(key: string): string {
    return this.t.translate(key);
  }

  get provisionHelp(): string {
    const key = 'admin.field.provisionHelp';
    const help = this.t.translate(key);
    return help && help !== key ? help.trim() : '';
  }

  private pushLog(line: string): void {
    this.log.update((rows) => [...rows, line]);
  }

  private ensureActiveSubscription(ownerUserId: number) {
    if (!Number.isInteger(ownerUserId) || ownerUserId <= 0) {
      return throwError(() => new Error(this.t.translate('admin.field.ownerRequired')));
    }
    return this.api.getSubscriptionForUser(ownerUserId).pipe(
      throwIfEmpty(() => new Error(this.t.translate('admin.field.subscriptionInactive'))),
      switchMap((subscription) => {
        if ((subscription?.status || '').toLowerCase() !== 'active' || subscription.userId !== ownerUserId) {
          throw new Error(this.t.translate('admin.field.subscriptionInactive'));
        }
        return of(undefined);
      }),
    );
  }

  copyKey(value: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
    }
  }

  acknowledgeCredentials(): void {
    this.gatewayCloudKey.set('');
    this.iotBootstrapKey.set('');
  }

  private syncPlantationValidators(plantationId: number): void {
    const isNew = plantationId <= 0;
    const fields = [this.form.controls.plantationName, this.form.controls.address];
    for (const field of fields) {
      field.setValidators(isNew ? [Validators.required, nonBlank] : []);
      field.updateValueAndValidity({ emitEvent: false });
    }
    this.form.controls.hectares.setValidators(isNew ? [Validators.required, positiveArea] : []);
    this.form.controls.hectares.updateValueAndValidity({ emitEvent: false });
  }

  selectGrower(userId: number): void {
    this.selectedGrowerId.set(userId || null);
    this.form.patchValue({ ownerUserId: userId || 0, existingPlantationId: 0 });
    if (userId && this.selectedDevice()?.ownerUserId !== userId) this.closeReadings();
  }

  selectDevice(device: AdminFieldDevice): void {
    this.selectedDevice.set(device);
    this.readings.set([]);
    this.readingsError.set('');
    this.readingsLoading.set(false);
    this.editingThresholdType.set(null);
    this.readingRequests.next(device.deviceMac);
    this.loadThresholds(device.deviceMac);
  }

  closeReadings(): void {
    this.selectedDevice.set(null);
    this.readings.set([]);
    this.readingsError.set('');
    this.readingsLoading.set(false);
    this.thresholds.set([]);
    this.thresholdsError.set('');
    this.thresholdsLoading.set(false);
    this.editingThresholdType.set(null);
    this.readingRequests.next('');
  }

  private loadThresholds(deviceMac: string): void {
    if (typeof this.api.getAdminDeviceThresholds !== 'function') {
      this.thresholds.set([]);
      return;
    }
    this.thresholdsLoading.set(true);
    this.thresholdsError.set('');
    this.api
      .getAdminDeviceThresholds(deviceMac)
      .pipe(
        catchError((err) => {
          this.thresholdsError.set(
            getApiErrorMessage(err, this.t.translate('admin.field.thresholdError')),
          );
          return of([] as AdminThresholdDto[]);
        }),
        finalize(() => this.thresholdsLoading.set(false)),
      )
      .subscribe((rows) => {
        if (this.selectedDevice()?.deviceMac === deviceMac) {
          this.thresholds.set(rows);
        }
      });
  }

  startEditThreshold(item: AdminThresholdDto): void {
    this.error.set('');
    this.success.set('');
    this.thresholdsError.set('');
    this.editingThresholdType.set(item.type);
    this.thresholdForm.reset({
      min: item.min,
      max: item.max,
      description: item.description || '',
    });
  }

  saveThreshold(device: AdminFieldDevice): void {
    const type = this.editingThresholdType();
    if (!type || this.thresholdForm.invalid || this.savingThreshold()) {
      this.thresholdForm.markAllAsTouched();
      return;
    }
    const raw = this.thresholdForm.getRawValue();
    this.savingThreshold.set(true);
    this.error.set('');
    this.success.set('');
    this.thresholdsError.set('');
    this.api
      .updateAdminDeviceThreshold(device.deviceMac, {
        type,
        min: Number(raw.min),
        max: Number(raw.max),
        description: raw.description.trim(),
      })
      .pipe(finalize(() => this.savingThreshold.set(false)))
      .subscribe({
        next: () => {
          this.editingThresholdType.set(null);
          this.success.set(this.t.translate('admin.field.thresholdSaved'));
          this.loadThresholds(device.deviceMac);
        },
        error: (err) => {
          this.thresholdsError.set(
            getApiErrorMessage(err, this.t.translate('admin.field.thresholdError')),
          );
        },
      });
  }

  userName(userId: number): string {
    const user = this.growers().find((grower) => grower.id === userId);
    return user?.fullName || user?.username || String(userId);
  }

  provisionDevice(device: AdminFieldDevice): void {
    const help = this.provisionHelp;
    if (device.isProvisioned || this.saving() || !help) return;
    const confirmation = `${this.t.translate('admin.field.provisionConfirm').replace('{{mac}}', device.deviceMac)}\n\n${help}`;
    if (typeof window !== 'undefined' && !window.confirm(confirmation)) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.ensureActiveSubscription(device.ownerUserId)
      .pipe(switchMap(() => this.api.provisionIotDevice(device.deviceMac)), finalize(() => {
        this.saving.set(false);
        this.reloadPlantations(false);
      }))
      .subscribe({
        next: () => this.success.set(this.t.translate('admin.field.provisionSubmitted')),
        error: (error) => this.error.set(getApiErrorMessage(error, this.t.translate('admin.field.actionError'))),
      });
  }

  revokeDevice(device: AdminFieldDevice): void {
    if (!device.isActive || this.saving()) return;
    const confirmation = this.t.translate('admin.field.revokeConfirm').replace('{{mac}}', device.deviceMac);
    if (typeof window !== 'undefined' && !window.confirm(confirmation)) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.ensureActiveSubscription(device.ownerUserId)
      .pipe(switchMap(() => this.api.revokeIotDevice(device.deviceMac)), finalize(() => {
        this.saving.set(false);
        this.reloadPlantations(false);
      }))
      .subscribe({
        next: () => this.success.set(this.t.translate('admin.field.revokeSubmitted')),
        error: (error) => this.error.set(getApiErrorMessage(error, this.t.translate('admin.field.actionError'))),
      });
  }

  deleteGateway(device: AdminFieldDevice): void {
    const confirmation = this.t.translate('admin.field.deleteGatewayConfirm').replace('{{mac}}', device.gatewayMac);
    if (this.saving() || (typeof window !== 'undefined' && !window.confirm(confirmation))) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.ensureActiveSubscription(device.ownerUserId)
      .pipe(switchMap(() => this.api.deleteGateway(device.gatewayMac)), finalize(() => {
        this.saving.set(false);
        this.reloadPlantations(false);
      }))
      .subscribe({
        next: () => this.success.set(this.t.translate('admin.field.gatewayDeleted')),
        error: (error) => this.error.set(getApiErrorMessage(error, this.t.translate('admin.field.actionError'))),
      });
  }

  reloadPlantations(clearError = true): void {
    this.loading.set(true);
    if (clearError) this.error.set('');
    forkJoin({
      plantations: this.api.listPlantations(),
      growersAndSubscriptions: this.api.listGrowers().pipe(
        switchMap((growers) => this.api.listSubscriptionsForUsers(growers).pipe(
          map((subscriptions) => ({ growers, subscriptions })),
        )),
      ),
      gateways: this.api.listAdminGateways(),
    })
      .pipe(switchMap((data) => {
        const { growers, subscriptions } = data.growersAndSubscriptions;
        const devices$ = data.gateways.length
          ? forkJoin(data.gateways.map((gateway) => this.api.getAdminGatewayDevices(gateway.mac).pipe(
            map((result) => (result.devices || []).map((device) => {
              const owner = growers.find((grower) => grower.id === device.ownerUserId);
              return {
                ...device,
                gatewayMac: gateway.mac,
                gatewayStatus: gateway.status,
                isConnected: gateway.isConnected,
                ownerName: owner?.fullName || owner?.username || String(device.ownerUserId),
                ownerUsername: owner?.username || '',
                plantationName: '',
                sectorName: '',
                plantationDetailError: '',
              } satisfies AdminFieldDevice;
            })),
          )))
          : of([]);
        return devices$.pipe(switchMap((groups) => {
          const devices = groups.flat();
          const plantationIds = [...new Set(devices.map((device) => device.plantationId))];
          const details$ = plantationIds.length ? forkJoin(plantationIds.map((id) =>
            this.api.getPlantation(id).pipe(
              throwIfEmpty(() => new Error(this.t.translate('admin.field.inventoryError'))),
              map((detail) => {
                if (!detail || detail.id !== id) throw new Error(this.t.translate('admin.field.inventoryError'));
                return { id, detail, error: '' };
              }),
              catchError((error) => of({ id, detail: null as AdminPlantationDetailDto | null,
                error: getApiErrorMessage(error, this.t.translate('admin.field.inventoryError')) })),
            ),
          )) : of([]);
          return details$.pipe(map((details) => {
            const detailsById = new Map(details.map((item) => [item.id, item]));
            return {
              plantations: data.plantations, growers, subscriptions,
              devices: devices.map((device) => {
                const result = detailsById.get(device.plantationId);
                const sector = result?.detail?.sectors?.find((item) => item.id === device.sectorId);
                return { ...device, plantationName: result?.detail?.name?.trim() || '',
                  sectorName: sector?.name?.trim() || sector?.sectorName?.trim() || '',
                  plantationDetailError: result?.error || '' };
              }),
            };
          }));
        }));
      }), finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ plantations, growers, subscriptions, devices }) => {
          const currentPlantationId = this.form.controls.existingPlantationId.value;
          const previousPlantation = this.plantations().find((plantation) => plantation.id === currentPlantationId);
          this.plantations.set(plantations);
          this.growers.set(growers);
          this.subscriptions.set(subscriptions);
          this.devices.set(devices);
          const currentDevice = this.selectedDevice();
          if (currentDevice) {
            const refreshedDevice = devices.find((device) => device.deviceMac === currentDevice.deviceMac);
            if (refreshedDevice && refreshedDevice.ownerUserId === currentDevice.ownerUserId) this.selectedDevice.set(refreshedDevice);
            else this.closeReadings();
          }
          const currentPlantation = this.availablePlantations().find((plantation) => plantation.id === currentPlantationId);
          const previousOwner = previousPlantation?.palmGrowerId ?? previousPlantation?.ownerId;
          const currentOwner = currentPlantation?.palmGrowerId ?? currentPlantation?.ownerId;
          if (currentPlantationId && (!currentPlantation || previousOwner !== currentOwner)) {
            this.form.patchValue({ existingPlantationId: 0 });
          }
        },
        error: (error) => {
          if (!this.error()) this.error.set(getApiErrorMessage(error, this.t.translate('admin.field.inventoryError')));
        },
      });
  }

  runSetup(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const selectedGrowerId = this.selectedGrowerId();
    const selectedPlantation = v.existingPlantationId > 0
      ? this.availablePlantations().find((plantation) => plantation.id === v.existingPlantationId)
      : undefined;
    if (v.existingPlantationId > 0 && !selectedPlantation) {
      this.error.set(this.t.translate('admin.field.error'));
      return;
    }
    if (v.existingPlantationId <= 0 && !v.ownerUserId) {
      this.error.set(this.t.translate('admin.field.ownerRequired'));
      return;
    }
    if (v.existingPlantationId <= 0 && selectedGrowerId !== null && v.ownerUserId !== selectedGrowerId) {
      this.error.set(this.t.translate('admin.field.ownerRequired'));
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.log.set([]);
    this.gatewayCloudKey.set('');
    this.iotBootstrapKey.set('');

    const ensurePlantation$ = v.existingPlantationId > 0
      ? this.api.getPlantation(v.existingPlantationId).pipe(
        switchMap((plantation) => {
          const ownerUserId = plantation.palmGrowerId ?? plantation.ownerId ?? 0;
          if (!ownerUserId) throw new Error(this.t.translate('admin.field.ownerRequired'));
          const listedOwner = selectedPlantation?.palmGrowerId ?? selectedPlantation?.ownerId;
          if (plantation.id !== selectedPlantation?.id || (listedOwner != null && ownerUserId !== listedOwner)
            || (selectedGrowerId !== null && ownerUserId !== selectedGrowerId)) {
            throw new Error(this.t.translate('admin.field.error'));
          }
          return this.ensureActiveSubscription(ownerUserId).pipe(
            map(() => {
              this.pushLog(this.t.translate('admin.field.log.reusePlantation').replace('{{id}}', String(plantation.id)));
              return plantation;
            }),
          );
        }),
      )
      : this.ensureActiveSubscription(Number(v.ownerUserId)).pipe(
        switchMap(() => this.api.createPlantation({
          name: v.plantationName.trim(),
          hectares: v.hectares,
          address: v.address.trim(),
          palmGrowerId: Number(v.ownerUserId),
        })),
        map((plantation) => {
          if ((plantation.palmGrowerId ?? plantation.ownerId) !== Number(v.ownerUserId)) {
            throw new Error(this.t.translate('admin.field.ownerRequired'));
          }
          this.pushLog(this.t.translate('admin.field.log.createdPlantation').replace('{{id}}', String(plantation.id)));
          return plantation;
        }),
      );

    ensurePlantation$
      .pipe(
        switchMap((plantation) => {
          const plantationId = plantation.id;
          const ownerUserId = plantation.palmGrowerId ?? plantation.ownerId ?? 0;
          if (!ownerUserId) {
            throw new Error(this.t.translate('admin.field.ownerRequired'));
          }
          return this.ensureActiveSubscription(ownerUserId).pipe(
            switchMap(() => {
              return this.api
                .assignSector(plantationId, {
                  // The sector exists independently; the IoT is linked in DeviceService.
                  iotDeviceMacAddress: null,
                  sectorName: v.sectorName.trim(),
                })
                .pipe(
                  catchError((e) => {
                    this.pushLog(
                      `${this.t.translate('admin.field.log.sectorSkip')} ${getApiErrorMessage(e, '')}`.trim(),
                    );
                    throw e;
                  }),
                  switchMap((sector) => {
                    if (!sector.id) {
                      throw new Error('The sector registration did not return a sector id.');
                    }
                    this.pushLog(this.t.translate('admin.field.log.sectorOk'));
                    return this.api
                      .registerEdgeGateway(v.gatewayMac.trim(), ownerUserId, Number(v.monitoringZoneId))
                      .pipe(
                        catchError((e) => {
                          this.pushLog(
                            `${this.t.translate('admin.field.log.gatewaySkip')} ${getApiErrorMessage(e, '')}`.trim(),
                          );
                          throw e;
                        }),
                        map((gateway) => {
                          this.gatewayCloudKey.set(gateway.cloudKey);
                          this.pushLog(this.t.translate('admin.field.log.gatewayOk'));
                          return { plantationId, ownerUserId, sectorId: sector.id };
                        }),
                      );
                  }),
                  switchMap((context) => {
                    return this.api
                      .registerIotDevice(v.gatewayMac.trim(), {
                        iotMac: v.iotMac.trim(),
                        ownerUserId: context.ownerUserId,
                        plantationId: context.plantationId,
                        sectorId: context.sectorId,
                      })
                      .pipe(
                        catchError((e) => {
                          this.pushLog(
                            `${this.t.translate('admin.field.log.iotSkip')} ${getApiErrorMessage(e, '')}`.trim(),
                          );
                          throw e;
                        }),
                        map((iot) => {
                          this.iotBootstrapKey.set(iot.bootstrapKey);
                          this.pushLog(this.t.translate('admin.field.log.iotOk'));
                          return context.plantationId;
                        }),
                      );
                  }),
                );
            }),
          );
        }),
        finalize(() => {
          this.saving.set(false);
          this.reloadPlantations(false);
        }),
      )
      .subscribe({
        next: (plantationId) => {
          this.success.set(
            this.t
              .translate('admin.field.done')
              .replace('{{id}}', String(plantationId))
              .replace('{{mac}}', v.iotMac.trim()),
          );
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.field.error'))),
      });
  }
}
