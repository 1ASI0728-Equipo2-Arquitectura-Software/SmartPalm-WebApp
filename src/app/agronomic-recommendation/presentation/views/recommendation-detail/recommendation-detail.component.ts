import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AgronomicRecommendationStore } from '../../../application/agronomic-recommendation.store';
import { TranslationService } from '../../../../i18n/translation.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { AiAssistantApiService } from '../../../../ai-assistant/infrastructure/ai-assistant-api.service';
import { RecommendationExplanationResult } from '../../../../ai-assistant/domain/model/ai-assistant.models';

@Component({
  selector: 'app-recommendation-detail',
  imports: [DatePipe, RouterLink],
  templateUrl: './recommendation-detail.component.html',
})
export class RecommendationDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  readonly store = inject(AgronomicRecommendationStore);
  private readonly t = inject(TranslationService);
  private readonly aiApi = inject(AiAssistantApiService, { optional: true });

  readonly explanationLoading = signal(false);
  readonly explanationError = signal('');
  readonly explanation = signal<RecommendationExplanationResult | null>(null);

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

  get backLabel(): string { return this.t.translate('rec.detail.back'); }
  get loadingText(): string { return this.t.translate('rec.detail.loading'); }
  get descriptionLabel(): string { return this.t.translate('rec.detail.description'); }
  get recommendedActionLabel(): string { return this.t.translate('rec.detail.recommendedAction'); }
  get summaryLabel(): string { return this.t.translate('rec.detail.summary'); }
  get publicationInfoLabel(): string { return this.t.translate('rec.detail.publicationInfo'); }
  get scopeFieldLabel(): string { return this.t.translate('rec.detail.scope'); }
  get zoneLabel(): string { return this.t.translate('rec.detail.zone'); }
  get reviewedByLabel(): string { return this.t.translate('rec.detail.reviewedBy'); }
  get publishedOnLabel(): string { return this.t.translate('rec.detail.publishedOn'); }
  get pendingReviewLabel(): string { return this.t.translate('rec.detail.pendingReview'); }
  get notPublishedLabel(): string { return this.t.translate('rec.detail.notPublished'); }
  get approveBtnLabel(): string { return this.t.translate('rec.detail.approveBtn'); }
  get approvingLabel(): string { return this.t.translate('rec.detail.approving'); }
  get publishBtnLabel(): string { return this.t.translate('rec.detail.publishBtn'); }
  get publishingLabel(): string { return this.t.translate('rec.detail.publishing'); }
  get createdLabel(): string { return this.t.translate('rec.detail.created'); }
  get agronomistFallback(): string { return this.t.translate('rec.detail.agronomistFallback'); }
  get idLabel(): string { return this.t.translate('rec.detail.id'); }
  get aiExplainBtnLabel(): string { return this.t.translate('rec.detail.ai.explainBtn'); }
  get aiExplainingLabel(): string { return this.t.translate('rec.detail.ai.explaining'); }
  get aiBadgeLabel(): string { return this.t.translate('rec.detail.ai.badge'); }
  get aiWhatLabel(): string { return this.t.translate('rec.detail.ai.what'); }
  get aiWhyLabel(): string { return this.t.translate('rec.detail.ai.why'); }
  get aiUnclearLabel(): string { return this.t.translate('rec.detail.ai.unclear'); }
  get aiQuestionsLabel(): string { return this.t.translate('rec.detail.ai.questions'); }
  get aiSourcesLabel(): string { return this.t.translate('rec.detail.ai.sources'); }
  get aiLimitationsLabel(): string { return this.t.translate('rec.detail.ai.limitations'); }

  typeLabel(type: string): string {
    const key = type?.toLowerCase() === 'general' ? 'rec.detail.type.general' : 'rec.detail.type.sector';
    return this.t.translate(key);
  }

  priorityLabel(key: string): string {
    const map: Record<string, string> = {
      critical: this.t.translate('rec.detail.priority.critical'),
      high: this.t.translate('rec.detail.priority.high'),
      medium: this.t.translate('rec.detail.priority.medium'),
      low: this.t.translate('rec.detail.priority.low'),
    };
    return map[key] ?? key;
  }

  statusLabel(key: string): string {
    const map: Record<string, string> = {
      pending_review: this.t.translate('rec.detail.status.pendingReview'),
      approved: this.t.translate('rec.detail.status.approved'),
      published: this.t.translate('rec.detail.status.published'),
    };
    return map[key] ?? key;
  }

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!Number.isNaN(id) && id > 0) {
      this.store.loadRecommendationDetail(id);
    } else {
      this.store.recommendationDetailError.set(this.t.translate('rec.detail.error.invalid'));
    }
  }

  approve(): void {
    const rec = this.store.recommendationDetail();
    if (!rec) return;
    this.store.approveRecommendation(rec.id).subscribe();
  }

  publish(): void {
    const rec = this.store.recommendationDetail();
    if (!rec) return;
    this.store.publishRecommendation(rec.id).subscribe();
  }

  explainWithAi(): void {
    const rec = this.store.recommendationDetail();
    if (!rec || !this.aiApi) return;
    this.explanationLoading.set(true);
    this.explanationError.set('');
    this.explanation.set(null);
    this.aiApi
      .explainRecommendation(rec.id)
      .pipe(finalize(() => this.explanationLoading.set(false)))
      .subscribe({
        next: (result) => this.explanation.set(result),
        error: (err: unknown) =>
          this.explanationError.set(
            getApiErrorMessage(err, this.t.translate('rec.detail.ai.error')),
          ),
      });
  }
}
