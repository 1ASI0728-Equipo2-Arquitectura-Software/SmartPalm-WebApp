import { Component, DestroyRef, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize, map } from 'rxjs/operators';
import {
  AdminApiService,
  AdminFieldInspectionDto,
  AdminFieldInterventionDto,
  AdminFieldVisitDto,
  AdminPlantationDto,
  AdminRecommendationDto,
  AdminSectorDto,
  AdminTechnicalReportDto,
  AdminUserDto,
} from '../../../infrastructure/admin-api.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

export type AdminOperationsTab =
  | 'visits'
  | 'inspections'
  | 'interventions'
  | 'reports'
  | 'recommendations';

export type AdminOperationsModal =
  | 'create-visit'
  | 'create-inspection'
  | 'add-observation'
  | 'create-intervention'
  | 'create-report'
  | 'edit-report'
  | 'create-recommendation'
  | 'edit-recommendation'
  | null;

interface SectorContext {
  id: number;
  name: string;
  plantationId: number;
  plantationName: string;
}

interface EnrichedReport extends AdminTechnicalReportDto {
  plantationId: number;
  plantationName: string;
  sectorName: string;
}

interface EnrichedRecommendation extends AdminRecommendationDto {
  sectorId: number | null;
  plantationId: number | null;
  plantationName: string;
  sectorName: string;
}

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
  readonly activeModal = signal<AdminOperationsModal>(null);

  readonly plantations = signal<AdminPlantationDto[]>([]);
  readonly agronomists = signal<AdminUserDto[]>([]);
  readonly allSectors = signal<SectorContext[]>([]);

  // Global filters
  readonly selectedPlantationId = signal<number>(0);
  readonly selectedAgronomistId = signal<number>(0);
  readonly statusFilter = signal<string>('all');
  readonly searchQuery = signal<string>('');

  // Raw loaded collections (across all plantations)
  readonly visits = signal<AdminFieldVisitDto[]>([]);
  readonly inspections = signal<AdminFieldInspectionDto[]>([]);
  readonly interventions = signal<AdminFieldInterventionDto[]>([]);
  readonly reports = signal<EnrichedReport[]>([]);
  readonly recommendations = signal<EnrichedRecommendation[]>([]);

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');

  // Active target IDs for edit/observation modals
  readonly targetInspectionId = signal<number | null>(null);
  readonly editingReportId = signal<number | null>(null);
  readonly editingRecommendationId = signal<number | null>(null);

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

  readonly inProgressVisits = computed(() =>
    this.visits().filter((v) => v.status === 'InProgress'),
  );

  readonly modalSectorsForVisit = computed(() => {
    const visitId = Number(this.inspectionForm.controls.visitId.value);
    const visit = this.inProgressVisits().find((v) => v.id === visitId);
    if (!visit) return this.allSectors();
    return this.allSectors().filter((s) => s.plantationId === visit.plantationId);
  });

  readonly modalSectorsForIntervention = computed(() => {
    const pId = Number(this.interventionForm.controls.plantationId.value);
    if (!pId) return this.allSectors();
    return this.allSectors().filter((s) => s.plantationId === pId);
  });

  // Filtered views (full-width lists)
  readonly filteredVisits = computed(() => {
    const pId = this.selectedPlantationId();
    const agroId = this.selectedAgronomistId();
    const status = this.statusFilter();
    const q = this.searchQuery().trim().toLowerCase();
    return this.visits().filter((v) => {
      if (pId && v.plantationId !== pId) return false;
      if (agroId && v.agronomistId !== agroId) return false;
      if (status !== 'all' && v.status !== status) return false;
      if (!q) return true;
      return [
        String(v.id),
        v.objectives,
        v.scheduledDate,
        this.visitStatusLabel(v.status),
        this.plantationName(v.plantationId),
        this.agronomistName(v.agronomistId),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  });

  readonly filteredInspections = computed(() => {
    const pId = this.selectedPlantationId();
    const agroId = this.selectedAgronomistId();
    const q = this.searchQuery().trim().toLowerCase();
    return this.inspections().filter((insp) => {
      if (pId && insp.plantationId !== pId) return false;
      if (agroId && insp.agronomistId !== agroId) return false;
      if (!q) return true;
      const obsText = (insp.observations || []).map((o) => o.description).join(' ');
      return [
        String(insp.id),
        obsText,
        this.plantationName(insp.plantationId),
        this.sectorName(insp.sectorId),
        this.agronomistName(insp.agronomistId),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  });

  readonly filteredInterventions = computed(() => {
    const pId = this.selectedPlantationId();
    const agroId = this.selectedAgronomistId();
    const status = this.statusFilter();
    const q = this.searchQuery().trim().toLowerCase();
    return this.interventions().filter((item) => {
      if (pId && item.plantationId !== pId) return false;
      if (agroId && item.registeredBy !== agroId) return false;
      if (status !== 'all' && item.status !== status) return false;
      if (!q) return true;
      return [
        String(item.id),
        item.performedBy,
        item.description,
        this.interventionTypeLabel(item.type),
        this.interventionStatusLabel(item.status),
        this.plantationName(item.plantationId),
        this.sectorName(item.sectorId),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  });

  readonly filteredReports = computed(() => {
    const pId = this.selectedPlantationId();
    const agroId = this.selectedAgronomistId();
    const status = this.statusFilter();
    const q = this.searchQuery().trim().toLowerCase();
    return this.reports().filter((r) => {
      if (pId && r.plantationId !== pId) return false;
      if (agroId && r.agronomistId !== agroId) return false;
      if (status !== 'all' && r.status !== status) return false;
      if (!q) return true;
      return [
        String(r.id),
        r.title,
        r.content,
        r.findings || '',
        r.plantationName,
        r.sectorName,
        this.agronomistName(r.agronomistId),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  });

  readonly filteredRecommendations = computed(() => {
    const pId = this.selectedPlantationId();
    const status = this.statusFilter();
    const q = this.searchQuery().trim().toLowerCase();
    return this.recommendations().filter((rec) => {
      if (pId && rec.plantationId !== null && rec.plantationId !== pId) return false;
      if (status !== 'all' && rec.status !== status) return false;
      if (!q) return true;
      return [
        String(rec.id),
        rec.content,
        rec.type,
        this.recommendationStatusLabel(rec.status),
        rec.plantationName,
        rec.sectorName,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  });

  readonly availableStatusOptions = computed(() => {
    const tab = this.activeTab();
    if (tab === 'visits') {
      return [
        { value: 'Planned', label: this.visitStatusLabel('Planned') },
        { value: 'InProgress', label: this.visitStatusLabel('InProgress') },
        { value: 'Completed', label: this.visitStatusLabel('Completed') },
        { value: 'Cancelled', label: this.visitStatusLabel('Cancelled') },
      ];
    }
    if (tab === 'interventions') {
      return [
        { value: 'Registered', label: this.interventionStatusLabel('Registered') },
        { value: 'Verified', label: this.interventionStatusLabel('Verified') },
        { value: 'Rejected', label: this.interventionStatusLabel('Rejected') },
      ];
    }
    if (tab === 'reports') {
      return [
        { value: 'Draft', label: this.reportStatusLabel('Draft') },
        { value: 'Published', label: this.reportStatusLabel('Published') },
      ];
    }
    if (tab === 'recommendations') {
      return [
        { value: 'Pending', label: this.recommendationStatusLabel('Pending') },
        { value: 'Approved', label: this.recommendationStatusLabel('Approved') },
        { value: 'Published', label: this.recommendationStatusLabel('Published') },
      ];
    }
    return [];
  });

  // Forms for modals
  readonly visitForm = this.fb.nonNullable.group({
    plantationId: [0, [Validators.required, Validators.min(1)]],
    agronomistId: [0, [Validators.required, Validators.min(1)]],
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

  readonly interventionForm = this.fb.nonNullable.group({
    plantationId: [0, [Validators.required, Validators.min(1)]],
    sectorId: [0],
    registeredBy: [0, [Validators.required, Validators.min(1)]],
    performedBy: ['', [Validators.required, Validators.minLength(2)]],
    type: ['Fertilization', Validators.required],
    description: ['', [Validators.required, Validators.minLength(3)]],
    executionDate: [new Date().toISOString().slice(0, 10), Validators.required],
  });

  readonly reportForm = this.fb.nonNullable.group({
    sectorId: [0, [Validators.required, Validators.min(1)]],
    agronomistId: [0, [Validators.required, Validators.min(1)]],
    title: ['', [Validators.required, Validators.minLength(3)]],
    content: ['', [Validators.required, Validators.minLength(5)]],
    findings: [''],
  });

  readonly recommendationForm = this.fb.nonNullable.group({
    scope: ['sector' as 'sector' | 'general', Validators.required],
    sectorId: [0],
    agronomistId: [0, [Validators.required, Validators.min(1)]],
    content: ['', [Validators.required, Validators.minLength(5)]],
  });

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.activeModal()) {
      this.closeModal();
    }
  }

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const raw = params.get('tab');
        if (
          raw === 'visits' ||
          raw === 'inspections' ||
          raw === 'interventions' ||
          raw === 'reports' ||
          raw === 'recommendations'
        ) {
          this.activeTab.set(raw);
        } else {
          this.activeTab.set('visits');
        }
        this.statusFilter.set('all');
      });

    this.reloadAll();
  }

  selectTab(tab: AdminOperationsTab): void {
    if (this.activeTab() === tab) return;
    this.activeTab.set(tab);
    this.statusFilter.set('all');
    this.error.set('');
    this.success.set('');
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab },
      queryParamsHandling: 'merge',
    });
  }

  reloadAll(clearMessages = true): void {
    this.loading.set(true);
    if (clearMessages) {
      this.error.set('');
      this.success.set('');
    }
    forkJoin({
      plantations: this.api.listPlantations().pipe(catchError(() => of([] as AdminPlantationDto[]))),
      agronomists: this.api.listAgronomists().pipe(catchError(() => of([] as AdminUserDto[]))),
      visits: this.api.listFieldVisits().pipe(catchError(() => of([] as AdminFieldVisitDto[]))),
      generalRecs: this.api
        .listGeneralRecommendations()
        .pipe(catchError(() => of([] as AdminRecommendationDto[]))),
    }).subscribe({
      next: ({ plantations, agronomists, visits, generalRecs }) => {
        this.plantations.set(plantations);
        this.agronomists.set(agronomists);
        this.visits.set(visits);

        if (!plantations.length) {
          this.allSectors.set([]);
          this.inspections.set([]);
          this.interventions.set([]);
          this.reports.set([]);
          this.recommendations.set(
            generalRecs.map((r) => ({
              ...r,
              sectorId: null,
              plantationId: null,
              plantationName: this.t.translate('admin.operations.scopeGeneral'),
              sectorName: '—',
            })),
          );
          this.loading.set(false);
          return;
        }

        const perPlantation$ = forkJoin(
          plantations.map((p) =>
            forkJoin({
              detail: this.api.getPlantation(p.id).pipe(catchError(() => of(null))),
              inspections: this.api
                .listInspectionsByPlantation(p.id)
                .pipe(catchError(() => of([] as AdminFieldInspectionDto[]))),
              interventions: this.api
                .listInterventionsByPlantation(p.id)
                .pipe(catchError(() => of([] as AdminFieldInterventionDto[]))),
            }).pipe(map((res) => ({ plantation: p, ...res }))),
          ),
        );

        perPlantation$.subscribe({
          next: (rows) => {
            const sectors: SectorContext[] = [];
            const allInspections: AdminFieldInspectionDto[] = [];
            const allInterventions: AdminFieldInterventionDto[] = [];

            for (const row of rows) {
              const pName = row.plantation.name || `#${row.plantation.id}`;
              for (const s of row.detail?.sectors ?? []) {
                if (s.id) {
                  sectors.push({
                    id: s.id,
                    name: s.name || s.sectorName || `#${s.id}`,
                    plantationId: row.plantation.id,
                    plantationName: pName,
                  });
                }
              }
              allInspections.push(...row.inspections);
              allInterventions.push(...row.interventions);
            }

            this.allSectors.set(sectors);
            this.inspections.set(
              allInspections.sort((a, b) => b.inspectedAt.localeCompare(a.inspectedAt)),
            );
            this.interventions.set(
              allInterventions.sort((a, b) => b.executionDate.localeCompare(a.executionDate)),
            );

            if (!sectors.length) {
              this.reports.set([]);
              this.recommendations.set(
                generalRecs.map((r) => ({
                  ...r,
                  sectorId: null,
                  plantationId: null,
                  plantationName: this.t.translate('admin.operations.scopeGeneral'),
                  sectorName: '—',
                })),
              );
              this.loading.set(false);
              return;
            }

            forkJoin(
              sectors.map((s) =>
                forkJoin({
                  reports: this.api
                    .listReportsBySector(s.id)
                    .pipe(catchError(() => of([] as AdminTechnicalReportDto[]))),
                  recs: this.api
                    .listSectorRecommendations(s.id)
                    .pipe(catchError(() => of([] as AdminRecommendationDto[]))),
                }).pipe(map((res) => ({ sector: s, ...res }))),
              ),
            )
              .pipe(finalize(() => this.loading.set(false)))
              .subscribe({
                next: (sectorResults) => {
                  const allReports: EnrichedReport[] = [];
                  const allRecs: EnrichedRecommendation[] = [];

                  for (const sr of sectorResults) {
                    for (const rep of sr.reports) {
                      allReports.push({
                        ...rep,
                        plantationId: sr.sector.plantationId,
                        plantationName: sr.sector.plantationName,
                        sectorName: sr.sector.name,
                      });
                    }
                    for (const rec of sr.recs) {
                      allRecs.push({
                        ...rec,
                        sectorId: sr.sector.id,
                        plantationId: sr.sector.plantationId,
                        plantationName: sr.sector.plantationName,
                        sectorName: sr.sector.name,
                      });
                    }
                  }

                  for (const rec of generalRecs) {
                    allRecs.push({
                      ...rec,
                      sectorId: null,
                      plantationId: null,
                      plantationName: this.t.translate('admin.operations.scopeGeneral'),
                      sectorName: '—',
                    });
                  }

                  this.reports.set(
                    allReports.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
                  );
                  this.recommendations.set(
                    allRecs.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
                  );
                },
              });
          },
          error: (e) => {
            this.loading.set(false);
            this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error')));
          },
        });
      },
      error: (e) => {
        this.loading.set(false);
        this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error')));
      },
    });
  }

  // ── Modal openers / closers ───────────────────────────────
  openCreateModalForActiveTab(): void {
    const tab = this.activeTab();
    if (tab === 'visits') this.openCreateVisitModal();
    else if (tab === 'inspections') this.openCreateInspectionModal();
    else if (tab === 'interventions') this.openCreateInterventionModal();
    else if (tab === 'reports') this.openCreateReportModal();
    else this.openCreateRecommendationModal();
  }

  createCtaLabel(): string {
    const tab = this.activeTab();
    if (tab === 'visits') return this.t.translate('admin.operations.planVisit');
    if (tab === 'inspections') return this.t.translate('admin.operations.registerInspection');
    if (tab === 'interventions') return this.t.translate('admin.operations.registerIntervention');
    if (tab === 'reports') return this.t.translate('admin.operations.createReport');
    return this.t.translate('admin.operations.createRecommendation');
  }

  closeModal(): void {
    this.activeModal.set(null);
    this.targetInspectionId.set(null);
    this.editingReportId.set(null);
    this.editingRecommendationId.set(null);
  }

  openCreateVisitModal(): void {
    const defaultPlantation = this.selectedPlantationId() || (this.plantations()[0]?.id ?? 0);
    const defaultAgro = this.selectedAgronomistId() || (this.agronomists()[0]?.id ?? 0);
    this.visitForm.reset({
      plantationId: defaultPlantation,
      agronomistId: defaultAgro,
      scheduledDate: new Date().toISOString().slice(0, 10),
      objectives: '',
    });
    this.activeModal.set('create-visit');
  }

  openCreateInspectionModal(): void {
    const firstVisit = this.inProgressVisits()[0];
    const matchingSector = firstVisit
      ? this.allSectors().find((s) => s.plantationId === firstVisit.plantationId)
      : this.allSectors()[0];
    this.inspectionForm.reset({
      visitId: firstVisit?.id ?? 0,
      sectorId: matchingSector?.id ?? 0,
      category: 'General',
      severity: 'Low',
      description: '',
    });
    this.activeModal.set('create-inspection');
  }

  onInspectionVisitChange(): void {
    const sectors = this.modalSectorsForVisit();
    this.inspectionForm.patchValue({ sectorId: sectors[0]?.id ?? 0 });
  }

  openAddObservationModal(inspection: AdminFieldInspectionDto): void {
    this.targetInspectionId.set(inspection.id);
    this.observationForm.reset({
      category: 'General',
      severity: 'Low',
      description: '',
    });
    this.activeModal.set('add-observation');
  }

  openCreateInterventionModal(): void {
    const defaultPlantation = this.selectedPlantationId() || (this.plantations()[0]?.id ?? 0);
    const defaultAgro = this.selectedAgronomistId() || (this.agronomists()[0]?.id ?? 0);
    const matchingSector = this.allSectors().find((s) => s.plantationId === defaultPlantation);
    this.interventionForm.reset({
      plantationId: defaultPlantation,
      sectorId: matchingSector?.id ?? 0,
      registeredBy: defaultAgro,
      performedBy: '',
      type: 'Fertilization',
      description: '',
      executionDate: new Date().toISOString().slice(0, 10),
    });
    this.activeModal.set('create-intervention');
  }

  openCreateReportModal(): void {
    const pId = this.selectedPlantationId();
    const defaultSector = pId
      ? this.allSectors().find((s) => s.plantationId === pId)
      : this.allSectors()[0];
    const defaultAgro = this.selectedAgronomistId() || (this.agronomists()[0]?.id ?? 0);
    this.editingReportId.set(null);
    this.reportForm.reset({
      sectorId: defaultSector?.id ?? 0,
      agronomistId: defaultAgro,
      title: '',
      content: '',
      findings: '',
    });
    this.activeModal.set('create-report');
  }

  openEditReportModal(report: EnrichedReport): void {
    this.editingReportId.set(report.id);
    this.reportForm.reset({
      sectorId: report.sectorId,
      agronomistId: report.agronomistId,
      title: report.title,
      content: report.content,
      findings: report.findings || '',
    });
    this.activeModal.set('edit-report');
  }

  openCreateRecommendationModal(): void {
    const pId = this.selectedPlantationId();
    const defaultSector = pId
      ? this.allSectors().find((s) => s.plantationId === pId)
      : this.allSectors()[0];
    const defaultAgro = this.selectedAgronomistId() || (this.agronomists()[0]?.id ?? 0);
    this.editingRecommendationId.set(null);
    this.recommendationForm.reset({
      scope: defaultSector ? 'sector' : 'general',
      sectorId: defaultSector?.id ?? 0,
      agronomistId: defaultAgro,
      content: '',
    });
    this.activeModal.set('create-recommendation');
  }

  openEditRecommendationModal(rec: EnrichedRecommendation): void {
    this.editingRecommendationId.set(rec.id);
    this.recommendationForm.reset({
      scope: rec.sectorId ? 'sector' : 'general',
      sectorId: rec.sectorId ?? 0,
      agronomistId: this.agronomists()[0]?.id ?? 1,
      content: rec.content,
    });
    this.activeModal.set('edit-recommendation');
  }

  // ── Display helpers ───────────────────────────────────────
  plantationName(id: number | null | undefined): string {
    if (!id) return '—';
    const p = this.plantations().find((x) => x.id === id);
    return p?.name || `#${id}`;
  }

  agronomistName(id: number | null | undefined): string {
    if (!id) return '—';
    const a = this.agronomists().find((x) => x.id === id);
    return a?.fullName || a?.username || `#${id}`;
  }

  sectorName(sectorId: number | null | undefined): string {
    if (!sectorId) return '—';
    const s = this.allSectors().find((x) => x.id === sectorId);
    return s?.name || `#${sectorId}`;
  }

  interventionTypeLabel(type: string): string {
    const key = `admin.operations.interventionTypes.${type}`;
    const v = this.t.translate(key);
    return v === key ? type : v;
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

  visitStatusLabel(status: string): string {
    const key = `admin.operations.visitStatuses.${status}`;
    const v = this.t.translate(key);
    return v === key ? status : v;
  }

  interventionStatusLabel(status: string): string {
    const key = `admin.operations.interventionStatuses.${status}`;
    const v = this.t.translate(key);
    return v === key ? status : v;
  }

  reportStatusLabel(status: string): string {
    const key = `admin.operations.reportStatuses.${status}`;
    const v = this.t.translate(key);
    return v === key ? status : v;
  }

  recommendationStatusLabel(status: string): string {
    const key = `admin.operations.recommendationStatuses.${status}`;
    const v = this.t.translate(key);
    return v === key ? status : v;
  }

  // ── Visits actions ────────────────────────────────────────
  planVisit(): void {
    if (this.visitForm.invalid || this.saving()) {
      this.visitForm.markAllAsTouched();
      return;
    }
    const raw = this.visitForm.getRawValue();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .planFieldVisit({
        plantationId: Number(raw.plantationId),
        agronomistId: Number(raw.agronomistId),
        scheduledDate: raw.scheduledDate,
        objectives: raw.objectives.trim(),
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.closeModal();
          this.success.set(this.t.translate('admin.operations.saved'));
          this.reloadAll(false);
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
          this.reloadAll(false);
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
          this.reloadAll(false);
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
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  deleteVisit(visit: AdminFieldVisitDto): void {
    if (!this.confirmDelete(visit.id) || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .deleteFieldVisit(visit.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.deleted'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  // ── Inspections actions ───────────────────────────────────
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
          this.closeModal();
          this.success.set(this.t.translate('admin.operations.saved'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  submitObservation(): void {
    const inspectionId = this.targetInspectionId();
    if (!inspectionId || this.observationForm.invalid || this.saving()) {
      this.observationForm.markAllAsTouched();
      return;
    }
    const raw = this.observationForm.getRawValue();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .addInspectionObservation(inspectionId, {
        description: raw.description.trim(),
        category: raw.category,
        severity: raw.severity,
        photoReferences: [],
        observedAt: new Date().toISOString(),
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.closeModal();
          this.success.set(this.t.translate('admin.operations.saved'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  deleteInspection(insp: AdminFieldInspectionDto): void {
    if (!this.confirmDelete(insp.id) || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .deleteFieldInspection(insp.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.deleted'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  // ── Interventions actions ─────────────────────────────────
  registerIntervention(): void {
    if (this.interventionForm.invalid || this.saving()) {
      this.interventionForm.markAllAsTouched();
      return;
    }
    const raw = this.interventionForm.getRawValue();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .registerFieldIntervention({
        plantationId: Number(raw.plantationId),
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
          this.closeModal();
          this.success.set(this.t.translate('admin.operations.saved'));
          this.reloadAll(false);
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
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  deleteIntervention(item: AdminFieldInterventionDto): void {
    if (!this.confirmDelete(item.id) || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .deleteFieldIntervention(item.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.deleted'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  // ── Technical Reports actions ─────────────────────────────
  saveReport(): void {
    if (this.reportForm.invalid || this.saving()) {
      this.reportForm.markAllAsTouched();
      return;
    }
    const raw = this.reportForm.getRawValue();
    const editId = this.editingReportId();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    const req$ = editId
      ? this.api.updateReportContent(editId, {
          title: raw.title.trim(),
          content: raw.content.trim(),
          findings: raw.findings.trim() || null,
        })
      : this.api.createReport(Number(raw.sectorId), {
          agronomistId: Number(raw.agronomistId),
          title: raw.title.trim(),
          content: raw.content.trim(),
          interventionId: null,
          findings: raw.findings.trim() || null,
        });
    req$
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.closeModal();
          this.success.set(this.t.translate('admin.operations.saved'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  publishReport(report: EnrichedReport): void {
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
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  deleteReport(report: EnrichedReport): void {
    if (!this.confirmDelete(report.id) || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .deleteReport(report.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.deleted'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  // ── Recommendations actions ───────────────────────────────
  saveRecommendation(): void {
    if (this.recommendationForm.invalid || this.saving()) {
      this.recommendationForm.markAllAsTouched();
      return;
    }
    const raw = this.recommendationForm.getRawValue();
    const editId = this.editingRecommendationId();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    const req$ = editId
      ? this.api.updateRecommendationContent(editId, raw.content.trim())
      : raw.scope === 'sector' && Number(raw.sectorId) > 0
        ? this.api.createSectorRecommendation(Number(raw.sectorId), {
            agronomistId: Number(raw.agronomistId),
            content: raw.content.trim(),
          })
        : this.api.createGeneralRecommendation({
            agronomistId: Number(raw.agronomistId),
            content: raw.content.trim(),
          });
    req$
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.closeModal();
          this.success.set(this.t.translate('admin.operations.saved'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  approveRecommendation(rec: EnrichedRecommendation): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .approveRecommendation(rec.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.saved'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  publishRecommendation(rec: EnrichedRecommendation): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .publishRecommendation(rec.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.saved'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  deleteRecommendation(rec: EnrichedRecommendation): void {
    if (!this.confirmDelete(rec.id) || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .deleteRecommendation(rec.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.deleted'));
          this.reloadAll(false);
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  private confirmDelete(id: number): boolean {
    const msg = this.t
      .translate('admin.operations.deleteConfirm')
      .replace('{{id}}', String(id));
    return typeof window === 'undefined' || window.confirm(msg);
  }
}
