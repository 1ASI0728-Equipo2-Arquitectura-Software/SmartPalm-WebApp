import { Component, DestroyRef, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';
import {
  AdminApiService,
  AdminPlantationDetailDto,
  AdminPlantationDto,
  AdminUserDto,
  AffiliationDto,
} from '../../../infrastructure/admin-api.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

@Component({
  selector: 'app-admin-plantations',
  imports: [RouterLink, FormsModule, ReactiveFormsModule],
  templateUrl: './admin-plantations.component.html',
})
export class AdminPlantationsComponent implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly t = inject(TranslationService);

  readonly plantations = signal<AdminPlantationDto[]>([]);
  readonly growers = signal<AdminUserDto[]>([]);
  readonly agronomists = signal<AdminUserDto[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');

  // List filters
  readonly searchQuery = signal('');
  readonly selectedGrowerId = signal<number>(0);

  // Detail state (?plantationId=)
  readonly selectedPlantationId = signal<number | null>(null);
  readonly detail = signal<AdminPlantationDetailDto | null>(null);
  readonly affiliations = signal<AffiliationDto[]>([]);
  readonly detailLoading = signal(false);
  readonly assignAgronomistId = signal<number>(0);
  readonly newSectorName = signal('');

  // Create/Edit modal
  readonly modalMode = signal<'create' | 'edit' | null>(null);
  readonly editingPlantationId = signal<number | null>(null);

  readonly form = this.fb.nonNullable.group({
    palmGrowerId: [0, [Validators.required, Validators.min(1)]],
    name: ['', [Validators.required, Validators.minLength(2)]],
    hectares: [10, [Validators.required, Validators.min(0.1)]],
    address: ['', [Validators.required, Validators.minLength(2)]],
    coordinates: [''],
  });

  readonly filteredPlantations = computed(() => {
    const growerId = this.selectedGrowerId();
    const q = this.searchQuery().trim().toLowerCase();
    return this.plantations().filter((p) => {
      const ownerId = p.palmGrowerId ?? p.ownerId ?? 0;
      if (growerId && ownerId !== growerId) return false;
      if (!q) return true;
      return [
        String(p.id),
        p.name || '',
        p.address || '',
        p.status || '',
        this.growerName(ownerId),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  });

  readonly availableAgronomistsToAssign = computed(() => {
    const assignedIds = new Set(
      this.affiliations()
        .map((a) => a.agronomistId)
        .filter((id): id is number => typeof id === 'number'),
    );
    return this.agronomists().filter((a) => !assignedIds.has(a.id));
  });

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.modalMode()) this.closeModal();
  }

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const rawId = Number(params.get('plantationId') || 0);
        if (Number.isInteger(rawId) && rawId > 0) {
          if (this.selectedPlantationId() !== rawId) {
            this.selectedPlantationId.set(rawId);
            this.loadDetail(rawId);
          }
        } else {
          this.selectedPlantationId.set(null);
          this.detail.set(null);
          this.affiliations.set([]);
        }
      });

    this.reload();
  }

  reload(clearMessages = true): void {
    this.loading.set(true);
    if (clearMessages) {
      this.error.set('');
      this.success.set('');
    }
    forkJoin({
      plantations: this.api.listPlantations().pipe(catchError(() => of([] as AdminPlantationDto[]))),
      growers: this.api.listGrowers().pipe(catchError(() => of([] as AdminUserDto[]))),
      agronomists: this.api.listAgronomists().pipe(catchError(() => of([] as AdminUserDto[]))),
    })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ plantations, growers, agronomists }) => {
          this.plantations.set(plantations);
          this.growers.set(growers);
          this.agronomists.set(agronomists);
          const currentId = this.selectedPlantationId();
          if (currentId) {
            this.loadDetail(currentId);
          }
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.plantations.errorLoad'))),
      });
  }

  openDetail(plantation: AdminPlantationDto): void {
    this.error.set('');
    this.success.set('');
    this.selectedPlantationId.set(plantation.id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { plantationId: plantation.id },
    });
    this.loadDetail(plantation.id);
  }

  closeDetail(): void {
    this.selectedPlantationId.set(null);
    this.detail.set(null);
    this.affiliations.set([]);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {},
    });
  }

  loadDetail(plantationId: number): void {
    this.detailLoading.set(true);
    forkJoin({
      detail: this.api.getPlantation(plantationId).pipe(catchError(() => of(null))),
      affiliations: this.api
        .listPlantationAffiliations(plantationId)
        .pipe(catchError(() => of([] as AffiliationDto[]))),
    })
      .pipe(finalize(() => this.detailLoading.set(false)))
      .subscribe(({ detail, affiliations }) => {
        this.detail.set(detail);
        this.affiliations.set(affiliations);
        const firstAvailable = this.availableAgronomistsToAssign()[0];
        this.assignAgronomistId.set(firstAvailable?.id ?? 0);
      });
  }

  growerName(id: number | null | undefined): string {
    if (!id) return '—';
    const g = this.growers().find((u) => u.id === id);
    return g?.fullName || g?.username || `#${id}`;
  }

  agronomistInfo(id: number | null | undefined): AdminUserDto | undefined {
    if (!id) return undefined;
    return this.agronomists().find((a) => a.id === id);
  }

  // ── Create / Edit Modal ───────────────────────────────────
  openCreateModal(): void {
    this.error.set('');
    this.success.set('');
    this.editingPlantationId.set(null);
    const defaultGrower = this.selectedGrowerId() || (this.growers()[0]?.id ?? 0);
    this.form.reset({
      palmGrowerId: defaultGrower,
      name: '',
      hectares: 10,
      address: '',
      coordinates: '',
    });
    this.modalMode.set('create');
  }

  openEditModal(p: AdminPlantationDto): void {
    this.error.set('');
    this.success.set('');
    this.editingPlantationId.set(p.id);
    this.form.reset({
      palmGrowerId: p.palmGrowerId ?? p.ownerId ?? (this.growers()[0]?.id ?? 1),
      name: p.name || '',
      hectares: p.hectares ?? 1,
      address: p.address || '',
      coordinates: p.coordinates || '',
    });
    this.modalMode.set('edit');
  }

  closeModal(): void {
    this.modalMode.set(null);
    this.editingPlantationId.set(null);
  }

  savePlantation(): void {
    if (this.form.invalid || this.saving()) {
      this.form.markAllAsTouched();
      return;
    }
    const raw = this.form.getRawValue();
    const editId = this.editingPlantationId();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');

    const req$ = editId
      ? this.api.updatePlantation(editId, {
          name: raw.name.trim(),
          hectares: Number(raw.hectares),
          address: raw.address.trim(),
          coordinates: raw.coordinates.trim() || null,
        })
      : this.api.createPlantation({
          palmGrowerId: Number(raw.palmGrowerId),
          name: raw.name.trim(),
          hectares: Number(raw.hectares),
          address: raw.address.trim(),
        });

    req$
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.closeModal();
          this.success.set(this.t.translate('admin.plantations.saved'));
          this.reload(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.plantations.errorSave'))),
      });
  }

  deletePlantation(p: AdminPlantationDto): void {
    const msg = this.t
      .translate('admin.plantations.deleteConfirm')
      .replace('{{name}}', p.name || `#${p.id}`);
    if (typeof window !== 'undefined' && !window.confirm(msg)) return;
    if (this.saving()) return;

    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .deleteAdminPlantation(p.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          if (this.selectedPlantationId() === p.id) {
            this.closeDetail();
          }
          this.success.set(this.t.translate('admin.plantations.deleted'));
          this.reload(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.plantations.errorDelete'))),
      });
  }

  // ── Agronomist Affiliations ───────────────────────────────
  assignAgronomist(): void {
    const plantationId = this.selectedPlantationId();
    const agroId = this.assignAgronomistId();
    if (!plantationId || !agroId || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .createAffiliation(agroId, plantationId)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.users.agronomistAssigned'));
          this.loadDetail(plantationId);
        },
        error: (e) =>
          this.error.set(
            getApiErrorMessage(e, this.t.translate('admin.users.agronomistAssignError')),
          ),
      });
  }

  detachAgronomist(agronomistId: number | undefined): void {
    const plantationId = this.selectedPlantationId();
    if (!plantationId || !agronomistId || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .detachAffiliation(agronomistId, plantationId)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.plantations.agronomistDetached'));
          this.loadDetail(plantationId);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.plantations.errorSave'))),
      });
  }

  // ── Sectors ───────────────────────────────────────────────
  addSector(): void {
    const plantationId = this.selectedPlantationId();
    const name = this.newSectorName().trim();
    if (!plantationId || !name || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .assignSector(plantationId, { sectorName: name, iotDeviceMacAddress: null })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.newSectorName.set('');
          this.success.set(this.t.translate('admin.plantations.sectorAdded'));
          this.loadDetail(plantationId);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.plantations.errorSave'))),
      });
  }

  removeSector(sectorId: number | undefined): void {
    const plantationId = this.selectedPlantationId();
    if (!plantationId || !sectorId || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .removeAdminSector(plantationId, sectorId)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.plantations.sectorRemoved'));
          this.loadDetail(plantationId);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.plantations.errorDelete'))),
      });
  }
}
