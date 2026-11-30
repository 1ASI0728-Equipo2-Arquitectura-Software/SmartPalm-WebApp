import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import { TranslationService } from '../../../../i18n/translation.service';
import { AgronomicRecommendationStore } from '../../../application/agronomic-recommendation.store';
import { RecommendationScope } from '../../../domain/model/recommendation.entity';
import {
  AgronomistOperationsApiService,
  AgronomistPlantationDto,
} from '../../../../field-technical-management/infrastructure/agronomist-operations-api.service';
import { AuthService } from '../../../../shared/infrastructure/auth.service';
import { IotDeviceContextService } from '../../../../features/iot-device-management/infrastructure/iot-device-context.service';

@Component({
  selector: 'app-recommendation-list',
  imports: [DatePipe, RouterLink],
  templateUrl: './recommendation-list.component.html',
})
export class RecommendationListComponent implements OnInit {
  readonly store = inject(AgronomicRecommendationStore);
  private readonly t = inject(TranslationService);
  private readonly operationsApi = inject(AgronomistOperationsApiService, { optional: true });
  private readonly auth = inject(AuthService, { optional: true });
  private readonly iotContext = inject(IotDeviceContextService, { optional: true });
  private readonly route = inject(ActivatedRoute, { optional: true });

  readonly plantations = signal<AgronomistPlantationDto[]>([]);
  readonly selectedPlantationId = signal(0);
  readonly selectedSectorId = signal(0);

  readonly sectors = computed(() => {
    const p = this.plantations().find((x) => x.id === this.selectedPlantationId());
    return p?.sectors ?? [];
  });

  get sectorId(): number {
    return this.selectedSectorId();
  }

  /** Workflow tab: inbox (non-published) vs published. */
  readonly activeTab = signal<'pending' | 'published'>('pending');
  /** API scope: sector recommendations vs general. */
  readonly activeScope = signal<RecommendationScope>('sector');

  readonly filteredRecommendations = computed(() => {
    const recs = this.store.recommendations();
    if (this.activeTab() === 'pending') {
      return recs.filter((r) => r.status !== 'published');
    }
    return recs.filter((r) => r.status === 'published');
  });

  readonly priorityColors: Record<string, string> = {
    critical: 'var(--color-danger)',
    high: 'var(--color-warning)',
    medium: 'var(--color-accent-cyan)',
    low: 'var(--color-success)',
  };

  readonly statusColors: Record<string, string> = {
    pending_review: 'var(--color-warning)',
    approved: 'var(--color-accent-cyan)',
    published: 'var(--color-success)',
  };

  get badgeLabel(): string {
    return this.store.isAgronomist()
      ? this.t.translate('rec.list.badge.agronomist')
      : this.t.translate('rec.list.badge.grower');
  }

  get headingText(): string {
    return this.t.translate('rec.list.heading');
  }

  get subtitleText(): string {
    return this.store.isAgronomist()
      ? this.t.translate('rec.list.subtitle.agronomist')
      : this.t.translate('rec.list.subtitle.grower');
  }

  get counterLabel(): string {
    return this.t.translate('rec.list.counter');
  }

  get tabPendingLabel(): string {
    return this.t.translate('rec.list.tab.pending');
  }

  get tabPublishedLabel(): string {
    return this.t.translate('rec.list.tab.published');
  }

  get scopeSectorLabel(): string {
    return this.t.translate('rec.list.scope.sector');
  }

  get scopeGeneralLabel(): string {
    return this.t.translate('rec.list.scope.general');
  }

  get contextLabel(): string {
    if (this.activeScope() === 'general') {
      return this.t.translate('rec.list.context.general');
    }
    const plantation = this.plantations().find((p) => p.id === this.selectedPlantationId());
    const sector = this.sectors().find((s) => s.id === this.selectedSectorId());
    const base = this.t
      .translate('rec.list.context.sector')
      .replace('{{id}}', String(this.selectedSectorId()));
    if (plantation && sector) {
      return `${plantation.name} · ${sector.name} (${base})`;
    }
    return base;
  }

  get newButtonLabel(): string {
    return this.t.translate('rec.list.newButton');
  }

  get loadingText(): string {
    return this.t.translate('rec.list.loading');
  }

  get emptyPendingTitle(): string {
    return this.t.translate('rec.list.emptyPending');
  }

  get emptyPendingDesc(): string {
    return this.t.translate('rec.list.emptyPendingDesc');
  }

  get emptyPublishedTitle(): string {
    return this.t.translate('rec.list.emptyPublished');
  }

  get emptyPublishedDesc(): string {
    return this.t.translate('rec.list.emptyPublishedDesc');
  }

  get createFirstLabel(): string {
    return this.t.translate('rec.list.createFirst');
  }

  get noIdHint(): string {
    return this.t.translate('rec.list.noIdHint');
  }

