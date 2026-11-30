import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { EMPTY, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '../../../../i18n/translation.service';
import { AdminApiService } from '../../../infrastructure/admin-api.service';
import { AdminFieldComponent } from './admin-field.component';

describe('AdminFieldComponent', () => {
  const plantations = [
    { id: 11, name: 'North', palmGrowerId: 1 },
    { id: 22, name: 'South', ownerId: 2 },
    { id: 33, name: 'Unknown' },
  ];
  const growers = [
    { id: 1, username: 'one', fullName: 'First', email: '', role: 'grower' },
    { id: 2, username: 'two', fullName: 'Second', email: '', role: 'grower' },
  ];
  const gateway = { mac: 'AA:AA:AA:AA:AA:AA', status: 'online', isConnected: true };
  const device = {
    deviceMac: 'BB:BB:BB:BB:BB:BB',
    ownerUserId: 1,
    plantationId: 11,
    sectorId: 9,
    isProvisioned: false,
    isActive: true,
  };
  let api: {
    listPlantations: ReturnType<typeof vi.fn>;
    listGrowers: ReturnType<typeof vi.fn>;
    listSubscriptionsForUsers: ReturnType<typeof vi.fn>;
    listAdminGateways: ReturnType<typeof vi.fn>;
    getAdminGatewayDevices: ReturnType<typeof vi.fn>;
    getPlantation: ReturnType<typeof vi.fn>;
    getSubscriptionForUser: ReturnType<typeof vi.fn>;
    createPlantation: ReturnType<typeof vi.fn>;
    assignSector: ReturnType<typeof vi.fn>;
    registerEdgeGateway: ReturnType<typeof vi.fn>;
    registerIotDevice: ReturnType<typeof vi.fn>;
    provisionIotDevice: ReturnType<typeof vi.fn>;
    revokeIotDevice: ReturnType<typeof vi.fn>;
    deleteGateway: ReturnType<typeof vi.fn>;
    listAdminDeviceReadings: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    api = {
      listPlantations: vi.fn(() => of(plantations)),
      listGrowers: vi.fn(() => of(growers)),
      listSubscriptionsForUsers: vi.fn(() =>
        of([
          { userId: 1, status: 'active' },
          { userId: 2, status: 'ACTIVE' },
        ]),
      ),
      listAdminGateways: vi.fn(() => of([gateway])),
      getAdminGatewayDevices: vi.fn(() =>
        of({ devices: [device, { ...device, deviceMac: 'CC:CC:CC:CC:CC:CC', ownerUserId: 99 }] }),
      ),
      getPlantation: vi.fn(() =>
        of({ ...plantations[0], sectors: [{ id: 9, name: 'Real sector' }] }),
      ),
      getSubscriptionForUser: vi.fn((id: number) => of({ userId: id, status: 'active' })),
      createPlantation: vi.fn(() => of(plantations[0])),
      assignSector: vi.fn(() => of({ id: 9 })),
      registerEdgeGateway: vi.fn(() => of({ cloudKey: 'cloud' })),
      registerIotDevice: vi.fn(() => of({ bootstrapKey: 'bootstrap' })),
      provisionIotDevice: vi.fn(() => of({})),
      revokeIotDevice: vi.fn(() => of({})),
      deleteGateway: vi.fn(() => of({})),
      listAdminDeviceReadings: vi.fn(() => of([])),
    };
    await TestBed.configureTestingModule({
      imports: [AdminFieldComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({}) } },
        },
        { provide: AdminApiService, useValue: api },
        {
          provide: TranslationService,
          useValue: {
            translate: (key: string) =>
              (
                ({
                  'admin.field.provisionHelp': 'Physical setup is not confirmed.',
                  'admin.field.provisionConfirm': 'Request provisioning for {{mac}}?',
                }) as Record<string, string>
              )[key] || key,
          },
        },
      ],
    }).compileComponents();
  });

  function setup() {
    const fixture = TestBed.createComponent(AdminFieldComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.form.patchValue({
      plantationName: 'New',
      address: 'Here',
      sectorName: 'Sector',
      gatewayMac: gateway.mac,
      iotMac: device.deviceMac,
      monitoringZoneId: 1,
    });
    return { fixture, component };
  }

  it('does not silently select an owner or plantation and filters the actual options by grower', () => {
    const { fixture, component } = setup();
    expect(component.form.controls.ownerUserId.value).toBe(0);
    expect(component.form.controls.existingPlantationId.value).toBe(0);
    component.openAssignForGrower(1);
    fixture.detectChanges();
    const options = Array.from(
      fixture.nativeElement.querySelectorAll(
        'select[formControlName="existingPlantationId"] option',
      ),
    ) as HTMLOptionElement[];
    expect(options.map((option) => option.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('North')]),
    );
    expect(options.some((option) => option.textContent?.includes('South'))).toBe(false);
    component.form.controls.existingPlantationId.setValue(11);
    component.selectGrower(2);
    expect(component.form.controls.existingPlantationId.value).toBe(0);
    component.selectGrower(0);
    expect(component.form.controls.ownerUserId.value).toBe(0);
  });

  it('initializes the selected grower from a valid query parameter', () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { queryParamMap: convertToParamMap({ userId: '2' }) } },
    });
    const { fixture, component } = setup();
    expect(component.selectedGrowerId()).toBe(2);
    expect(component.form.controls.ownerUserId.value).toBe(2);
    expect(component.form.controls.existingPlantationId.value).toBe(0);
    component.assigningMode.set(true);
    fixture.detectChanges();
    const options = Array.from(
      fixture.nativeElement.querySelectorAll(
        'select[formControlName="existingPlantationId"] option',
      ),
    ) as HTMLOptionElement[];
    expect(options.some((option) => option.textContent?.includes('South'))).toBe(true);
    expect(options.some((option) => option.textContent?.includes('North'))).toBe(false);
  });

  it('groups devices by their real owner even when the grower is absent', () => {
    const { fixture, component } = setup();
    fixture.detectChanges();
    expect(component.deviceGroups().map((group) => group.devices[0].ownerUserId)).toEqual([1, 99]);
    expect(fixture.nativeElement.textContent).toContain('CC:CC:CC:CC:CC:CC');
    expect(fixture.nativeElement.textContent).toContain('99');
    component.selectGrower(1);
    expect(component.deviceGroups().map((group) => group.ownerId)).toEqual([1]);
  });

  it('loads subscriptions for exactly the growers and reports lookup errors', () => {
    const { component } = setup();
    expect(api.listSubscriptionsForUsers).toHaveBeenCalledWith(growers);
    expect(component.activeGrowers()).toEqual(growers);
    api.listSubscriptionsForUsers.mockReturnValue(
      throwError(() => new Error('subscriptions failed')),
    );
    component.reloadPlantations();
    expect(component.error()).toBe('subscriptions failed');
    expect(component.loading()).toBe(false);
  });

  it('only treats returned active subscriptions as active growers', () => {
    api.listSubscriptionsForUsers.mockReturnValue(of([{ userId: 2, status: 'active' }]));
    const { component } = setup();
    expect(api.listSubscriptionsForUsers).toHaveBeenCalledWith(growers);
    expect(component.activeGrowers()).toEqual([growers[1]]);
  });

  it('resolves real plantation and sector names once per plantation, keeping both IDs visible', () => {
    api.getAdminGatewayDevices.mockReturnValue(
      of({ devices: [device, { ...device, deviceMac: 'CC:CC:CC:CC:CC:CC', sectorId: 10 }] }),
    );
    api.getPlantation.mockReturnValue(
      of({
        id: 11,
        name: 'Real plantation',
        sectors: [
          { id: 9, name: 'Real sector' },
          { id: 10, sectorName: 'Other sector' },
        ],
      }),
    );
    const { fixture, component } = setup();
    fixture.detectChanges();
    expect(api.getPlantation).toHaveBeenCalledTimes(1);
    expect(api.getPlantation).toHaveBeenCalledWith(11);
    expect(component.devices().map((item) => [item.plantationName, item.sectorName])).toEqual([
      ['Real plantation', 'Real sector'],
      ['Real plantation', 'Other sector'],
    ]);
    const cards = fixture.nativeElement.querySelectorAll('li');
    expect(cards[0].textContent).toContain('Real plantation');
    expect(cards[0].textContent).toContain('11');
    expect(cards[0].textContent).toContain('Real sector');
    expect(cards[0].textContent).toContain('9');
    expect(cards[1].textContent).toContain('Other sector');
    expect(cards[1].textContent).toContain('10');
  });

  it('keeps devices and shows detail failures and missing names without inventing them', () => {
    api.getAdminGatewayDevices.mockReturnValue(
      of({
        devices: [
          device,
          { ...device, deviceMac: 'CC:CC:CC:CC:CC:CC', plantationId: 22, sectorId: 4 },
        ],
      }),
    );
    api.getPlantation.mockImplementation((id: number) =>
      id === 11
        ? throwError(() => new Error('detail failed'))
        : of({ id: 22, sectors: [{ id: 4 }] }),
    );
    const { fixture, component } = setup();
    fixture.detectChanges();
    expect(component.devices()).toHaveLength(2);
    const cards = fixture.nativeElement.querySelectorAll('li');
    expect(cards[0].textContent).toContain('detail failed');
    expect(cards[0].textContent).toContain('11');
    expect(cards[0].textContent).toContain('9');
    expect(cards[0].textContent).not.toContain('North');
    expect(cards[1].textContent).toContain('22');
    expect(cards[1].textContent).toContain('4');
    expect(cards[1].textContent).toContain('dashboard.health.unknown');
    expect(cards[1].textContent).not.toContain('South');
  });

  it('resolves successful details independently, including a missing sector and inconsistent detail id', () => {
    api.getAdminGatewayDevices.mockReturnValue(
      of({
        devices: [
          device,
          { ...device, deviceMac: 'CC:CC:CC:CC:CC:CC', plantationId: 22, sectorId: 4 },
          { ...device, deviceMac: 'DD:DD:DD:DD:DD:DD', plantationId: 33, sectorId: 5 },
        ],
      }),
    );
    api.getPlantation.mockImplementation((id: number) =>
      id === 11
        ? of({ id, name: 'Verified', sectors: [{ id: 9, name: 'Sector verified' }] })
        : id === 22
          ? of({ id, name: 'Verified South', sectors: [] })
          : of({ id: 44, name: 'Wrong plantation', sectors: [{ id: 5, name: 'Wrong sector' }] }),
    );
    const { fixture, component } = setup();
    fixture.detectChanges();
    const cards = fixture.nativeElement.querySelectorAll('li');
    expect(api.getPlantation).toHaveBeenCalledTimes(3);
    expect(cards[0].textContent).toContain('Verified');
    expect(cards[0].textContent).toContain('Sector verified');
    expect(cards[1].textContent).toContain('Verified South');
    expect(cards[1].textContent).toContain('dashboard.health.unknown');
    expect(cards[2].textContent).toContain('admin.field.inventoryError');
    expect(cards[2].textContent).not.toContain('Wrong plantation');
    expect(cards[2].textContent).not.toContain('Wrong sector');
    expect(component.devices()).toHaveLength(3);
  });

  it('starts without an assumed zone and displays the zone guidance', () => {
    const fixture = TestBed.createComponent(AdminFieldComponent);
    fixture.componentInstance.assigningMode.set(true);
    fixture.detectChanges();
    expect(fixture.componentInstance.form.controls.monitoringZoneId.invalid).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('admin.field.zoneHelp');
  });

  it('requires and includes the physical setup warning when requesting provisioning', () => {
    const { fixture, component } = setup();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Physical setup is not confirmed.');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    component.provisionDevice(component.devices()[0]);
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('Physical setup is not confirmed.'),
    );
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining(device.deviceMac));
    expect(api.provisionIotDevice).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('does not offer or execute provisioning when the warning translation is missing', () => {
    TestBed.overrideProvider(TranslationService, { useValue: { translate: (key: string) => key } });
    const { fixture, component } = setup();
    fixture.detectChanges();
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];
    expect(buttons.some((button) => button.textContent?.trim() === 'admin.field.provision')).toBe(
      false,
    );
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    component.provisionDevice(component.devices()[0]);
    expect(confirm).not.toHaveBeenCalled();
    expect(api.provisionIotDevice).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('reports inventory failures and allows retry', () => {
    const { component } = setup();
    api.getAdminGatewayDevices.mockReturnValueOnce(throwError(() => new Error('inventory failed')));
    component.reloadPlantations();
    expect(component.loading()).toBe(false);
    expect(component.error()).toBe('inventory failed');
    component.reloadPlantations();
    expect(component.error()).toBe('');
    expect(component.devices()).toHaveLength(2);
  });

  it('blocks new plantations before any write when the subscription is inactive', () => {
    const { component } = setup();
    component.form.controls.ownerUserId.setValue(1);
    api.getSubscriptionForUser.mockReturnValue(of({ userId: 1, status: 'inactive' }));
    component.runSetup();
    expect(component.error()).toBe('admin.field.subscriptionInactive');
    expect(api.createPlantation).not.toHaveBeenCalled();
    expect(api.assignSector).not.toHaveBeenCalled();
  });

  it('rechecks the subscription after plantation creation before creating the sector', () => {
    const { component } = setup();
    component.form.controls.ownerUserId.setValue(1);
    api.getSubscriptionForUser
      .mockReturnValueOnce(of({ userId: 1, status: 'active' }))
      .mockReturnValueOnce(of({ userId: 1, status: 'inactive' }));
    component.runSetup();
    expect(api.createPlantation).toHaveBeenCalledOnce();
    expect(api.assignSector).not.toHaveBeenCalled();
    expect(component.error()).toBe('admin.field.subscriptionInactive');
  });

  it('refuses a plantation whose returned owner differs from the selected grower', () => {
    const { component } = setup();
    component.selectGrower(1);
    component.form.controls.existingPlantationId.setValue(11);
    api.getPlantation.mockReturnValue(of(plantations[1]));
    component.runSetup();
    expect(api.assignSector).not.toHaveBeenCalled();
    expect(component.error()).toBeTruthy();
  });

  it('blocks concurrent setup attempts while the subscription check is pending', () => {
    const { component } = setup();
    const pending = new Subject<{ userId: number; status: string }>();
    api.getSubscriptionForUser.mockReturnValue(pending);
    component.form.controls.ownerUserId.setValue(1);
    component.runSetup();
    component.runSetup();
    expect(api.getSubscriptionForUser).toHaveBeenCalledTimes(1);
    pending.complete();
  });

  it('rejects whitespace-only fields and non-integer zone identifiers', () => {
    const { component } = setup();
    component.form.patchValue({
      ownerUserId: 1,
      plantationName: '  ',
      sectorName: '  ',
      monitoringZoneId: 1.5,
    });
    component.runSetup();
    expect(api.getSubscriptionForUser).not.toHaveBeenCalled();
    expect(api.createPlantation).not.toHaveBeenCalled();
  });

  it('clears reading errors and loading state when closing a pending request', async () => {
    const { component } = setup();
    const pending = new Subject<never>();
    api.listAdminDeviceReadings.mockReturnValue(pending);
    component.selectDevice(component.devices()[0]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(component.readingsLoading()).toBe(true);
    component.readingsError.set('old');
    component.closeReadings();
    expect(component.readingsLoading()).toBe(false);
    expect(component.readingsError()).toBe('');
  });

  it('preserves an operation error when the inventory refresh also fails', () => {
    const { component } = setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    api.provisionIotDevice.mockReturnValue(throwError(() => new Error('operation failed')));
    api.listPlantations.mockReturnValue(throwError(() => new Error('refresh failed')));
    component.provisionDevice(component.devices()[0]);
    expect(component.error()).toBe('operation failed');
    vi.restoreAllMocks();
  });

  it('checks the actual owner before creating and connecting resources in order', () => {
    const { component } = setup();
    component.form.patchValue({
      ownerUserId: 1,
      plantationName: '  New  ',
      address: '  Here  ',
      sectorName: '  Sector  ',
    });
    component.runSetup();
    expect(api.getSubscriptionForUser).toHaveBeenCalledTimes(2);
    expect(api.getSubscriptionForUser).toHaveBeenNthCalledWith(1, 1);
    expect(api.getSubscriptionForUser.mock.invocationCallOrder[0]).toBeLessThan(
      api.createPlantation.mock.invocationCallOrder[0],
    );
    expect(api.createPlantation).toHaveBeenCalledWith({
      name: 'New',
      hectares: 12,
      address: 'Here',
      palmGrowerId: 1,
    });
    expect(api.createPlantation.mock.invocationCallOrder[0]).toBeLessThan(
      api.getSubscriptionForUser.mock.invocationCallOrder[1],
    );
    expect(api.getSubscriptionForUser.mock.invocationCallOrder[1]).toBeLessThan(
      api.assignSector.mock.invocationCallOrder[0],
    );
    expect(api.assignSector).toHaveBeenCalledWith(11, {
      iotDeviceMacAddress: null,
      sectorName: 'Sector',
    });
    expect(api.assignSector.mock.invocationCallOrder[0]).toBeLessThan(
      api.registerEdgeGateway.mock.invocationCallOrder[0],
    );
    expect(api.registerEdgeGateway).toHaveBeenCalledWith(gateway.mac, 1, 1);
    expect(api.registerEdgeGateway.mock.invocationCallOrder[0]).toBeLessThan(
      api.registerIotDevice.mock.invocationCallOrder[0],
    );
    expect(api.registerIotDevice).toHaveBeenCalledWith(gateway.mac, {
      iotMac: device.deviceMac,
      ownerUserId: 1,
      plantationId: 11,
      sectorId: 9,
    });
    expect(component.gatewayCloudKey()).toBe('cloud');
    expect(component.iotBootstrapKey()).toBe('bootstrap');
    expect(component.success()).toBe('admin.field.done');
    component.acknowledgeCredentials();
    expect(component.gatewayCloudKey()).toBe('');
    expect(component.iotBootstrapKey()).toBe('');
  });

  it('uses the ownerId alternative for an existing plantation', () => {
    const { component } = setup();
    component.selectGrower(2);
    component.form.controls.existingPlantationId.setValue(22);
    api.getPlantation.mockClear();
    api.getPlantation.mockReturnValue(of(plantations[1]));
    component.runSetup();
    expect(api.getSubscriptionForUser).toHaveBeenNthCalledWith(1, 2);
    expect(api.getPlantation.mock.invocationCallOrder[0]).toBeLessThan(
      api.getSubscriptionForUser.mock.invocationCallOrder[0],
    );
    expect(api.getSubscriptionForUser.mock.invocationCallOrder[0]).toBeLessThan(
      api.assignSector.mock.invocationCallOrder[0],
    );
    expect(api.createPlantation).not.toHaveBeenCalled();
    expect(api.registerEdgeGateway).toHaveBeenCalledWith(gateway.mac, 2, 1);
    expect(api.registerIotDevice).toHaveBeenCalledWith(
      gateway.mac,
      expect.objectContaining({ ownerUserId: 2, plantationId: 22 }),
    );
  });

  it('uses the real detailed owner when the inventory omitted it', () => {
    const { component } = setup();
    component.form.controls.existingPlantationId.setValue(33);
    api.getPlantation.mockReturnValue(of({ id: 33, ownerId: 2 }));
    component.runSetup();
    expect(api.getSubscriptionForUser).toHaveBeenCalledWith(2);
    expect(api.registerIotDevice).toHaveBeenCalledWith(
      gateway.mac,
      expect.objectContaining({ ownerUserId: 2, plantationId: 33 }),
    );
  });

  it('rejects a matching plantation id with a changed owner', () => {
    const { component } = setup();
    component.form.controls.existingPlantationId.setValue(11);
    api.getPlantation.mockReturnValue(of({ id: 11, ownerId: 2 }));
    component.runSetup();
    expect(api.getSubscriptionForUser).not.toHaveBeenCalled();
    expect(api.assignSector).not.toHaveBeenCalled();
    expect(component.error()).toBeTruthy();
  });

  it.each([
    ['missing', EMPTY],
    ['null', of(null)],
    ['missing status', of({ userId: 1 })],
    ['wrong user', of({ userId: 2, status: 'active' })],
    ['failed lookup', throwError(() => new Error('lookup failed'))],
  ])('blocks writes for a %s subscription response', (_label, response) => {
    const { component } = setup();
    component.form.controls.ownerUserId.setValue(1);
    api.getSubscriptionForUser.mockReturnValue(response);
    component.runSetup();
    expect(component.error()).toBeTruthy();
    expect(api.createPlantation).not.toHaveBeenCalled();
    expect(api.assignSector).not.toHaveBeenCalled();
    expect(api.registerEdgeGateway).not.toHaveBeenCalled();
    expect(api.registerIotDevice).not.toHaveBeenCalled();
    expect(component.saving()).toBe(false);
  });

  it('never substitutes the selected owner when plantation responses omit it', () => {
    const { component } = setup();
    component.form.controls.ownerUserId.setValue(1);
    api.createPlantation.mockReturnValue(of({ id: 44 }));
    component.runSetup();
    expect(api.createPlantation).toHaveBeenCalled();
    expect(api.assignSector).not.toHaveBeenCalled();
    expect(component.error()).toBe('admin.field.ownerRequired');
    api.getPlantation.mockReturnValue(of({ id: 11 }));
    component.form.controls.existingPlantationId.setValue(11);
    component.runSetup();
    expect(api.assignSector).not.toHaveBeenCalled();
    expect(component.error()).toBe('admin.field.ownerRequired');
  });

  it('rejects a created plantation returned with a different owner', () => {
    const { component } = setup();
    component.form.controls.ownerUserId.setValue(1);
    api.createPlantation.mockReturnValue(of(plantations[1]));
    component.runSetup();
    expect(api.assignSector).not.toHaveBeenCalled();
    expect(api.registerEdgeGateway).not.toHaveBeenCalled();
    expect(component.error()).toBeTruthy();
  });

  it('rejects a new owner inconsistent with the grower filter', () => {
    const { fixture, component } = setup();
    component.openAssignForGrower(1);
    fixture.detectChanges();
    const options = Array.from(
      fixture.nativeElement.querySelectorAll('select[formControlName="ownerUserId"] option'),
    ) as HTMLOptionElement[];
    expect(options.some((option) => option.textContent?.includes('Second'))).toBe(false);
    component.form.controls.ownerUserId.setValue(2);
    component.runSetup();
    expect(component.error()).toBe('admin.field.ownerRequired');
    expect(api.createPlantation).not.toHaveBeenCalled();
  });

  it.each([
    'getPlantation',
    'createPlantation',
    'assignSector',
    'registerEdgeGateway',
    'registerIotDevice',
  ] as const)('reports a failure from %s and stops subsequent writes', (stage) => {
    const { component } = setup();
    if (stage === 'getPlantation') component.form.controls.existingPlantationId.setValue(11);
    else component.form.controls.ownerUserId.setValue(1);
    api[stage].mockReturnValue(throwError(() => new Error(`${stage} failed`)));
    component.runSetup();
    expect(component.error()).toBe(`${stage} failed`);
    expect(component.saving()).toBe(false);
    expect(component.success()).toBe('');
    if (stage === 'getPlantation' || stage === 'createPlantation')
      expect(api.assignSector).not.toHaveBeenCalled();
    if (stage === 'assignSector') expect(api.registerEdgeGateway).not.toHaveBeenCalled();
    if (stage === 'registerEdgeGateway') expect(api.registerIotDevice).not.toHaveBeenCalled();
    if (stage === 'registerIotDevice') expect(component.gatewayCloudKey()).toBe('cloud');
  });

  it('does not continue when sector creation returns no identifier', () => {
    const { component } = setup();
    component.form.controls.ownerUserId.setValue(1);
    api.assignSector.mockReturnValue(of({}));
    component.runSetup();
    expect(component.error()).toBeTruthy();
    expect(api.registerEdgeGateway).not.toHaveBeenCalled();
  });

  it.each(['provisionDevice', 'revokeDevice', 'deleteGateway'] as const)(
    'checks the subscription before %s writes',
    (action) => {
      const { component } = setup();
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      api.getSubscriptionForUser.mockReturnValue(of({ userId: 1, status: 'inactive' }));
      component[action](component.devices()[0]);
      expect(component.error()).toBe('admin.field.subscriptionInactive');
      expect(api.provisionIotDevice).not.toHaveBeenCalled();
      expect(api.revokeIotDevice).not.toHaveBeenCalled();
      expect(api.deleteGateway).not.toHaveBeenCalled();
      confirm.mockRestore();
    },
  );

  it.each([
    ['provisionDevice', 'provisionIotDevice'],
    ['revokeDevice', 'revokeIotDevice'],
    ['deleteGateway', 'deleteGateway'],
  ] as const)('checks the owner and refreshes after %s', (action, write) => {
    const { component } = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    component[action](component.devices()[0]);
    expect(api.getSubscriptionForUser).toHaveBeenCalledWith(1);
    expect(api.getSubscriptionForUser.mock.invocationCallOrder[0]).toBeLessThan(
      api[write].mock.invocationCallOrder[0],
    );
    expect(api[write]).toHaveBeenCalledWith(
      action === 'deleteGateway' ? gateway.mac : device.deviceMac,
    );
    expect(api.listPlantations).toHaveBeenCalledTimes(2);
    expect(component.success()).toBeTruthy();
    confirm.mockRestore();
  });

  it('refreshes selected device details and clears selections that disappeared', () => {
    const { component } = setup();
    component.selectGrower(1);
    component.form.controls.existingPlantationId.setValue(11);
    component.selectDevice(component.devices()[0]);
    api.getAdminGatewayDevices.mockReturnValue(
      of({ devices: [{ ...device, isProvisioned: true }] }),
    );
    api.getPlantation.mockReturnValue(
      of({
        ...plantations[0],
        name: 'Updated plantation',
        sectors: [{ id: 9, name: 'Updated sector' }],
      }),
    );
    component.reloadPlantations();
    expect(component.selectedDevice()?.isProvisioned).toBe(true);
    expect(component.selectedDevice()?.plantationName).toBe('Updated plantation');
    expect(component.selectedDevice()?.sectorName).toBe('Updated sector');
    api.getAdminGatewayDevices.mockReturnValue(of({ devices: [] }));
    api.listPlantations.mockReturnValue(of([plantations[1]]));
    component.reloadPlantations();
    expect(component.selectedDevice()).toBeNull();
    expect(component.form.controls.existingPlantationId.value).toBe(0);
  });

  it('clears selected resources whose owners change in refreshed inventory', () => {
    const { component } = setup();
    component.form.controls.existingPlantationId.setValue(11);
    component.selectDevice(component.devices()[0]);
    api.listPlantations.mockReturnValue(of([{ ...plantations[0], palmGrowerId: 2 }]));
    api.getAdminGatewayDevices.mockReturnValue(of({ devices: [{ ...device, ownerUserId: 2 }] }));
    component.reloadPlantations();
    expect(component.form.controls.existingPlantationId.value).toBe(0);
    expect(component.selectedDevice()).toBeNull();
  });

  it('clears an earlier success message when a later device action fails', () => {
    const { component } = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    component.success.set('earlier success');
    api.revokeIotDevice.mockReturnValue(throwError(() => new Error('revoke failed')));
    component.revokeDevice(component.devices()[0]);
    expect(component.error()).toBe('revoke failed');
    expect(component.success()).toBe('');
    confirm.mockRestore();
  });

  it.each([
    ['plantationName', '   '],
    ['address', '   '],
    ['sectorName', '   '],
    ['hectares', 0],
    ['hectares', Number.NaN],
    ['monitoringZoneId', 0],
    ['monitoringZoneId', 1.5],
    ['gatewayMac', 'wrong'],
    ['iotMac', 'wrong'],
  ] as const)('validates %s before any API calls', (name, value) => {
    const { component } = setup();
    component.form.controls.ownerUserId.setValue(1);
    component.form.patchValue({ [name]: value });
    component.runSetup();
    expect(component.form.controls[name].invalid).toBe(true);
    expect(api.getSubscriptionForUser).not.toHaveBeenCalled();
    expect(api.createPlantation).not.toHaveBeenCalled();
  });

  it('loads readings, reports errors and cancels polling on device change', async () => {
    const { component } = setup();
    const pending = new Subject<never>();
    api.listAdminDeviceReadings
      .mockReturnValueOnce(pending)
      .mockReturnValueOnce(throwError(() => new Error('readings failed')));
    component.selectDevice(component.devices()[0]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(pending.observed).toBe(true);
    component.selectDevice(component.devices()[1]);
    expect(pending.observed).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(component.readingsError()).toBe('readings failed');
    expect(component.readingsLoading()).toBe(false);
    expect(api.listAdminDeviceReadings).toHaveBeenLastCalledWith('CC:CC:CC:CC:CC:CC', { size: 50 });
    component.closeReadings();
  });
});
