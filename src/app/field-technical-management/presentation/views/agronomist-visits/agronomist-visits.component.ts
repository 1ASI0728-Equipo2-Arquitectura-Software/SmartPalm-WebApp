import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';
import {
  AgronomistFieldVisitDto,
  AgronomistInspectionDto,
  AgronomistOperationsApiService,
  AgronomistPlantationDto,
} from '../../../infrastructure/agronomist-operations-api.service';
import { AuthService } from '../../../../shared/infrastructure/auth.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

@Component({
  selector: 'app-agronomist-visits',
  imports: [RouterLink, FormsModule, ReactiveFormsModule, DatePipe],
  templateUrl: './agronomist-visits.component.html',
})
export class AgronomistVisitsComponent implements OnInit {
  private readonly api = inject(AgronomistOperationsApiService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  readonly t = inject(TranslationService);

  readonly plantations = signal<AgronomistPlantationDto[]>([]);
  readonly selectedPlantationId = signal<number>(0);
  readonly visits = signal<AgronomistFieldVisitDto[]>([]);
  readonly inspections = signal<AgronomistInspectionDto[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly addingObsInspectionId = signal<number | null>(null);

  readonly observationCategories = [
    'General',
    'Phytosanitary',
    'SoilCondition',
    'PlantDevelopment',
    'Irrigation',
  ] as const;

  readonly observationSeverities = ['Low', 'Medium', 'High'] as const;

  readonly sectors = computed(() => {
    const p = this.plantations().find((x) => x.id === this.selectedPlantationId());
    return p?.sectors ?? [];
  });

  readonly inProgressVisits = computed(() =>
    this.visits().filter((v) => v.status === 'InProgress'),
  );

  readonly visitForm = this.fb.nonNullable.group({
    scheduledDate: [new Date().toISOString().slice(0, 10), Validators.required],
    objectives: ['', [Validators.required, Validators.minLength(3)]],
  });

  readonly inspectionForm = this.fb.nonNullable.group({
    visitId: [0, [Validators.required, Validators.min(1)]],
    sectorId: [0, [Validators.required, Validators.min(1)]],
    category: ['General', Validators.required],
    severity: ['Low', Validators.required],
    description: ['', [Validators.required, Validators.minLength(3)]],
  });

  readonly observationForm = this.fb.nonNullable.group({
    category: ['General', Validators.required],
    severity: ['Low', Validators.required],
    description: ['', [Validators.required, Validators.minLength(3)]],
  });

  private get agronomistId(): number {
    return Number(this.auth.currentUser?.id ?? 0);
  }

  ngOnInit(): void {
    const requestedPlantation = Number(this.route.snapshot.queryParamMap.get('plantationId') || 0);
    this.loading.set(true);
    this.api
      .listAffiliatedPlantations(this.agronomistId)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (rows) => {
          this.plantations.set(rows);
          if (!rows.length) return;
          const initial = rows.some((p) => p.id === requestedPlantation)
            ? requestedPlantation
            : rows[0].id;
          this.onPlantationChange(initial);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  onPlantationChange(plantationId: number): void {
    this.selectedPlantationId.set(plantationId);
    if (!plantationId) {
      this.visits.set([]);
      this.inspections.set([]);
      return;
    }
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      visits: this.api
        .listVisits({ agronomistId: this.agronomistId, plantationId })
        .pipe(catchError(() => of([] as AgronomistFieldVisitDto[]))),
      inspections: this.api
        .listInspections(plantationId)
        .pipe(catchError(() => of([] as AgronomistInspectionDto[]))),
    })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ visits, inspections }) => {
          this.visits.set(visits);
          this.inspections.set(inspections);
          const firstInProgress = visits.find((v) => v.status === 'InProgress');
          const firstSector = this.sectors()[0];
          this.inspectionForm.patchValue({
            visitId: firstInProgress?.id ?? 0,
            sectorId: firstSector?.id ?? 0,
          });
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  sectorName(sectorId: number): string {
    const s = this.sectors().find((x) => x.id === sectorId);
    return s?.name || s?.sectorName || `#${sectorId}`;
  }

  visitStatusLabel(status: string): string {
    const key = `admin.operations.visitStatuses.${status}`;
    const v = this.t.translate(key);
    return v === key ? status : v;
  }

  observationCategoryLabel(category: string): string {
    const key = `admin.operations.observationCategories.${category}`;
    const v = this.t.translate(key);
    return v === key ? category : v;
  }

  observationSeverityLabel(severity: string): string {
    const key = `admin.operations.observationSeverities.${severity}`;
    const v = this.t.translate(key);
    return v === key ? severity : v;
  }

  planVisit(): void {
    const plantationId = this.selectedPlantationId();
    if (!plantationId || this.visitForm.invalid || this.saving()) {
      this.visitForm.markAllAsTouched();
      return;
    }
    const raw = this.visitForm.getRawValue();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .planVisit({
        plantationId,
        agronomistId: this.agronomistId,
        scheduledDate: raw.scheduledDate,
        objectives: raw.objectives.trim(),
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.visitForm.patchValue({ objectives: '' });
          this.success.set(this.t.translate('admin.operations.saved'));
          this.onPlantationChange(plantationId);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  startVisit(v: AgronomistFieldVisitDto): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .startVisit(v.id, this.agronomistId)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.saved'));
          this.onPlantationChange(this.selectedPlantationId());
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  completeVisit(v: AgronomistFieldVisitDto): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .completeVisit(v.id, this.agronomistId)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.saved'));
          this.onPlantationChange(this.selectedPlantationId());
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  cancelVisit(v: AgronomistFieldVisitDto): void {
    if (this.saving()) return;
    const reason =
      typeof window !== 'undefined'
        ? window.prompt(this.t.translate('admin.operations.cancelReasonPrompt'))
        : 'Cancelled';
    if (!reason || !reason.trim()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .cancelVisit(v.id, this.agronomistId, reason.trim())
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.saved'));
          this.onPlantationChange(this.selectedPlantationId());
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  registerInspection(): void {
    if (this.inspectionForm.invalid || this.saving()) {
      this.inspectionForm.markAllAsTouched();
      return;
    }
    const raw = this.inspectionForm.getRawValue();
    const visit = this.inProgressVisits().find((v) => v.id === Number(raw.visitId));
    if (!visit) {
      this.error.set(this.t.translate('admin.operations.inspectionRequiresInProgress'));
      return;
    }
    const nowIso = new Date().toISOString();
    const clientReference =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `00000000-0000-4000-8000-${String(Date.now()).slice(-12).padStart(12, '0')}`;

    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .registerInspection(visit.id, {
        clientReference,
        sectorId: Number(raw.sectorId),
        agronomistId: this.agronomistId,
        observations: [
          {
            description: raw.description.trim(),
            category: raw.category,
            severity: raw.severity,
            photoReferences: [],
            observedAt: nowIso,
          },
        ],
        inspectedAt: nowIso,
        linkedAlertIds: [],
        offline: false,
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.inspectionForm.patchValue({ description: '' });
          this.success.set(this.t.translate('admin.operations.saved'));
          this.onPlantationChange(this.selectedPlantationId());
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  startAddObservation(inspectionId: number): void {
    this.addingObsInspectionId.set(inspectionId);
    this.observationForm.reset({ category: 'General', severity: 'Low', description: '' });
  }

  saveObservation(inspectionId: number): void {
    if (this.observationForm.invalid || this.saving()) {
      this.observationForm.markAllAsTouched();
      return;
    }
    const raw = this.observationForm.getRawValue();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .addObservation(inspectionId, {
        description: raw.description.trim(),
        category: raw.category,
        severity: raw.severity,
        photoReferences: [],
        observedAt: new Date().toISOString(),
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.addingObsInspectionId.set(null);
          this.success.set(this.t.translate('admin.operations.saved'));
          this.onPlantationChange(this.selectedPlantationId());
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }
}