  get backDashboardLabel(): string {
    return this.t.translate('rec.list.backDashboard');
  }

  get recommendedActionLabel(): string {
    return this.t.translate('rec.list.recommendedAction');
  }

  get createdAtLabel(): string {
    return this.t.translate('rec.list.createdAt');
  }

  get refreshLabel(): string {
    return this.t.translate('rec.list.refresh');
  }

  typeLabel(type: string): string {
    const key = type?.toLowerCase() === 'general' ? 'rec.list.type.general' : 'rec.list.type.sector';
    return this.t.translate(key);
  }

  priorityLabel(key: string): string {
    const labels: Record<string, string> = {
      critical: this.t.translate('rec.list.priority.critical'),
      high: this.t.translate('rec.list.priority.high'),
      medium: this.t.translate('rec.list.priority.medium'),
      low: this.t.translate('rec.list.priority.low'),
    };
    return labels[key] ?? key;
  }

  statusLabel(key: string): string {
    const labels: Record<string, string> = {
      pending_review: this.t.translate('rec.list.status.pendingReview'),
      approved: this.t.translate('rec.list.status.approved'),
      published: this.t.translate('rec.list.status.published'),
    };
    return labels[key] ?? key;
  }

  ngOnInit(): void {
    const requestedSector = Number(this.route?.snapshot.queryParamMap.get('sectorId') || 0);
    const requestedPlantation = Number(this.route?.snapshot.queryParamMap.get('plantationId') || 0);
    const preferredSector = requestedSector || this.store.listSectorId() || 0;
    const agronomistId = Number(this.auth?.currentUser?.id ?? 0);

    if (this.operationsApi && agronomistId > 0) {
      this.operationsApi
        .listAffiliatedPlantations(agronomistId)
        .pipe(catchError(() => of([] as AgronomistPlantationDto[])))
        .subscribe((rows) => {
          this.plantations.set(rows);
          if (rows.length > 0) {
            this.applyInitialSelection(rows, requestedPlantation, preferredSector);
            this.load();
            return;
          }
          this.resolveFromIotFallback(preferredSector);
        });
      return;
    }

    this.resolveFromIotFallback(preferredSector);
  }

  private applyInitialSelection(
    rows: AgronomistPlantationDto[],
    requestedPlantation: number,
    preferredSector: number,
  ): void {
    if (preferredSector > 0) {
      const ownerPlantation = rows.find((p) => (p.sectors ?? []).some((s) => s.id === preferredSector));
      if (ownerPlantation) {
        this.selectedPlantationId.set(ownerPlantation.id);
        this.selectedSectorId.set(preferredSector);
        return;
      }
    }

    const activeIot = this.iotContext?.availableContexts().find((c) => c.sectorId > 0);
    if (activeIot) {
      const ownerPlantation = rows.find((p) => (p.sectors ?? []).some((s) => s.id === activeIot.sectorId));
      if (ownerPlantation) {
        this.selectedPlantationId.set(ownerPlantation.id);
        this.selectedSectorId.set(activeIot.sectorId);
        return;
      }
    }

    const plantation =
      rows.find((p) => p.id === requestedPlantation && (p.sectors?.length ?? 0) > 0) ??
      rows.find((p) => (p.sectors?.length ?? 0) > 0) ??
      rows[0];
    this.selectedPlantationId.set(plantation.id);
    this.selectedSectorId.set(plantation.sectors?.[0]?.id ?? 0);
  }

  private resolveFromIotFallback(preferredSector: number): void {
    if (preferredSector > 0) {
      this.selectedSectorId.set(preferredSector);
      this.load();
      return;
    }
    if (this.iotContext) {
      this.iotContext
        .resolve()
        .pipe(catchError(() => of(null)))
        .subscribe((ctx) => {
          this.selectedSectorId.set(ctx?.sectorId ?? 0);
          this.load();
        });
      return;
    }
    this.load();
  }

  onPlantationChange(plantationId: number): void {
    const id = Number(plantationId) || 0;
    this.selectedPlantationId.set(id);
    const firstSector = this.sectors()[0];
    this.selectedSectorId.set(firstSector?.id ?? 0);
    this.load();
  }

  onSectorChange(sectorId: number): void {
    this.selectedSectorId.set(Number(sectorId) || 0);
    this.load();
  }

  selectTab(tab: 'pending' | 'published'): void {
    this.activeTab.set(tab);
  }

  selectScope(scope: RecommendationScope): void {
    if (this.activeScope() === scope) return;
    this.activeScope.set(scope);
    this.load();
  }

  refresh(): void {
    this.load();
  }

  private load(): void {
    this.store.loadRecommendations({
      scope: this.activeScope(),
      sectorId: this.selectedSectorId(),
      size: 50,
    });
  }
}
