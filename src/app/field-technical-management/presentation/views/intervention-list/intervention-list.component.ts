import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, finalize } from 'rxjs/operators';
import { of } from 'rxjs';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { AuthService } from '../../../../shared/infrastructure/auth.service';
import { TranslationService } from '../../../../i18n/translation.service';
import { RecommendationService } from '../../../../agronomic-recommendation/infrastructure/recommendation-api.service';
import { Recommendation } from '../../../../agronomic-recommendation/domain/model/recommendation.entity';
import {
  AgronomistInterventionDto,
  AgronomistOperationsApiService,
  AgronomistPlantationDto,
} from '../../../infrastructure/agronomist-operations-api.service';

@Component({
  selector: 'app-intervention-list',
  imports: [ReactiveFormsModule, FormsModule, DatePipe, RouterLink],
  templateUrl: './intervention-list.component.html',
})
export class InterventionListComponent implements OnInit {
  private readonly api = inject(AgronomistOperationsApiService);
  private readonly recApi = inject(RecommendationService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  readonly t = inject(TranslationService);

  readonly plantations = signal<AgronomistPlantationDto[]>([]);
  readonly selectedPlantationId = signal<number>(0);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly items = signal<AgronomistInterventionDto[]>([]);
  readonly publishedRecs = signal<Recommendation[]>([]);

  readonly interventionTypes = [
    'Fertilization',
    'PestControl',
    'IrrigationAdjustment',
    'Pruning',
    'SoilAmendment',
    'Other',
  ] as const;

  readonly sectors = computed(() => {
    const p = this.plantations().find((x) => x.id === this.selectedPlantationId());
    return p?.sectors ?? [];
  });

  readonly form = this.fb.nonNullable.group({
    sectorId: [0],
    type: ['Fertilization', Validators.required],
    description: ['', [Validators.required, Validators.minLength(5)]],
    performedBy: [
      this.auth.user()?.fullName || this.auth.user()?.email || '',
      [Validators.required, Validators.minLength(2)],
    ],
    executionDate: [new Date().toISOString().slice(0, 10), Validators.required],
    originRecommendationId: [''],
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
          this.error.set(getApiErrorMessage(e, this.t.translate('interv.error.load'))),
      });
  }

  onPlantationChange(plantationId: number): void {
    this.selectedPlantationId.set(plantationId);
    const firstSectorId = this.sectors()[0]?.id ?? 0;
    this.form.patchValue({ sectorId: firstSectorId, originRecommendationId: '' });
    this.loadInterventions();
    this.loadPublishedRecs(firstSectorId);
  }

  onSectorChange(): void {
    const sectorId = Number(this.form.controls.sectorId.value || 0);
    this.form.patchValue({ originRecommendationId: '' });
    this.loadPublishedRecs(sectorId);
  }

  loadInterventions(): void {
    const plantationId = this.selectedPlantationId();
    if (!plantationId) {
      this.items.set([]);
      return;
    }
    this.loading.set(true);
    this.api
      .listInterventions(plantationId)
      .pipe(
        catchError((e) => {
          this.error.set(getApiErrorMessage(e, this.t.translate('interv.error.load')));
          return of([] as AgronomistInterventionDto[]);
        }),
        finalize(() => this.loading.set(false)),
      )
      .subscribe((rows) => this.items.set(rows));
  }

  private loadPublishedRecs(sectorId: number): void {
    if (!sectorId) {
      this.publishedRecs.set([]);
      return;
    }
    this.recApi
      .list({ sectorId, scope: 'sector', status: 'Published' })
      .pipe(catchError(() => of({ recommendations: [] as Recommendation[] })))
      .subscribe((res) => this.publishedRecs.set(res.recommendations ?? []));
  }

  sectorName(sectorId: number | null | undefined): string {
    if (!sectorId) return '—';
    const s = this.sectors().find((x) => x.id === sectorId);
    return s?.name || s?.sectorName || `#${sectorId}`;
  }

  typeLabel(type: string): string {
    const key = `admin.operations.interventionTypes.${type}`;
    const v = this.t.translate(key);
    return v === key ? type : v;
  }

  statusLabel(status: string): string {
    const key = `admin.operations.interventionStatuses.${status}`;
    const v = this.t.translate(key);
    return v === key ? status : v;
  }

  submit(): void {
    const plantationId = this.selectedPlantationId();
    if (!plantationId || this.form.invalid || this.saving()) {
      this.form.markAllAsTouched();
      return;
    }
    const raw = this.form.getRawValue();
    const recId = raw.originRecommendationId ? Number(raw.originRecommendationId) : null;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .registerIntervention({
        plantationId,
        sectorId: Number(raw.sectorId) > 0 ? Number(raw.sectorId) : null,
        registeredBy: this.agronomistId,
        performedBy: raw.performedBy.trim(),
        type: raw.type,
        description: raw.description.trim(),
        executionDate: new Date(`${raw.executionDate}T12:00:00Z`).toISOString(),
        originRecommendationId: recId && recId > 0 ? recId : null,
      })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.form.patchValue({ description: '', originRecommendationId: '' });
          this.success.set(this.t.translate('interv.created'));
          this.loadInterventions();
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('interv.error.create'))),
      });
  }

  review(item: AgronomistInterventionDto, approve: boolean): void {
    if (this.saving()) return;
    const notes =
      typeof window !== 'undefined'
        ? window.prompt(this.t.translate('admin.operations.reviewNotesPrompt'))
        : 'Reviewed';
    if (notes === null) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    const req$ = approve
      ? this.api.verifyIntervention(item.id, this.agronomistId, notes.trim() || 'Verified')
      : this.api.rejectIntervention(item.id, this.agronomistId, notes.trim() || 'Rejected');
    req$
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.saved'));
          this.loadInterventions();
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }
}
