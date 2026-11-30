import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '../../../../i18n/translation.service';
import { SubscriptionService } from '../../../../subscription-and-user-management/infrastructure/subscription-api.service';
import { AdminApiService } from '../../../infrastructure/admin-api.service';
import { AdminGrowersComponent } from './admin-growers.component';

describe('AdminGrowersComponent', () => {
  let fixture: ComponentFixture<AdminGrowersComponent>;
  let component: AdminGrowersComponent;
  let api: Record<
    | 'listUsers'
    | 'listPlantations'
    | 'createUser'
    | 'getSubscriptionForUser'
    | 'createSubscription'
    | 'processPayment'
    | 'createPlantation'
    | 'assignSector'
    | 'registerEdgeGateway'
    | 'registerIotDevice'
    | 'createAffiliation',
    ReturnType<typeof vi.fn>
  >;

  const status = (value: string) => ({ userId: 1, status: value });
  const notFound = () => new HttpErrorResponse({ status: 404 });

  beforeEach(async () => {
    api = {
      listUsers: vi
        .fn()
        .mockReturnValue(
          of([{ id: 1, username: 'grower', fullName: 'Grower', role: 'PalmGrower' }]),
        ),
      listPlantations: vi.fn().mockReturnValue(of([])),
      createUser: vi.fn().mockReturnValue(of({ id: 1, username: 'grower' })),
      getSubscriptionForUser: vi.fn().mockReturnValue(of(status('Active'))),
      createSubscription: vi.fn().mockReturnValue(of({})),
      processPayment: vi.fn().mockReturnValue(of({})),
      createPlantation: vi.fn().mockReturnValue(of({ id: 10 })),
      assignSector: vi.fn().mockReturnValue(of({ id: 20 })),
      registerEdgeGateway: vi.fn().mockReturnValue(of({ cloudKey: 'cloud' })),
      registerIotDevice: vi.fn().mockReturnValue(of({ bootstrapKey: 'bootstrap' })),
      createAffiliation: vi.fn().mockReturnValue(of({})),
    };
    await TestBed.configureTestingModule({
      imports: [AdminGrowersComponent],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        {
          provide: SubscriptionService,
          useValue: { getPlans: () => of([{ id: 'basic', name: 'Basic', priceMonthly: 149 }]) },
        },
        { provide: TranslationService, useValue: { translate: (key: string) => key } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AdminGrowersComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  function validForm(): void {
    component.form.patchValue({
      plantationName: 'Palm farm',
      address: 'Address',
      sectorName: 'Sector',
      gatewayMac: 'AA:BB:CC:DD:EE:FF',
      iotMac: '11:22:33:44:55:66',
      monitoringZoneId: 1,
      linkAgronomist: false,
    });
  }

  it('initializes and switches conditional validators', () => {
    validForm();
    component.form.controls.linkAgronomist.setValue(true);
    expect(component.form.controls.agronomistId.invalid).toBe(true);
    component.form.controls.linkAgronomist.setValue(false);
    expect(component.form.controls.agronomistId.valid).toBe(true);
    component.form.controls.mode.setValue('create');
    expect(component.form.controls.growerUserId.valid).toBe(true);
    expect(component.form.controls.fullName.invalid).toBe(true);
    component.form.controls.mode.setValue('existing');
    expect(component.form.controls.fullName.valid).toBe(true);
  });

  it('requires an agronomist initially when linking is enabled', () => {
    expect(component.form.controls.linkAgronomist.value).toBe(true);
    expect(component.form.controls.agronomistId.invalid).toBe(true);
  });

  it('requires an explicitly supplied gateway monitoring zone before making requests', () => {
    validForm();
    component.form.controls.monitoringZoneId.setValue(0);
    component.runProvision();
    expect(api.getSubscriptionForUser).not.toHaveBeenCalled();
    expect(component.error()).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain('admin.field.zoneHelp');
  });

  it.each([
    { plantationName: '   ' },
    { address: '   ' },
    { sectorName: '   ' },
    { growerUserId: '-1' },
    { growerUserId: '1.5' },
    { planType: '   ' },
    { amount: NaN },
    { amount: Infinity },
    { hectares: NaN },
    { monitoringZoneId: 1.5 },
    { gatewayMac: 'invalid' },
    { linkAgronomist: true, agronomistId: '-2' },
  ])('rejects invalid input %j before any request', (invalid) => {
    validForm();
    component.form.patchValue(invalid);
    component.runProvision();
    expect(component.error()).toBeTruthy();
    expect(api.getSubscriptionForUser).not.toHaveBeenCalled();
  });

  it('validates trimmed create fields before creating a user', () => {
    validForm();
    component.form.patchValue({
      mode: 'create',
      fullName: '  ',
      username: ' ab ',
      email: 'a@b.com',
      password: '123456',
    });
    component.runProvision();
    expect(api.createUser).not.toHaveBeenCalled();
    expect(component.error()).toBeTruthy();
  });

  it('prevents concurrent submissions', () => {
    validForm();
    const pending = new Subject<ReturnType<typeof status>>();
    api.getSubscriptionForUser.mockReturnValue(pending);
    component.runProvision();
    component.runProvision();
    expect(api.getSubscriptionForUser).toHaveBeenCalledTimes(1);
    pending.complete();
  });

  it('keeps the provisioning error if the refresh also fails', () => {
    validForm();
    api.getSubscriptionForUser.mockReturnValue(throwError(() => new Error('provision failed')));
    api.listUsers.mockReturnValue(throwError(() => new Error('reload failed')));
    component.runProvision();
    expect(component.error()).toContain('provision failed');
    expect(component.success()).toBe('');
  });

  it('keeps the provisioning error if the refresh fails later', () => {
    validForm();
    const refresh = new Subject<never>();
    api.getSubscriptionForUser.mockReturnValue(throwError(() => new Error('provision failed')));
    api.listUsers.mockReturnValue(refresh);
    component.runProvision();
    refresh.error(new Error('reload failed'));
    expect(component.error()).toContain('provision failed');
  });

  it('shows a warning without a success on affiliation failure', () => {
    validForm();
    component.form.patchValue({ linkAgronomist: true, agronomistId: '2' });
    api.createAffiliation.mockReturnValue(throwError(() => new Error('affiliation failed')));
    component.runProvision();
    expect(component.error()).toBe('admin.growers.affiliationWarning');
    expect(component.success()).toBe('');
    expect(component.log().join(' ')).toContain('affiliation failed');
    expect(component.gatewayCloudKey()).toBe('cloud');
  });

  it('reports success after successful affiliation', () => {
    validForm();
    component.form.patchValue({ linkAgronomist: true, agronomistId: '2' });
    component.runProvision();
    expect(api.createAffiliation).toHaveBeenCalledWith(2, 10);
    expect(component.success()).toBe('admin.growers.done');
    expect(component.error()).toBe('');
  });

  it('does not pay an already active subscription', () => {
    validForm();
    component.runProvision();
    expect(api.processPayment).not.toHaveBeenCalled();
    expect(api.createPlantation).toHaveBeenCalled();
  });

  it.each(['Cancelled', 'Expired', 'Inactive'])('does not pay a %s subscription', (state) => {
    validForm();
    api.getSubscriptionForUser.mockReturnValue(of(status(state)));
    component.runProvision();
    expect(api.processPayment).not.toHaveBeenCalled();
    expect(api.createPlantation).not.toHaveBeenCalled();
    expect(component.error()).toContain(state);
  });

  it('pays a pending subscription once and verifies activation', () => {
    validForm();
    api.getSubscriptionForUser
      .mockReturnValueOnce(of(status('Pending')))
      .mockReturnValueOnce(of(status('Active')));
    component.runProvision();
    expect(api.processPayment).toHaveBeenCalledTimes(1);
    expect(api.processPayment).toHaveBeenCalledWith(1, 149);
    expect(api.createPlantation).toHaveBeenCalled();
  });

  it('checks a newly created subscription before paying it', () => {
    validForm();
    api.getSubscriptionForUser
      .mockReturnValueOnce(throwError(notFound))
      .mockReturnValueOnce(of(status('Cancelled')));
    component.runProvision();
    expect(api.createSubscription).toHaveBeenCalledWith(1, 'basic');
    expect(api.processPayment).not.toHaveBeenCalled();
    expect(api.createPlantation).not.toHaveBeenCalled();
  });

  it('pays a newly created pending subscription once and verifies activation', () => {
    validForm();
    api.getSubscriptionForUser
      .mockReturnValueOnce(throwError(notFound))
      .mockReturnValueOnce(of(status('Pending')))
      .mockReturnValueOnce(of(status('Active')));
    component.runProvision();
    expect(api.processPayment).toHaveBeenCalledTimes(1);
    expect(api.getSubscriptionForUser).toHaveBeenCalledTimes(3);
    expect(api.createPlantation).toHaveBeenCalled();
  });

  it('does not pay a newly created subscription that is already active', () => {
    validForm();
    api.getSubscriptionForUser
      .mockReturnValueOnce(throwError(notFound))
      .mockReturnValueOnce(of(status('Active')));
    component.runProvision();
    expect(api.processPayment).not.toHaveBeenCalled();
    expect(api.createPlantation).toHaveBeenCalled();
  });

  it('does not create a subscription when the lookup fails for another reason', () => {
    validForm();
    api.getSubscriptionForUser.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 500 })),
    );
    component.runProvision();
    expect(api.createSubscription).not.toHaveBeenCalled();
    expect(api.processPayment).not.toHaveBeenCalled();
    expect(component.error()).toBeTruthy();
  });

  it('never retries a payment when the subscription remains pending', () => {
    validForm();
    api.getSubscriptionForUser
      .mockReturnValueOnce(throwError(notFound))
      .mockReturnValue(of(status('Pending')));
    component.runProvision();
    component.runProvision();
    expect(api.processPayment).toHaveBeenCalledTimes(1);
    expect(api.createPlantation).not.toHaveBeenCalled();
    expect(component.error()).toContain('payment');
  });

  it('never retries an ambiguous failed payment on another submission', () => {
    validForm();
    api.getSubscriptionForUser.mockReturnValue(of(status('Pending')));
    api.processPayment.mockReturnValue(throwError(() => new Error('payment timeout')));
    component.runProvision();
    component.runProvision();
    expect(api.processPayment).toHaveBeenCalledTimes(1);
    expect(api.createPlantation).not.toHaveBeenCalled();
  });

  it('does not retry after payment succeeds but activation lookup fails', () => {
    validForm();
    api.getSubscriptionForUser
      .mockReturnValueOnce(of(status('Pending')))
      .mockReturnValueOnce(throwError(() => new Error('lookup timeout')))
      .mockReturnValue(of(status('Pending')));
    component.runProvision();
    expect(component.error()).toContain('lookup timeout');
    component.runProvision();
    expect(api.processPayment).toHaveBeenCalledTimes(1);
    expect(api.createPlantation).not.toHaveBeenCalled();
  });

  it('continues without another payment if an ambiguous payment is later confirmed active', () => {
    validForm();
    api.getSubscriptionForUser
      .mockReturnValueOnce(of(status('Pending')))
      .mockReturnValue(of(status('Active')));
    api.processPayment.mockReturnValue(throwError(() => new Error('payment timeout')));
    component.runProvision();
    expect(component.error()).toContain('payment timeout');
    component.runProvision();
    expect(api.processPayment).toHaveBeenCalledTimes(1);
    expect(api.createPlantation).toHaveBeenCalledTimes(1);
  });

  it('disables the IoT input until a valid gateway MAC is entered', () => {
    const input = fixture.nativeElement.querySelector(
      '[formControlName="iotMac"]',
    ) as HTMLInputElement;
    expect(input.disabled).toBe(true);
    component.form.controls.gatewayMac.setValue('AA:BB:CC:DD:EE:FF');
    fixture.detectChanges();
    expect(input.disabled).toBe(false);
    input.value = '11:22:33:44:55:66';
    input.dispatchEvent(new Event('input'));
    expect(component.form.controls.iotMac.value).toBe('11:22:33:44:55:66');
  });
});
