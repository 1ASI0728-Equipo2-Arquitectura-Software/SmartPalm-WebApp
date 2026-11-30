import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AbstractControl, FormBuilder, FormControl, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin, of, throwError } from 'rxjs';
import { catchError, finalize, map, switchMap, tap } from 'rxjs/operators';
import {
  AdminApiService,
  AdminPlantationDto,
  AdminUserDto,
} from '../../../infrastructure/admin-api.service';
import { SubscriptionService } from '../../../../subscription-and-user-management/infrastructure/subscription-api.service';
import { SubscriptionPlan } from '../../../../subscription-and-user-management/domain/model/subscription-plan.entity';
import { environment } from '../../../../../environments/environment';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

const trimmedRequired: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
  typeof control.value === 'string' && control.value.trim() ? null : { required: true };

const trimmedMinLength = (length: number): ValidatorFn => (control: AbstractControl) =>
  typeof control.value === 'string' && control.value.trim().length >= length
    ? null : { minlength: true };

const trimmedEmail: ValidatorFn = (control: AbstractControl) =>
  Validators.email(new FormControl(typeof control.value === 'string' ? control.value.trim() : ''));

const positiveId: ValidatorFn = (control: AbstractControl) => {
  const value = control.value;
  return (typeof value === 'string' && /^\d+$/.test(value) || typeof value === 'number') &&
  Number.isSafeInteger(Number(value)) && Number(value) > 0 ? null : { invalidId: true };
};

const finiteMinimum = (minimum: number): ValidatorFn => (control: AbstractControl) =>
  typeof control.value === 'number' && Number.isFinite(control.value) && control.value >= minimum
    ? null : { invalidNumber: true };

/**
 * Admin hub to provision PalmGrower assets for the mobile grower app:
 * account → active plan → plantation (owned by grower) → IoT → optional agronomist link.
 */
