import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';
import {
  AdminApiService,
  AdminFieldInspectionDto,
  AdminFieldInterventionDto,
  AdminFieldVisitDto,
  AdminPlantationDto,
  AdminSectorDto,
  AdminTechnicalReportDto,
  AdminUserDto,
} from '../../../infrastructure/admin-api.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

export type AdminOperationsTab = 'visits' | 'interventions' | 'reports';

@Component({
  selector: 'app-admin-operations',
  imports: [RouterLink, FormsModule, ReactiveFormsModule, DatePipe],
  templateUrl: './admin-operations.component.html',
})
export class AdminOperationsComponent implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly t = inject(TranslationService);

  readonly activeTab = signal<AdminOperationsTab>('visits');
  readonly plantations = signal<AdminPlantationDto[]>([]);
  readonly agronomists = signal<AdminUserDto[]>([]);
  readonly sectors = signal<AdminSectorDto[]>([]);
  readonly selectedPlantationId = signal<number>(0);
  readonly selectedSectorId = signal<number>(0);

  readonly visits = signal<AdminFieldVisitDto[]>([]);
  readonly inProgressVisits = computed(() =>
    this.visits().filter((v) => v.status === 'InProgress'),
  );
  readonly inspections = signal<AdminFieldInspectionDto[]>([]);
  readonly interventions = signal<AdminFieldInterventionDto[]>([]);
  readonly reports = signal<AdminTechnicalReportDto[]>([]);

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');

  readonly interventionTypes = [
    'Fertilization',
    'PestControl',
    'IrrigationAdjustment',
    'Pruning',
    'SoilAmendment',
    'Other',
  ] as const;

  readonly observationCategories = [
    'General',
    'Phytosanitary',
    'SoilCondition',
    'PlantDevelopment',
    'Irrigation',
  ] as const;

  readonly observationSeverities = ['Low', 'Medium', 'High'] as const;

  readonly visitForm = this.fb.nonNullable.group({
    agronomistId: [0, [Validators.required, Validators.min(1)]],
    scheduledDate: [new Date().toISOString().slice(0, 10), Validators.required],
    objectives: ['', [Validators.required, Validators.minLength(3)]],
  });

  readonly inspectionForm = this.fb.nonNullable.group({
    visitId: [0, [Validators.required, Validators.min(1)]],
    sectorId: [0, [Validators.required, Validators.min(1)]],
    agronomistId: [0, [Validators.required, Validators.min(1)]],
    category: ['General', Validators.required],
    severity: ['Low', Validators.required],
    description: ['', [Validators.required, Validators.minLength(3)]],
  });

  readonly interventionForm = this.fb.nonNullable.group({
    sectorId: [0],
    registeredBy: [0, [Validators.required, Validators.min(1)]],
    performedBy: ['', [Validators.required, Validators.minLength(2)]],
    type: ['Fertilization', Validators.required],
    description: ['', [Validators.required, Validators.minLength(3)]],
    executionDate: [new Date().toISOString().slice(0, 10), Validators.required],
  });

  readonly reportForm = this.fb.nonNullable.group({
    agronomistId: [0, [Validators.required, Validators.min(1)]],
    title: ['', [Validators.required, Validators.minLength(3)]],
    content: ['', [Validators.required, Validators.minLength(5)]],
    findings: [''],
  });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const raw = params.get('tab');
        if (raw === 'visits' || raw === 'interventions' || raw === 'reports') {
          this.activeTab.set(raw);
        } else {
          this.activeTab.set('visits');
        }
      });

    this.loadBaseData();
  }

  selectTab(tab: AdminOperationsTab): void {
    if (this.activeTab() === tab) return;
    this.activeTab.set(tab);
    this.error.set('');
    this.success.set('');
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab },
      queryParamsHandling: 'merge',
    });
  }

  loadBaseData(): void {
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      plantations: this.api.listPlantations().pipe(catchError(() => of([] as AdminPlantationDto[]))),
      agronomists: this.api.listAgronomists().pipe(catchError(() => of([] as AdminUserDto[]))),
    })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ plantations, agronomists }) => {
          this.plantations.set(plantations);
          this.agronomists.set(agronomists);
          const defaultAgroId = agronomists[0]?.id ?? 0;
          if (defaultAgroId) {
            this.visitForm.patchValue({ agronomistId: defaultAgroId });
            this.inspectionForm.patchValue({ agronomistId: defaultAgroId });
            this.interventionForm.patchValue({ registeredBy: defaultAgroId });
            this.reportForm.patchValue({ agronomistId: defaultAgroId });
          }
          if (plantations.length) {
            this.onPlantationChange(plantations[0].id);
          }
        },
        error: (e) => {
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error')));
        },
      });
  }

  onPlantationChange(plantationId: number): void {
    this.selectedPlantationId.set(plantationId);
    if (!plantationId) {
      this.sectors.set([]);
      this.selectedSectorId.set(0);
      this.visits.set([]);
      this.inspections.set([]);
      this.interventions.set([]);
      this.reports.set([]);
      return;
    }

    this.loading.set(true);
    this.error.set('');
    forkJoin({
      detail: this.api.getPlantation(plantationId).pipe(catchError(() => of(null))),
      visits: this.api
        .listFieldVisits({ plantationId })
        .pipe(catchError(() => of([] as AdminFieldVisitDto[]))),
      inspections: this.api
        .listInspectionsByPlantation(plantationId)
        .pipe(catchError(() => of([] as AdminFieldInspectionDto[]))),
      interventions: this.api
        .listInterventionsByPlantation(plantationId)
        .pipe(catchError(() => of([] as AdminFieldInterventionDto[]))),
    })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ detail, visits, inspections, interventions }) => {
          const sectors = detail?.sectors ?? [];
          this.sectors.set(sectors);
          this.visits.set(visits);
          this.inspections.set(inspections);
          this.interventions.set(interventions);

          const firstSectorId = sectors[0]?.id ?? 0;
          const firstInProgressVisit = visits.find((v) => v.status === 'InProgress');
          this.selectedSectorId.set(firstSectorId);
          this.inspectionForm.patchValue({
            visitId: firstInProgressVisit?.id ?? 0,
            sectorId: firstSectorId,
            agronomistId: firstInProgressVisit?.agronomistId ?? (this.agronomists()[0]?.id ?? 0),
          });
          this.interventionForm.patchValue({ sectorId: firstSectorId });
          if (firstSectorId) {
            this.loadReportsForSector(firstSectorId);
          } else {
            this.reports.set([]);
          }
        },
        error: (e) => {
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error')));
        },
      });
  }

  onSectorChange(sectorId: number): void {
    this.selectedSectorId.set(sectorId);
    this.loadReportsForSector(sectorId);
  }

  loadReportsForSector(sectorId: number): void {
    if (!sectorId) {
      this.reports.set([]);
      return;
    }
    this.api
      .listReportsBySector(sectorId)
      .pipe(catchError(() => of([] as AdminTechnicalReportDto[])))
      .subscribe((rows) => this.reports.set(rows));
  }

  agronomistName(id: number): string {
    const agro = this.agronomists().find((a) => a.id === id);
    return agro?.fullName || agro?.username || `#${id}`;
  }

  sectorName(sectorId: number | null | undefined): string {
    if (!sectorId) return '—';
    const sector = this.sectors().find((s) => s.id === sectorId);
    return sector?.name || sector?.sectorName || `#${sectorId}`;
  }

  interventionTypeLabel(type: string): string {
    const key = `admin.operations.interventionTypes.${type}`;
    const translated = this.t.translate(key);
    return translated === key ? type : translated;
  }

  observationCategoryLabel(category: string): string {
    const key = `admin.operations.observationCategories.${category}`;
    const translated = this.t.translate(key);
    return translated === key ? category : translated;
  }

  observationSeverityLabel(severity: string): string {
    const key = `admin.operations.observationSeverities.${severity}`;
    const translated = this.t.translate(key);
    return translated === key ? severity : translated;
  }

  visitStatusLabel(status: string): string {
    const key = `admin.operations.visitStatuses.${status}`;
    const translated = this.t.translate(key);
    return translated === key ? status : translated;
  }

  interventionStatusLabel(status: string): string {
    const key = `admin.operations.interventionStatuses.${status}`;
    const translated = this.t.translate(key);
    return translated === key ? status : translated;
  }

  // ── Visits & Inspections ──────────────────────────────────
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
      .planFieldVisit({
        plantationId,
        agronomistId: Number(raw.agronomistId),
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

  startVisit(visit: AdminFieldVisitDto): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .startFieldVisit(visit.id, visit.agronomistId)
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

  completeVisit(visit: AdminFieldVisitDto): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .completeFieldVisit(visit.id, visit.agronomistId)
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

  cancelVisit(visit: AdminFieldVisitDto): void {
    if (this.saving()) return;
    const reason =
      typeof window !== 'undefined'
        ? window.prompt(this.t.translate('admin.operations.cancelReasonPrompt'))
        : 'Cancelled by admin';
    if (!reason || !reason.trim()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .cancelFieldVisit(visit.id, visit.agronomistId, reason.trim())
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
    const selectedVisit = this.inProgressVisits().find((v) => v.id === Number(raw.visitId));
    if (!selectedVisit) {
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
      .registerInspection(selectedVisit.id, {
        clientReference,
        sectorId: Number(raw.sectorId),
        agronomistId: selectedVisit.agronomistId,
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

  // ── Interventions ─────────────────────────────────────────
  registerIntervention(): void {
    const plantationId = this.selectedPlantationId();
    if (!plantationId || this.interventionForm.invalid || this.saving()) {
      this.interventionForm.markAllAsTouched();
      return;
    }
    const raw = this.interventionForm.getRawValue();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .registerFieldIntervention({
        plantationId,
        sectorId: raw.sectorId > 0 ? Number(raw.sectorId) : null,
        registeredBy: Number(raw.registeredBy),
        performedBy: raw.performedBy.trim(),
        type: raw.type,
        description: raw.description.trim(),
        executionDate: new Date(`${raw.executionDate}T12:00:00Z`).toISOString(),
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.interventionForm.patchValue({ description: '' });
          this.success.set(this.t.translate('admin.operations.saved'));
          this.onPlantationChange(plantationId);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  reviewIntervention(item: AdminFieldInterventionDto, approve: boolean): void {
    if (this.saving()) return;
    const notes =
      typeof window !== 'undefined'
        ? window.prompt(this.t.translate('admin.operations.reviewNotesPrompt'))
        : 'Reviewed by admin';
    if (notes === null) return;
    const agronomistId = this.agronomists()[0]?.id ?? item.registeredBy;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    const req$ = approve
      ? this.api.verifyIntervention(item.id, agronomistId, notes.trim() || 'Verified')
      : this.api.rejectIntervention(item.id, agronomistId, notes.trim() || 'Rejected');
    req$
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

  // ── Technical Reports ─────────────────────────────────────
  createReport(): void {
    const sectorId = this.selectedSectorId();
    if (!sectorId || this.reportForm.invalid || this.saving()) {
      this.reportForm.markAllAsTouched();
      return;
    }
    const raw = this.reportForm.getRawValue();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .createReport(sectorId, {
        agronomistId: Number(raw.agronomistId),
        title: raw.title.trim(),
        content: raw.content.trim(),
        interventionId: null,
        findings: raw.findings.trim() || null,
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.reportForm.patchValue({ title: '', content: '', findings: '' });
          this.success.set(this.t.translate('admin.operations.saved'));
          this.loadReportsForSector(sectorId);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  publishReport(report: AdminTechnicalReportDto): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .publishReport(report.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.saved'));
          this.loadReportsForSector(this.selectedSectorId());
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }
}
