export type AiAssistantTab = 'diagnosis' | 'report-draft';

export type DiagnosisWindow = '6h' | '24h' | '72h' | 'last50';

export interface DiagnosisReadingInput {
  variable: 'temperature' | 'humidity' | 'soilMoisture' | 'light' | 'pH';
  value: number;
  unit: 'C' | '%' | 'lux' | 'pH';
  measuredAt: string;
}

export interface DiagnosisRequest {
  from: string;
  to: string;
  readings: DiagnosisReadingInput[];
}

export interface DiagnosisMetric {
  variable: string;
  unit: string;
  count: number;
  minimum: number;
  maximum: number;
  average: number;
  latest: number;
  latestAt: string;
}

export interface DiagnosisSummary {
  from: string;
  to: string;
  metrics: DiagnosisMetric[];
  excludedCount: number;
  missingVariables: string[];
}

export interface DiagnosisResponse {
  summary: DiagnosisSummary;
  diagnosis: string;
}

export interface FieldVisitSummary {
  id: number;
  plantationId: number;
  agronomistId: number;
  scheduledDate: string;
  objectives: string;
  status: string;
  startedAtUtc?: string | null;
  completedAtUtc?: string | null;
}

export interface ReportDraftVisit {
  id: number;
  status: string;
}

export interface ReportDraftSource {
  observationId: number;
  inspectionId: number;
  sectorId: number;
  observedAtUtc: string;
  description: string;
}

export interface ReportDraftFinding {
  sectorId: number;
  text: string;
  observationIds: number[];
}

export interface ReportSoilMoisturePeriod {
  sampleCount: number;
  medianPercent: number;
  firstMeasuredAtUtc: string;
  lastMeasuredAtUtc: string;
}

export interface ReportSoilMoistureThreshold {
  status: string;
  minPercent?: number | null;
  maxPercent?: number | null;
}

export interface ReportSoilMoistureContext {
  sectorId: number;
  referenceObservationId: number;
  observedAtUtc: string;
  windowFromUtc: string;
  windowToUtc: string;
  source: string;
  origin: string;
  status: string;
  before: ReportSoilMoisturePeriod | null;
  after: ReportSoilMoisturePeriod | null;
  deltaPercentagePoints: number | null;
  assessment: string;
  nextCheck: string;
  direction: string;
  levelBefore: string;
  levelAfter: string;
  threshold: ReportSoilMoistureThreshold;
}

export interface ReportDraftResult {
  visit: ReportDraftVisit;
  title: string;
  findings: ReportDraftFinding[];
  interpretation: string[];
  outstandingChecks: string[];
  sources: ReportDraftSource[];
  limitations: string[];
  soilMoistureContext: ReportSoilMoistureContext[];
}

export interface PublishedRecommendationText {
  id: number;
  sectorId: number;
  content: string;
  publishedAtUtc?: string | null;
}

export interface RecommendationExplanationText {
  whatWasRecommended: string;
  why: string;
  whatIsUnclear: string;
  questionsForAgronomist: string[];
}

export interface RecommendationExplanationSource {
  type: string;
  id: number;
  publishedAtUtc?: string | null;
}

export interface RecommendationExplanationResult {
  recommendation: PublishedRecommendationText;
  explanation: RecommendationExplanationText;
  sources: RecommendationExplanationSource[];
  limitations: string[];
  isAiGenerated: boolean;
}
