import { Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize, map, switchMap } from 'rxjs/operators';
import {
  AdminApiService,
  AdminGatewayDeviceDto,
  AdminPlantationDetailDto,
  AdminPlantationDto,
  AdminSubscriptionDto,
  AdminUserDto,
} from '../../../infrastructure/admin-api.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';
import { AdminUserDeletionService } from '../../../application/admin-user-deletion.service';

interface AdminUserDevice extends AdminGatewayDeviceDto {
  gatewayMac: string;
  gatewayStatus: string;
  isConnected: boolean;
  plantationName?: string;
  sectorName?: string;
  plantationDetailError?: boolean;
}

interface AdminUserRow extends AdminUserDto {
  subscription?: AdminSubscriptionDto;
  plantations: AdminPlantationDto[];
  devices: AdminUserDevice[];
}

@Component({
  selector: 'app-admin-users',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './admin-users.component.html',
})
export class AdminUsersComponent implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly deletionWorkflow = inject(AdminUserDeletionService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly t = inject(TranslationService);

  readonly creatingUser = signal(false);

  readonly users = signal<AdminUserDto[]>([]);
  readonly subscriptions = signal<AdminSubscriptionDto[]>([]);
  readonly plantations = signal<AdminPlantationDto[]>([]);
  readonly userDevices = signal<AdminUserDevice[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly saving = signal(false);
  readonly deletingUserId = this.deletionWorkflow.deletingUserId;
  readonly error = signal('');
  readonly success = signal('');
  readonly search = signal('');
  readonly roleFilter = signal('all');
  readonly planFilter = signal('all');
  readonly minHectares = signal('');
  readonly maxHectares = signal('');
  readonly minDevices = signal('');
  readonly maxDevices = signal('');
  readonly selectedUserId = signal<number | null>(null);
  readonly selectedUserDetails = signal<AdminUserDto | null>(null);
  readonly detailLoading = signal(false);
  readonly detailError = signal('');
  readonly editingPlantationId = signal<number | null>(null);
  readonly savingPlantation = signal(false);
  readonly editingUser = signal(false);
  readonly savingUserEdit = signal(false);
  readonly assigningPlantationId = signal<number | null>(null);
  readonly selectedAgronomistByPlantation = signal<Record<number, string>>({});

  readonly agronomists = computed(() =>
    this.users().filter((u) => (u.role || '').toLowerCase().includes('agronom')),
  );

  readonly userEditForm = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(2)]],
    username: ['', [Validators.required, Validators.minLength(3)]],
    email: ['', [Validators.required, Validators.email]],
  });

  readonly plantationForm = this.fb.nonNullable.group({
    name: ['', Validators.required],
    hectares: [0, [Validators.required, Validators.min(0.1)]],
    address: ['', Validators.required],
    coordinates: [''],
  });

  readonly planOptions = computed(() => [
    ...new Set(
      this.subscriptions()
        .map((subscription) => this.subscriptionPlan(subscription))
        .filter(Boolean),
    ),
  ]);

  readonly rows = computed<AdminUserRow[]>(() => {
    const subscriptionsByUser = new Map<number, AdminSubscriptionDto>();
    for (const subscription of this.subscriptions()) {
      if (subscription.userId !== undefined)
        subscriptionsByUser.set(subscription.userId, subscription);
    }
    return this.users().map((user) => ({
      ...user,
      subscription: subscriptionsByUser.get(user.id),
      plantations: this.plantations().filter(
        (plantation) => (plantation.palmGrowerId ?? plantation.ownerId) === user.id,
      ),
      devices: this.userDevices().filter((device) => device.ownerUserId === user.id),
    }));
  });

  readonly filteredRows = computed(() => {
    const query = this.search().trim().toLowerCase();
    const role = this.roleFilter();
    const plan = this.planFilter();
    const minHa = this.numberOrNull(this.minHectares());
    const maxHa = this.numberOrNull(this.maxHectares());
    const minDeviceCount = this.numberOrNull(this.minDevices());
    const maxDeviceCount = this.numberOrNull(this.maxDevices());
    return this.rows().filter((user) => {
      const matchesQuery =
        !query ||
        [user.id, user.fullName, user.username, user.email].some((value) =>
          String(value ?? '')
            .toLowerCase()
            .includes(query),
        );
      const userRole = (user.role || '').toLowerCase();
      const matchesRole =
        role === 'all' ||
        (role === 'grower'
          ? userRole.includes('grower')
          : role === 'agronomist'
            ? userRole.includes('agronom')
            : userRole.includes('admin'));
      const matchesPlan = plan === 'all' || this.subscriptionPlan(user.subscription) === plan;
      if (
        !this.isGrower(user) &&
        (minHa !== null || maxHa !== null || minDeviceCount !== null || maxDeviceCount !== null)
      )
        return false;
      const hectares = user.plantations.reduce(
        (sum, plantation) => sum + (plantation.hectares ?? 0),
        0,
      );
      const matchesHectares =
        (minHa === null || hectares >= minHa) && (maxHa === null || hectares <= maxHa);
      const matchesDevices =
        (minDeviceCount === null || user.devices.length >= minDeviceCount) &&
        (maxDeviceCount === null || user.devices.length <= maxDeviceCount);
      return matchesQuery && matchesRole && matchesPlan && matchesHectares && matchesDevices;
    });
  });

  readonly selectedUser = computed<AdminUserRow | null>(() => {
    const row = this.rows().find((user) => user.id === this.selectedUserId()) ?? null;
    const details = this.selectedUserDetails();
    return row && details?.id === row.id ? { ...row, ...details } : row;
  });

  form = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(2)]],
    username: ['', [Validators.required, Validators.minLength(3)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
    role: ['Agronomist' as 'Agronomist' | 'PalmGrower', Validators.required],
  });

  private readonly refreshAfterDeletion = effect(() => {
    if (this.deletionWorkflow.lastResult()?.status === 'completed') this.reload();
  });

  ngOnInit(): void {
    const initialFragment = this.route.snapshot.fragment;
    let handledInitialFragment = false;
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const view = params.get('view');
        const requestedId = Number(params.get('userId'));
        if (view === 'create' || (!handledInitialFragment && initialFragment === 'create-user')) {
          handledInitialFragment = true;
          this.creatingUser.set(true);
          this.selectedUserId.set(null);
          this.selectedUserDetails.set(null);
          this.editingUser.set(false);
          this.editingPlantationId.set(null);
          return;
        }
        handledInitialFragment = true;
        if (Number.isInteger(requestedId) && requestedId > 0) {
          this.creatingUser.set(false);
          if (this.selectedUserId() !== requestedId) {
            this.loadUserDetailById(requestedId);
          }
          return;
        }
        this.creatingUser.set(false);
        this.selectedUserId.set(null);
        this.selectedUserDetails.set(null);
        this.editingUser.set(false);
        this.editingPlantationId.set(null);
      });
    this.reload();
  }

  get title(): string {
    return this.t.translate('admin.users.title');
  }
  get subtitle(): string {
    return this.t.translate('admin.users.subtitle');
  }
  get createTitle(): string {
    return this.t.translate('admin.users.createTitle');
  }
  get listTitle(): string {
    return this.t.translate('admin.users.listTitle');
  }
  get fullNameLabel(): string {
    return this.t.translate('admin.users.fullName');
  }
  get usernameLabel(): string {
    return this.t.translate('admin.users.username');
  }
  get emailLabel(): string {
    return this.t.translate('admin.users.email');
  }
  get passwordLabel(): string {
    return this.t.translate('admin.users.password');
  }
  get roleFieldLabel(): string {
    return this.t.translate('admin.users.roleLabel');
  }
  get emptyLabel(): string {
    return this.t.translate('admin.users.empty');
  }
  get submitLabel(): string {
    return this.saving()
      ? this.t.translate('admin.users.creating')
      : this.t.translate('admin.users.create');
  }
  get roleHelp(): string {
    return this.t.translate('admin.users.roleHelp');
  }
  get reloadLabel(): string {
    return this.t.translate('admin.users.reload');
  }
  get deleteLabel(): string {
    return this.t.translate('admin.users.delete');
  }
  get deletingLabel(): string {
    return this.t.translate('admin.users.deleting');
  }

  /** Two creatable product roles (Administrator is seed-only). */
  readonly roleOptions: { value: 'Agronomist' | 'PalmGrower'; labelKey: string }[] = [
    { value: 'Agronomist', labelKey: 'admin.users.role.agronomist' },
    { value: 'PalmGrower', labelKey: 'admin.users.role.grower' },
  ];

  roleOptionLabel(key: string): string {
    return this.t.translate(key);
  }

  tr(key: string): string {
    return this.t.translate(key);
  }

  roleLabel(role: string): string {
    const r = (role || '').toLowerCase();
    if (r.includes('admin')) return this.t.translate('admin.users.role.admin');
    if (r.includes('grower')) return this.t.translate('admin.users.role.grower');
    return this.t.translate('admin.users.role.agronomist');
  }

  subscriptionPlan(subscription?: AdminSubscriptionDto): string {
    return subscription?.planType || subscription?.planName || '';
  }

  subscriptionStatus(subscription?: AdminSubscriptionDto): string {
    return subscription?.status || '';
  }

  subscriptionSummary(subscription?: AdminSubscriptionDto): string {
    return (
      [this.subscriptionPlan(subscription), this.subscriptionStatus(subscription)]
        .filter(Boolean)
        .join(' · ') || '—'
    );
  }

  isGrower(user: AdminUserDto): boolean {
    return (user.role || '').toLowerCase().includes('grower');
  }

  hectaresFor(user: AdminUserRow): number {
    return user.plantations.reduce((sum, plantation) => sum + (plantation.hectares ?? 0), 0);
  }

  openCreateUser(): void {
    this.error.set('');
    this.success.set('');
    this.selectedUserId.set(null);
    this.selectedUserDetails.set(null);
    this.editingUser.set(false);
    this.editingPlantationId.set(null);
    this.creatingUser.set(true);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: 'create' },
    });
  }

  backToList(): void {
    this.creatingUser.set(false);
    this.selectedUserId.set(null);
    this.selectedUserDetails.set(null);
    this.editingUser.set(false);
    this.editingPlantationId.set(null);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {},
    });
  }

  selectUser(user: AdminUserDto): void {
    this.creatingUser.set(false);
    this.editingUser.set(false);
    this.loadUserDetailById(user.id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { userId: user.id },
    });
  }

  private loadUserDetailById(userId: number): void {
    this.editingPlantationId.set(null);
    this.selectedUserId.set(userId);
    this.selectedUserDetails.set(null);
    this.detailLoading.set(true);
    this.detailError.set('');
    this.api
      .getUser(userId)
      .pipe(
        finalize(() => {
          if (this.selectedUserId() === userId) this.detailLoading.set(false);
        }),
      )
      .subscribe({
        next: (details) => {
          if (this.selectedUserId() === userId) this.selectedUserDetails.set(details);
        },
        error: (error) => {
          if (this.selectedUserId() === userId) {
            this.detailError.set(
              getApiErrorMessage(error, this.t.translate('admin.users.errorDetail')),
            );
          }
        },
      });
  }

  editPlantation(plantation: AdminPlantationDto): void {
    this.editingPlantationId.set(plantation.id);
    this.plantationForm.reset({
      name: plantation.name ?? '',
      hectares: plantation.hectares ?? 0,
      address: plantation.address ?? '',
      coordinates: plantation.coordinates ?? '',
    });
    this.error.set('');
    this.success.set('');
  }

  savePlantation(): void {
    const id = this.editingPlantationId();
    const selected = this.selectedUser();
    if (this.savingPlantation() || !id || !selected?.plantations.some((item) => item.id === id))
      return;
    const value = this.plantationForm.getRawValue();
    if (
      this.plantationForm.invalid ||
      !value.name.trim() ||
      !value.address.trim() ||
      !Number.isFinite(value.hectares)
    ) {
      this.plantationForm.markAllAsTouched();
      this.error.set(this.t.translate('admin.users.invalidPlantation'));
      return;
    }
    this.savingPlantation.set(true);
    this.error.set('');
    this.api
      .updatePlantation(id, {
        name: value.name.trim(),
        hectares: value.hectares,
        address: value.address.trim(),
        coordinates: value.coordinates.trim() || null,
      })
      .pipe(finalize(() => this.savingPlantation.set(false)))
      .subscribe({
        next: () => {
          this.editingPlantationId.set(null);
          this.success.set(this.t.translate('admin.users.plantationUpdated'));
          this.reload();
        },
        error: (error) =>
          this.error.set(
            getApiErrorMessage(error, this.t.translate('admin.users.plantationUpdateError')),
          ),
      });
  }

  private numberOrNull(value: string): number | null {
    if (!value.trim()) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }

  canDeleteUser(user: AdminUserDto): boolean {
    return !(user.role || '').toLowerCase().includes('admin');
  }

  deleteUser(user: AdminUserDto): void {
    if (!this.canDeleteUser(user) || this.deletingUserId() !== null) return;
    const confirmation = this.t
      .translate('admin.users.deleteConfirm')
      .replace('{{name}}', user.fullName || user.username);
    if (typeof window !== 'undefined' && !window.confirm(confirmation)) return;

    this.error.set('');
    this.deletionWorkflow.start(user);
  }

  roleChipBg(role: string): string {
    const r = (role || '').toLowerCase();
    if (r.includes('admin')) return 'rgba(14,165,184,0.12)';
    if (r.includes('grower')) return 'rgba(245,158,11,0.12)';
    return 'rgba(76,205,130,0.15)';
  }

  roleChipFg(role: string): string {
    const r = (role || '').toLowerCase();
    if (r.includes('admin')) return 'var(--color-accent-cyan)';
    if (r.includes('grower')) return 'var(--color-warning)';
    return 'var(--color-brand-primary)';
  }

  reload(): void {
    this.loading.set(true);
    this.loadError.set('');
    forkJoin({
      users: this.api.listUsers(),
      plantations: this.api.listPlantations(),
      gateways: this.api.listAdminGateways(),
    })
      .pipe(
        switchMap((data) => {
          const devices$ = data.gateways.length
            ? forkJoin(
                data.gateways.map((gateway) =>
                  this.api.getAdminGatewayDevices(gateway.mac).pipe(
                    map((result) =>
                      (result.devices ?? []).map((device) => ({
                        ...device,
                        gatewayMac: gateway.mac,
                        gatewayStatus: gateway.status,
                        isConnected: gateway.isConnected,
                      })),
                    ),
                  ),
                ),
              )
            : of([]);
          return forkJoin({
            devices: devices$,
            subscriptions: this.api.listSubscriptionsForUsers(data.users),
          }).pipe(
            switchMap(({ devices, subscriptions }) => {
              const flatDevices = devices.flat();
              const plantationIds = [
                ...new Set(flatDevices.map((device) => device.plantationId).filter((id) => id > 0)),
              ];
              const details$ = plantationIds.length
                ? forkJoin(
                    plantationIds.map((id) =>
                      this.api.getPlantation(id).pipe(
                        map((detail) => ({ id, detail, failed: false })),
                        catchError(() =>
                          of({ id, detail: null as AdminPlantationDetailDto | null, failed: true }),
                        ),
                      ),
                    ),
                  )
                : of([]);
              return details$.pipe(
                map((details) => ({
                  ...data,
                  subscriptions,
                  devices: flatDevices.map((device) => {
                    const match = details.find((detail) => detail.id === device.plantationId);
                    const sector = match?.detail?.sectors?.find(
                      (item) => item.id === device.sectorId,
                    );
                    return {
                      ...device,
                      plantationName:
                        match?.detail?.name ??
                        data.plantations.find((item) => item.id === device.plantationId)?.name,
                      sectorName: sector?.name ?? sector?.sectorName,
                      plantationDetailError: match?.failed ?? false,
                    };
                  }),
                })),
              );
            }),
          );
        }),
      )
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ users, subscriptions, plantations, devices }) => {
          this.users.set(users);
          this.subscriptions.set(subscriptions);
          this.plantations.set(plantations);
          this.userDevices.set(devices);
          if (
            this.selectedUserId() !== null &&
            !users.some((user) => user.id === this.selectedUserId())
          ) {
            this.selectedUserId.set(null);
            this.selectedUserDetails.set(null);
          }
        },
        error: (e) =>
          this.loadError.set(getApiErrorMessage(e, this.t.translate('admin.users.errorLoad'))),
      });
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    const raw = this.form.getRawValue();
    if (
      raw.fullName.trim().length < 2 ||
      raw.username.trim().length < 3 ||
      raw.email.trim() !== raw.email
    ) {
      this.saving.set(false);
      this.error.set(this.t.translate('admin.users.errorInvalid'));
      return;
    }
    this.api
      .createUser({
        fullName: raw.fullName.trim(),
        username: raw.username.trim(),
        email: raw.email.trim(),
        password: raw.password,
        role: raw.role,
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (u) => {
          this.success.set(
            this.t.translate('admin.users.created').replace('{{name}}', u.username || raw.username),
          );
          this.form.reset({
            fullName: '',
            username: '',
            email: '',
            password: '',
            role: 'Agronomist',
          });
          this.backToList();
          this.reload();
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.users.errorCreate'))),
      });
  }

  startEditUser(user: AdminUserDto): void {
    this.error.set('');
    this.success.set('');
    this.userEditForm.reset({
      fullName: user.fullName || '',
      username: user.username || '',
      email: user.email || '',
    });
    this.editingUser.set(true);
  }

  saveUserEdit(): void {
    const userId = this.selectedUserId();
    if (!userId || this.userEditForm.invalid) {
      this.userEditForm.markAllAsTouched();
      return;
    }
    const raw = this.userEditForm.getRawValue();
    this.savingUserEdit.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .updateUser(userId, {
        fullName: raw.fullName.trim(),
        username: raw.username.trim(),
        email: raw.email.trim(),
      })
      .pipe(finalize(() => this.savingUserEdit.set(false)))
      .subscribe({
        next: (updated) => {
          this.editingUser.set(false);
          this.selectedUserDetails.set(updated);
          this.success.set(this.t.translate('admin.users.userUpdated'));
          this.reload();
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.users.userUpdateError'))),
      });
  }

  setAgronomistSelection(plantationId: number, agronomistId: string): void {
    this.selectedAgronomistByPlantation.update((prev) => ({
      ...prev,
      [plantationId]: agronomistId,
    }));
  }

  assignAgronomistToPlantation(plantationId: number): void {
    const rawId = this.selectedAgronomistByPlantation()[plantationId];
    const agronomistId = Number(rawId);
    if (!Number.isInteger(agronomistId) || agronomistId <= 0) return;
    this.assigningPlantationId.set(plantationId);
    this.error.set('');
    this.success.set('');
    this.api
      .createAffiliation(agronomistId, plantationId)
      .pipe(finalize(() => this.assigningPlantationId.set(null)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.users.agronomistAssigned'));
        },
        error: (e) =>
          this.error.set(
            getApiErrorMessage(e, this.t.translate('admin.users.agronomistAssignError')),
          ),
      });
  }
}
