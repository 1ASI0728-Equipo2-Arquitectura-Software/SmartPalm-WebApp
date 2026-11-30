import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, finalize } from 'rxjs/operators';
import { of } from 'rxjs';
import {
  AgronomistOperationsApiService,
  AgronomistPlantationDto,
  AgronomistReportDto,
} from '../../../../field-technical-management/infrastructure/agronomist-operations-api.service';
import { AuthService } from '../../../../shared/infrastructure/auth.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

@Component({
  selector: 'app-agronomist-reports',
  imports: [RouterLink, FormsModule, ReactiveFormsModule, DatePipe],
  templateUrl: './agronomist-reports.component.html',
})
export class AgronomistReportsComponent implements OnInit {
  private readonly api = inject(AgronomistOperationsApiService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  readonly t = inject(TranslationService);

  readonly plantations = signal<AgronomistPlantationDto[]>([]);
  readonly selectedPlantationId = signal<number>(0);
  readonly selectedSectorId = signal<number>(0);
  readonly reports = signal<AgronomistReportDto[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly editingReportId = signal<number | null>(null);

  readonly sectors = computed(() => {
    const p = this.plantations().find((x) => x.id === this.selectedPlantationId());
    return p?.sectors ?? [];
  });

  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.minLength(3)]],
    content: ['', [Validators.required, Validators.minLength(5)]],
    findings: [''],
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
          this.error.set(getApiErrorMessage(e, this.t.translate('report.error.load'))),
      });
  }

  onPlantationChange(plantationId: number): void {
    this.selectedPlantationId.set(plantationId);
    const firstSector = this.sectors()[0];
    this.selectedSectorId.set(firstSector?.id ?? 0);
    this.loadReports();
  }

  onSectorChange(sectorId: number): void {
    this.selectedSectorId.set(sectorId);
    this.loadReports();
  }

  loadReports(): void {
    const sectorId = this.selectedSectorId();
    if (!sectorId) {
      this.reports.set([]);
      return;
    }
    this.loading.set(true);
    this.api
      .listReportsBySector(sectorId)
      .pipe(
        catchError(() => of([] as AgronomistReportDto[])),
        finalize(() => this.loading.set(false)),
      )
      .subscribe((rows) => this.reports.set(rows));
  }

  statusLabel(status: string): string {
    const key = `admin.operations.reportStatuses.${status}`;
    const v = this.t.translate(key);
    return v === key ? status : v;
  }

  startEdit(r: AgronomistReportDto): void {
    this.editingReportId.set(r.id);
    this.form.reset({
      title: r.title,
      content: r.content,
      findings: r.findings || '',
    });
  }

  cancelEdit(): void {
    this.editingReportId.set(null);
    this.form.reset({ title: '', content: '', findings: '' });
  }

  save(): void {
    const sectorId = this.selectedSectorId();
    if (!sectorId || this.form.invalid || this.saving()) {
      this.form.markAllAsTouched();
      return;
    }
    const raw = this.form.getRawValue();
    const editId = this.editingReportId();
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    const req$ = editId
      ? this.api.updateReport(editId, {
          title: raw.title.trim(),
          content: raw.content.trim(),
          findings: raw.findings.trim() || null,
        })
      : this.api.createReport(sectorId, {
          agronomistId: this.agronomistId,
          title: raw.title.trim(),
          content: raw.content.trim(),
          interventionId: null,
          findings: raw.findings.trim() || null,
        });
    req$
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.cancelEdit();
          this.success.set(this.t.translate('admin.operations.saved'));
          this.loadReports();
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }

  publish(r: AgronomistReportDto): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.api
      .publishReport(r.id)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.success.set(this.t.translate('admin.operations.saved'));
          this.loadReports();
        },
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('admin.operations.error'))),
      });
  }
}