@Component({
  selector: 'app-admin-growers',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './admin-growers.component.html',
})
export class AdminGrowersComponent implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly plansApi = inject(SubscriptionService);
  private readonly fb = inject(FormBuilder);
  private readonly t = inject(TranslationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly paymentAttempts = new Set<number>();

  readonly growers = signal<AdminUserDto[]>([]);
  readonly agronomists = signal<AdminUserDto[]>([]);
  readonly plantations = signal<AdminPlantationDto[]>([]);
  readonly plans = signal<SubscriptionPlan[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly log = signal<string[]>([]);
  /** Raw one-time credentials are kept only in component memory for physical setup. */
  readonly gatewayCloudKey = signal('');
  readonly iotBootstrapKey = signal('');

  /** Mode: onboard new grower or operate on existing */
  form = this.fb.nonNullable.group({
    mode: ['existing' as 'existing' | 'create'],
    growerUserId: [''],
    // create grower
    fullName: ['', [trimmedRequired, trimmedMinLength(2)]],
    username: ['', [trimmedRequired, trimmedMinLength(3)]],
    email: ['', [trimmedRequired, trimmedEmail]],
    password: ['', [trimmedRequired, Validators.minLength(6)]],
    // access
    planType: ['', trimmedRequired],
    amount: [149, finiteMinimum(0.01)],
    // plantation
    plantationName: ['', trimmedRequired],
    hectares: [12, finiteMinimum(0.1)],
    address: ['Pucallpa', trimmedRequired],
    // iot
    sectorName: ['Sector Norte', trimmedRequired],
    iotMac: ['', [Validators.required, Validators.pattern(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i)]],
    gatewayMac: ['', [Validators.required, Validators.pattern(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i)]],
    monitoringZoneId: [0, positiveId],
    // affiliation
    agronomistId: [''],
    linkAgronomist: [true],
  });

  ngOnInit(): void {
    this.applyModeValidators(this.form.controls.mode.value);
    this.setRequired(this.form.controls.agronomistId, this.form.controls.linkAgronomist.value);
    this.syncIotMacState();
    this.form.controls.gatewayMac.valueChanges.pipe(
      tap(() => this.syncIotMacState()),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();
    this.form.controls.mode.valueChanges.pipe(
      tap((mode) => this.applyModeValidators(mode)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();
    this.form.controls.linkAgronomist.valueChanges.pipe(
      tap((enabled) => this.setRequired(this.form.controls.agronomistId, enabled)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();
    this.reload();
  }

  private setRequired(control: FormControl, required: boolean): void {
    control.setValidators(required ? [positiveId] : []);
    control.updateValueAndValidity();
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

  private applyModeValidators(mode: 'existing' | 'create'): void {
    const creating = mode === 'create';
    this.form.controls.growerUserId.setValidators(creating ? [] : [positiveId]);
    this.form.controls.growerUserId.updateValueAndValidity();
    this.form.controls.fullName.setValidators(creating ? [trimmedRequired, trimmedMinLength(2)] : []);
    this.form.controls.username.setValidators(creating ? [trimmedRequired, trimmedMinLength(3)] : []);
    this.form.controls.email.setValidators(creating ? [trimmedRequired, trimmedEmail] : []);
    this.form.controls.password.setValidators(creating ? [trimmedRequired, Validators.minLength(6)] : []);
    this.form.controls.fullName.updateValueAndValidity();
    this.form.controls.username.updateValueAndValidity();
    this.form.controls.email.updateValueAndValidity();
    this.form.controls.password.updateValueAndValidity();
  }

  get title(): string {
    return this.t.translate('admin.growers.title');
  }
  get subtitle(): string {
    return this.t.translate('admin.growers.subtitle');
  }
  get runLabel(): string {
    return this.busy()
      ? this.t.translate('admin.growers.running')
      : this.t.translate('admin.growers.run');
  }

  /** Template helper for i18n keys. */
  tr(key: string): string {
    return this.t.translate(key);
  }

  private push(line: string): void {
    this.log.update((rows) => [...rows, line]);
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

  reload(clearError = true): void {
    this.loading.set(true);
    if (clearError) this.error.set('');
    forkJoin({
      users: this.api.listUsers(),
      plans: this.plansApi.getPlans(),
      plantations: this.api.listPlantations(),
    }).pipe(finalize(() => this.loading.set(false))).subscribe({
      next: ({ users, plans, plantations }) => {
        const growers = users.filter((u) => (u.role || '').toLowerCase().includes('grower'));
        const agronomists = users.filter((u) =>
          (u.role || '').toLowerCase().includes('agronom'),
        );
        this.growers.set(growers);
        this.agronomists.set(agronomists);
        if (growers[0] && !this.form.controls.growerUserId.value) {
          this.form.patchValue({ growerUserId: String(growers[0].id) });
        }
        if (agronomists[0] && !this.form.controls.agronomistId.value) {
          this.form.patchValue({ agronomistId: String(agronomists[0].id) });
        }
        this.plans.set(plans);
        if (plans[0]) {
          this.form.patchValue({
            planType: plans[0].id,
            amount: plans[0].priceMonthly ?? 149,
          });
        }
        this.plantations.set(plantations);
      },
      error: (error) => {
        if (clearError || !this.error()) {
          this.error.set(getApiErrorMessage(error, this.t.translate('admin.growers.errorLoad')));
        }
      },
    });
  }

  onPlanChange(): void {
    const type = this.form.controls.planType.value;
    const plan = this.plans().find((p) => p.id === type || p.name === type);
    if (plan?.priceMonthly != null) {
      this.form.patchValue({ amount: plan.priceMonthly });
    }
  }

  /**
   * Full provisioning for mobile grower app:
   * 1) ensure grower user
   * 2) activate plan
   * 3) create plantation owned by grower using the administrator contract
   * 4) sector + gateway + IoT as admin
   * 5) optional agronomist affiliation
   */
  runProvision(): void {
    if (this.busy() || this.loading()) return;
    const v = this.form.getRawValue();
    if (v.mode === 'create') {
      if (!v.username.trim() || !v.email.trim() || v.password.length < 6) {
        this.error.set(this.t.translate('admin.growers.errorForm'));
        return;
      }
    } else if (!v.growerUserId) {
      this.error.set(this.t.translate('admin.growers.errorGrower'));
      return;
    }
    if (!v.plantationName.trim() || !v.sectorName.trim() || !v.iotMac.trim() || !v.gatewayMac.trim()) {
      this.error.set(this.t.translate('admin.growers.errorForm'));
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(this.t.translate('admin.growers.errorForm'));
      return;
    }

    this.busy.set(true);
    this.error.set('');
    this.success.set('');
    this.log.set([]);
    this.gatewayCloudKey.set('');
    this.iotBootstrapKey.set('');

    const ensureGrower$ =
      v.mode === 'create'
        ? this.api
          .createUser({
            fullName: v.fullName.trim() || v.username.trim(),
            username: v.username.trim(),
            email: v.email.trim(),
            password: v.password,
            role: 'PalmGrower',
          })
          .pipe(
            switchMap((u) => {
              this.push(
                this.t
                  .translate('admin.growers.log.createdGrower')
                  .replace('{{name}}', u.username),
              );
              return of({
                id: u.id,
                username: u.username,
              });
            }),
          )
        : of({
          id: Number(v.growerUserId),
          username:
            this.growers().find((g) => g.id === Number(v.growerUserId))?.username || '',
        }).pipe(
          switchMap((g) => {
            this.push(
              this.t
                .translate('admin.growers.log.useGrower')
                .replace('{{name}}', g.username || String(g.id)),
            );
            return of(g);
          }),
        );

    ensureGrower$
      .pipe(
        switchMap((grower) => {
          if (!grower.username) {
            throw new Error(this.t.translate('admin.growers.errorGrower'));
          }
          return this.ensureActiveSubscription(grower.id, v.planType.trim(), Number(v.amount)).pipe(
            switchMap(() => {
              this.push(this.t.translate('admin.growers.log.accessOk'));
              return this.api.createPlantation({
                name: v.plantationName.trim(),
                hectares: Number(v.hectares),
                address: v.address.trim(),
                palmGrowerId: grower.id,
              })
                .pipe(
                  switchMap((plantation) => {
                    this.push(
                      this.t
                        .translate('admin.growers.log.plantationOk')
                        .replace('{{id}}', String(plantation.id)),
                    );
                    return of({ grower, plantationId: plantation.id });
                  }),
                );
            }),
          );
        }),
        switchMap(({ grower, plantationId }) => {
          return this.api
            .assignSector(plantationId, {
              // The sector is created before the IoT registration. Device ownership
              // is established by the DeviceService request below.
              iotDeviceMacAddress: null,
              sectorName: v.sectorName.trim(),
            })
            .pipe(
              catchError((e) => {
                this.push(
                  `${this.t.translate('admin.growers.log.sectorSkip')} ${getApiErrorMessage(e, '')}`.trim(),
                );
                throw e;
              }),
              switchMap((sector) => {
                if (!sector.id) {
                  throw new Error('The sector registration did not return a sector id.');
                }
                this.push(this.t.translate('admin.growers.log.sectorOk'));
                return this.api
                  .registerEdgeGateway(
                    v.gatewayMac.trim(),
                    grower.id,
                    Number(v.monitoringZoneId),
                  )
                  .pipe(
                    catchError((e) => {
                      this.push(
                        `${this.t.translate('admin.growers.log.gatewaySkip')} ${getApiErrorMessage(e, '')}`.trim(),
                      );
                      throw e;
                    }),
                    map((gateway) => {
                      this.gatewayCloudKey.set(gateway.cloudKey);
                      this.push(this.t.translate('admin.growers.log.gatewayOk'));
                      return { grower, plantationId, sectorId: sector.id };
                    }),
                  );
              }),
              switchMap((context) => {
                return this.api
                  .registerIotDevice(v.gatewayMac.trim(), {
                    iotMac: v.iotMac.trim(),
                    ownerUserId: context.grower.id,
                    plantationId: context.plantationId,
                    sectorId: context.sectorId,
                  })
                  .pipe(
                    catchError((e) => {
                      this.push(
                        `${this.t.translate('admin.growers.log.iotSkip')} ${getApiErrorMessage(e, '')}`.trim(),
                      );
                      throw e;
                    }),
                    map((iot) => {
                      this.iotBootstrapKey.set(iot.bootstrapKey);
                      this.push(this.t.translate('admin.growers.log.iotOk'));
                      return context;
                    }),
                  );
              }),
              switchMap((context) => {
                if (!v.linkAgronomist || !v.agronomistId) {
                  return of({ ...context, affiliationFailed: false });
                }
                const agroId = Number(v.agronomistId);
                return this.api.createAffiliation(agroId, context.plantationId).pipe(
                  tap(() => this.push(this.t.translate('admin.growers.log.affOk'))),
                  map(() => ({ ...context, affiliationFailed: false })),
                  catchError((e) => {
                    this.push(
                      `${this.t.translate('admin.growers.log.affSkip')} ${getApiErrorMessage(e, '')}`.trim(),
                    );
                    return of({ ...context, affiliationFailed: true });
                  }),
                );
              }),
            );
        }),
        finalize(() => {
          this.busy.set(false);
          this.reload(false);
        }),
      )
      .subscribe({
        next: (ctx) => {
          if (ctx.affiliationFailed) {
            this.error.set(this.t.translate('admin.growers.affiliationWarning'));
          } else {
            this.success.set(
              this.t
                .translate('admin.growers.done')
                .replace('{{name}}', ctx.grower.username)
                .replace('{{id}}', String(ctx.plantationId)),
            );
          }
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.growers.error'))),
      });
  }

  private ensureActiveSubscription(
    userId: number,
    planType: string,
    amount: number,
  ) {
    return this.api.getSubscriptionForUser(userId).pipe(
      catchError((error: unknown) => {
        if (!(error instanceof HttpErrorResponse) || error.status !== 404) {
          return throwError(() => error);
        }
        return this.api.createSubscription(userId, planType).pipe(
          tap(() => this.push(this.t.translate('admin.growers.log.subscriptionCreated'))),
          switchMap(() => this.api.getSubscriptionForUser(userId)),
        );
      }),
      switchMap((subscription) => {
        if (subscription.status.toLowerCase() === 'active') {
          return of(subscription);
        }
        if (subscription.status.toLowerCase() !== 'pending') {
          return throwError(
            () => new Error(`Subscription is not payable: ${subscription.status}`),
          );
        }
        if (this.paymentAttempts.has(userId)) {
          return throwError(
            () => new Error('A payment was already initiated for this user; reconcile its status before trying again.'),
          );
        }
        this.paymentAttempts.add(userId);
        return this.api.processPayment(userId, amount).pipe(
          tap(() => this.push(this.t.translate('admin.growers.log.paymentOk'))),
          switchMap(() => this.api.getSubscriptionForUser(userId)),
        );
      }),
      switchMap((subscription) =>
        subscription.status.toLowerCase() === 'active'
          ? of(subscription)
          : throwError(() => new Error(`Subscription is not active: ${subscription.status}`)),
      ),
    );
  }
}
