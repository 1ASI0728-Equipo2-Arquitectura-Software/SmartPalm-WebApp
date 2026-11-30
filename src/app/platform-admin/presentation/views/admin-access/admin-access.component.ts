import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin, of, throwError } from 'rxjs';
import { catchError, finalize, map, switchMap, take, throwIfEmpty } from 'rxjs/operators';
import {
  AdminApiService,
  AdminPaymentDto,
  AdminSubscriptionDto,
  AdminUserDto,
} from '../../../infrastructure/admin-api.service';
import { SubscriptionService } from '../../../../subscription-and-user-management/infrastructure/subscription-api.service';
import { SubscriptionPlan } from '../../../../subscription-and-user-management/domain/model/subscription-plan.entity';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

@Component({
  selector: 'app-admin-access',
  imports: [ReactiveFormsModule, RouterLink, DatePipe, DecimalPipe],
  templateUrl: './admin-access.component.html',
})
export class AdminAccessComponent implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly plansApi = inject(SubscriptionService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly paymentWarnings = new Map<number, { message: string; planType: string }>();
  private readonly subscriptionUsers = signal<AdminUserDto[]>([]);
  private reloadSequence = 0;
  private dataLoaded = false;
  private formInitialized = false;
  private requestedUserId: number | null = null;
  readonly t = inject(TranslationService);

  readonly users = signal<AdminUserDto[]>([]);
  readonly plans = signal<SubscriptionPlan[]>([]);
  readonly subscriptions = signal<AdminSubscriptionDto[]>([]);
  readonly payments = signal<AdminPaymentDto[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly cancelingUserId = signal<number | null>(null);
  readonly creatingSubscriptionUserId = signal<number | null>(null);
  readonly showPlanForm = signal(false);
  readonly editingPlanId = signal<string | null>(null);
  readonly savingPlan = signal(false);
  readonly deletingPlanId = signal<string | null>(null);

  readonly planForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2)]],
    price: [0, [Validators.required, Validators.min(0)]],
    billingCycle: ['Monthly', Validators.required],
    maxHectares: [null as number | null],
    maxSensors: [null as number | null],
  });

  form = this.fb.nonNullable.group({
    /** string values keep <select> simple; coerce on submit */
    userId: ['', [Validators.required]],
    planType: ['Seed', Validators.required],
    amount: [149, [Validators.required, Validators.min(0.01)]],
  });

  ngOnInit(): void {
    const rawUserId = this.route?.snapshot?.queryParamMap?.get('userId');
    const parsed = rawUserId ? Number(rawUserId) : NaN;
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      this.requestedUserId = parsed;
    }
    this.reload();
  }

  get title(): string {
    return this.t.translate('admin.access.title');
  }
  get subtitle(): string {
    return this.t.translate('admin.access.subtitle');
  }
  get userLabel(): string {
    return this.t.translate('admin.access.user');
  }
  get planLabel(): string {
    return this.t.translate('admin.access.plan');
  }
  get amountLabel(): string {
    return this.t.translate('admin.access.amount');
  }
  get submitLabel(): string {
    return this.saving()
      ? this.t.translate('admin.access.activating')
      : this.t.translate('admin.access.activate');
  }
  get help(): string {
    return this.t.translate('admin.access.help');
  }
  get plansTitle(): string {
    return this.t.translate('admin.access.plansTitle');
  }
  get plansHint(): string {
    return this.t.translate('admin.access.plansHint');
  }
  get userPlaceholder(): string {
    return this.t.translate('admin.access.userPlaceholder');
  }

  roleLabel(role: string): string {
    const r = (role || '').toLowerCase();
    if (r.includes('admin')) return this.t.translate('admin.users.role.admin');
    if (r.includes('grower')) return this.t.translate('admin.users.role.grower');
    return this.t.translate('admin.users.role.agronomist');
  }

  /** Human-readable option label (never raw ids). */
  formatUserOption(u: AdminUserDto): string {
    const name = (u.fullName || '').trim();
    const username = (u.username || '').trim();
    const role = this.roleLabel(u.role);
    if (name && username && name.toLowerCase() !== username.toLowerCase()) {
      return `${name} · ${username} · ${role}`;
    }
    if (name) return `${name} · ${role}`;
    if (username) return `${username} · ${role}`;
    return role;
  }

  displayUserName(u: AdminUserDto | undefined, fallbackId?: number): string {
    if (!u) return fallbackId ? String(fallbackId) : '';
    return (u.fullName || u.username || '').trim() || String(fallbackId ?? '');
  }

  userFor(subscription: AdminSubscriptionDto): AdminUserDto | undefined {
    return this.subscriptionUsers().find((user) => user.id === subscription.userId);
  }

  userNameById(userId: number): string {
    const user = this.subscriptionUsers().find((u) => u.id === userId);
    return this.displayUserName(user, userId);
  }

  openCreatePlan(): void {
    this.error.set('');
    this.success.set('');
    this.editingPlanId.set(null);
    this.planForm.reset({
      name: '',
      price: 0,
      billingCycle: 'Monthly',
      maxHectares: null,
      maxSensors: null,
    });
    this.showPlanForm.set(true);
  }

  openEditPlan(plan: SubscriptionPlan): void {
    this.error.set('');
    this.success.set('');
    this.editingPlanId.set(plan.id);
    this.planForm.reset({
      name: plan.name || plan.id,
      price: plan.priceMonthly ?? 0,
      billingCycle: plan.billingCycle || 'Monthly',
      maxHectares: plan.maxHectares ?? null,
      maxSensors: (plan as { maxSensors?: number | null }).maxSensors ?? null,
    });
    this.showPlanForm.set(true);
  }

  savePlan(): void {
    if (this.planForm.invalid) {
      this.planForm.markAllAsTouched();
      return;
    }
    const raw = this.planForm.getRawValue();
    const body = {
      name: raw.name.trim(),
      price: Number(raw.price),
      billingCycle: raw.billingCycle,
      maxHectares: raw.maxHectares ? Number(raw.maxHectares) : null,
      maxSensors: raw.maxSensors ? Number(raw.maxSensors) : null,
      maxPlantationHistory: null,
    };
    const editId = this.editingPlanId();
    this.savingPlan.set(true);
    this.error.set('');
    this.success.set('');
    const request$ = editId
      ? this.api.updateAdminPlan(editId, body)
      : this.api.createAdminPlan(body);
    request$
      .pipe(finalize(() => this.savingPlan.set(false)))
      .subscribe({
        next: () => {
          this.showPlanForm.set(false);
          this.editingPlanId.set(null);
          this.success.set(this.t.translate('admin.access.planSaved'));
          this.reload(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.access.planError'))),
      });
  }

  deletePlan(plan: SubscriptionPlan): void {
    const msg = this.t
      .translate('admin.access.deletePlanConfirm')
      .replace('{{name}}', plan.name || plan.id);
    if (typeof window !== 'undefined' && !window.confirm(msg)) return;
    this.deletingPlanId.set(plan.id);
    this.error.set('');
    this.success.set('');
    this.api
      .deleteAdminPlan(plan.id)
      .pipe(finalize(() => this.deletingPlanId.set(null)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.access.planDeleted'));
          this.reload(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.access.planError'))),
      });
  }

  canSelectPendingSubscription(subscription: AdminSubscriptionDto): boolean {
    const userId = subscription.userId;
    return (
      !!userId &&
      this.dataLoaded &&
      this.users().some((user) => user.id === userId) &&
      this.subscriptionStatus(subscription) === 'pending' &&
      this.hasUnambiguousSubscriptions(userId) &&
      this.subscriptionForUser(userId) === subscription
    );
  }

  selectPendingSubscription(subscription: AdminSubscriptionDto): void {
    if (!this.canSelectPendingSubscription(subscription)) return;
    const plan = this.planForSubscription(subscription);
    this.form.patchValue({
      userId: String(subscription.userId),
      planType: plan?.id ?? '',
      amount: plan?.priceMonthly ?? 0,
    });
  }

  get selectedUserId(): number {
    return Number(this.form.controls.userId.value);
  }

  reload(clearError = true, paymentUserId?: number): void {
    const sequence = ++this.reloadSequence;
    this.loading.set(true);
    if (clearError && !this.paymentWarnings.size) this.error.set('');
    forkJoin({
      users: this.api.listUsers(),
      plans: this.plansApi.getPlans(),
      payments: this.api.listAllPayments().pipe(catchError(() => of([] as AdminPaymentDto[]))),
    })
      .pipe(
        switchMap(({ users, plans, payments }) =>
          this.api
            .listSubscriptionsForUsers(users)
            .pipe(map((subscriptions) => ({ users, plans, subscriptions, payments }))),
        ),
        throwIfEmpty(() => null),
        finalize(() => {
          if (sequence === this.reloadSequence) this.loading.set(false);
        }),
      )
      .subscribe({
        next: ({ users, subscriptions, plans, payments }) => {
          if (sequence !== this.reloadSequence) return;
          const operable = users.filter((u) => {
            const r = (u.role || '').toLowerCase();
            return !r.includes('admin');
          });
          this.subscriptionUsers.set(users);
          this.users.set(operable);
          this.subscriptions.set(subscriptions);
          this.plans.set(plans);
          this.payments.set(payments);
          this.dataLoaded = true;
          for (const [userId, warning] of this.paymentWarnings) {
            const subscription = this.subscriptionForUser(userId);
            if (
              this.hasUnambiguousSubscriptions(userId) &&
              subscription &&
              this.isActive(userId) &&
              this.planForSubscription(subscription)?.id === warning.planType
            )
              this.paymentWarnings.delete(userId);
          }
          if (paymentUserId !== undefined) {
            const warning = this.paymentWarnings.get(paymentUserId);
            if (warning) {
              this.error.set(warning.message);
              this.success.set('');
            } else {
              const user = users.find((item) => item.id === paymentUserId);
              this.error.set('');
              this.success.set(
                this.t
                  .translate('admin.access.paymentSubmitted')
                  .replace('{{name}}', this.displayUserName(user, paymentUserId)),
              );
            }
          }
          const requested = this.requestedUserId;
          if (requested && operable.some((u) => u.id === requested)) {
            this.requestedUserId = null;
            const pendingSub = this.subscriptionForUser(requested);
            if (pendingSub && this.canSelectPendingSubscription(pendingSub)) {
              this.selectPendingSubscription(pendingSub);
            } else {
              this.form.patchValue({ userId: String(requested) });
            }
          }
          const current = Number(this.form.controls.userId.value);
          if (!operable.some((u) => u.id === current)) {
            this.form.patchValue({ userId: operable[0] ? String(operable[0].id) : '' });
          }
          const selectedPlan = plans.find((plan) => plan.id === this.form.controls.planType.value);
          if (!selectedPlan) {
            this.form.patchValue({
              planType: plans[0]?.id ?? '',
              amount: plans[0]?.priceMonthly ?? 0,
            });
          } else if (!this.formInitialized) {
            this.form.patchValue({ amount: selectedPlan.priceMonthly });
          }
          this.formInitialized = true;
        },
        error: (e) => {
          if (sequence !== this.reloadSequence) return;
          this.dataLoaded = false;
          this.subscriptions.set([]);
          this.subscriptionUsers.set([]);
          const warning =
            paymentUserId === undefined ? undefined : this.paymentWarnings.get(paymentUserId);
          if (warning) this.error.set(warning.message);
          const loadError = getApiErrorMessage(e, this.t.translate('admin.access.errorLoad'));
          this.error.set(this.error() ? `${this.error()} ${loadError}` : loadError);
          this.success.set('');
        },
      });
  }

  onPlanChange(): void {
    const type = this.form.controls.planType.value;
    const plan = this.plans().find((p) => p.id === type || p.name === type);
    if (plan?.priceMonthly !== undefined) {
      this.form.patchValue({ amount: plan.priceMonthly });
    }
  }

  subscriptionStatus(subscription: AdminSubscriptionDto): string {
    return (subscription.status || '').trim().toLowerCase();
  }

  private planForSubscription(subscription: AdminSubscriptionDto): SubscriptionPlan | undefined {
    const findPlan = (value: string | undefined) => {
      const normalized = value?.trim().toLowerCase();
      return normalized
        ? this.plans().find(
            (plan) =>
              plan.id.toLowerCase() === normalized || plan.name.toLowerCase() === normalized,
          )
        : undefined;
    };
    const typePlan = findPlan(subscription.planType);
    const namePlan = findPlan(subscription.planName);
    if (
      (subscription.planType?.trim() && !typePlan) ||
      (subscription.planName?.trim() && !namePlan)
    )
      return undefined;
    if (typePlan && namePlan && typePlan.id !== namePlan.id) return undefined;
    return typePlan || namePlan;
  }

  private subscriptionTimestamp(subscription: AdminSubscriptionDto): number {
    const created = Date.parse(subscription.createdAt || '');
    if (Number.isFinite(created)) return created;
    const started = Date.parse(subscription.startDate || '');
    return Number.isFinite(started) ? started : Number.NEGATIVE_INFINITY;
  }

  private hasUnambiguousSubscriptions(userId: number): boolean {
    const subscriptions = this.subscriptions().filter(
      (subscription) => subscription.userId === userId,
    );
    if (subscriptions.length < 2) return true;
    const dates = subscriptions.map((subscription) => this.subscriptionTimestamp(subscription));
    return dates.every(Number.isFinite) && new Set(dates).size === dates.length;
  }

  subscriptionForUser(userId: number): AdminSubscriptionDto | undefined {
    return this.subscriptions()
      .filter((subscription) => subscription.userId === userId)
      .sort((a, b) => this.subscriptionTimestamp(b) - this.subscriptionTimestamp(a))[0];
  }

  isActive(userId: number): boolean {
    return this.subscriptionStatus(this.subscriptionForUser(userId) || {}) === 'active';
  }

  isCancelled(userId: number): boolean {
    const status = this.subscriptionStatus(this.subscriptionForUser(userId) || {});
    return status === 'cancelled' || status === 'canceled';
  }

  canCreateRenewalSubscription(userId: number): boolean {
    const planType = this.form.controls.planType.value;
    return (
      this.dataLoaded &&
      !this.loading() &&
      !this.saving() &&
      this.creatingSubscriptionUserId() === null &&
      this.cancelingUserId() === null &&
      this.selectedUserId === userId &&
      this.users().some((user) => user.id === userId) &&
      this.hasUnambiguousSubscriptions(userId) &&
      this.isCancelled(userId) &&
      !this.paymentWarnings.has(userId) &&
      this.plans().some((plan) => plan.id === planType && plan.isActive !== false)
    );
  }

  createRenewalSubscription(userId: number): void {
    if (!this.canCreateRenewalSubscription(userId)) return;
    const planType = this.form.controls.planType.value;
    this.creatingSubscriptionUserId.set(userId);
    this.error.set('');
    this.success.set('');
    this.api
      .createSubscription(userId, planType)
      .pipe(
        take(1),
        throwIfEmpty(() => null),
        finalize(() => this.creatingSubscriptionUserId.set(null)),
      )
      .subscribe({
        next: (subscription) => {
          const responsePlan = subscription ? this.planForSubscription(subscription) : undefined;
          if (
            !subscription ||
            this.subscriptionStatus(subscription) !== 'pending' ||
            (subscription.userId !== undefined && subscription.userId !== userId) ||
            responsePlan?.id !== planType
          ) {
            this.error.set(this.t.translate('admin.access.errorActivate'));
            this.reload(false);
            return;
          }
          const user = this.users().find((item) => item.id === userId);
          this.success.set(
            this.t
              .translate('admin.access.reactivationSubmitted')
              .replace('{{name}}', this.displayUserName(user, userId)),
          );
          this.reload(false);
        },
        error: (error) => {
          this.error.set(getApiErrorMessage(error, this.t.translate('admin.access.errorActivate')));
          this.reload(false);
        },
      });
  }

  cancelSubscription(userId: number): void {
    const user = this.users().find((item) => item.id === userId);
    if (
      !this.dataLoaded ||
      this.loading() ||
      this.saving() ||
      this.creatingSubscriptionUserId() !== null ||
      !user ||
      !this.hasUnambiguousSubscriptions(userId) ||
      !this.isActive(userId) ||
      this.cancelingUserId() !== null
    )
      return;
    const confirmation = this.t
      .translate('admin.access.cancelConfirm')
      .replace('{{name}}', this.displayUserName(user, userId));
    if (typeof window !== 'undefined' && !window.confirm(confirmation)) return;
    this.cancelingUserId.set(userId);
    this.error.set('');
    this.success.set('');
    this.api
      .cancelSubscription(userId)
      .pipe(finalize(() => this.cancelingUserId.set(null)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.access.cancelSubmitted'));
          this.reload(false);
        },
        error: (error) =>
          this.error.set(getApiErrorMessage(error, this.t.translate('admin.access.cancelError'))),
      });
  }

  submit(): void {
    if (
      this.saving() ||
      this.loading() ||
      this.creatingSubscriptionUserId() !== null ||
      this.cancelingUserId() !== null
    )
      return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const raw = this.form.getRawValue();
    const userId = Number(raw.userId);
    const planType = raw.planType;
    const amount = Number(raw.amount);
    const warning = this.paymentWarnings.get(userId);
    if (warning) {
      this.error.set(warning.message);
      return;
    }
    if (
      !this.dataLoaded ||
      !Number.isSafeInteger(userId) ||
      userId <= 0 ||
      !this.users().some((user) => user.id === userId) ||
      !this.plans().some((plan) => plan.id === planType) ||
      !this.hasUnambiguousSubscriptions(userId)
    ) {
      this.error.set(this.t.translate('admin.access.errorActivate'));
      return;
    }
    if (this.isActive(userId)) {
      this.error.set(this.t.translate('admin.access.alreadyActive'));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      this.error.set(this.t.translate('admin.access.errorActivate'));
      return;
    }
    const existing = this.subscriptionForUser(userId);
    if (
      existing &&
      (this.subscriptionStatus(existing) !== 'pending' ||
        this.planForSubscription(existing)?.id !== planType)
    ) {
      this.error.set(this.t.translate('admin.access.errorActivate'));
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.paymentWarnings.set(userId, {
      message: this.t.translate('admin.access.paymentUncertain'),
      planType,
    });

    const createOrReuse = existing ? of(existing) : this.api.createSubscription(userId, planType);
    createOrReuse
      .pipe(
        take(1),
        throwIfEmpty(() => null),
        switchMap((subscription) => {
          if (
            !existing &&
            (!subscription ||
              (subscription.userId !== undefined && subscription.userId !== userId) ||
              (subscription.status !== undefined &&
                this.subscriptionStatus(subscription) !== 'pending') ||
              ((subscription.planType || subscription.planName) &&
                this.planForSubscription(subscription)?.id !== planType))
          ) {
            return throwError(() => null);
          }
          return this.api.processPayment(userId, amount).pipe(
            take(1),
            throwIfEmpty(() => null),
          );
        }),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: () => {
          this.reload(false, userId);
        },
        error: (e) => {
          const uncertain = this.t.translate('admin.access.paymentUncertain');
          const detail = getApiErrorMessage(e, '');
          const warning = detail ? `${uncertain} ${detail}` : uncertain;
          this.paymentWarnings.set(userId, { message: warning, planType });
          this.error.set(warning);
          this.reload(false);
        },
      });
  }
}
