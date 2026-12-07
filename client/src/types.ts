export type IssueType =
  | 'APPOINTMENT_RESCHEDULE'
  | 'APPOINTMENT_STATUS'
  | 'DIAGNOSTIC_CENTRE_CHANGE'
  | 'FACILITIES_COMPLAINT'
  | 'HUMAN_AGENT_REQUEST';

export type ServiceType =
  | 'LAB_TESTS'
  | 'IN_CLINIC_CONSULTATION'
  | 'SURGERY'
  | 'ONLINE_CONSULTATION';

export type EmailStatus = 'SENT' | 'DUPLICATE_SUPPRESSED' | 'FAILED';

export interface CallOutcomePayload {
  customer_number: string;
  issue: IssueType | string;
  timestamp: string;
  service: ServiceType | string;
}

export interface FcrRequestRow {
  id: number;
  customer_number: string;
  issue: string;
  timestamp: string;
  service: string;
  day_ist: string;
  created_at: string;
}

export interface NonFcrRequestRow {
  id: number;
  customer_number: string;
  issue: string;
  timestamp: string;
  service: string;
  day_ist: string;
  email_status: EmailStatus;
  email_sent_at: string;
  email_id: number | null;
  error_message: string | null;
  created_at: string;
}

export interface SentEmailRecord {
  id: number;
  recipient: string;
  subject: string;
  body: string;
  customer_number: string;
  issue: string;
  timestamp: string;
  service: string;
  day_ist: string;
  delivery_mode: string;
  provider_message_id: string | null;
  status: 'SENT' | 'FAILED';
  error_message: string | null;
  created_at: string;
}

export interface AuditRejection {
  id: number;
  status_code: number;
  reason: string;
  payload_preview: string;
  created_at: string;
}

export interface DashboardStats {
  totalProcessed: number;
  fcrCount: number;
  nonFcrCount: number;
  emailsSent: number;
  duplicatesSuppressed: number;
  emailsFailed: number;
  rejectedCount: number;
  doctorConsultationsCount?: number;
}

export interface SampleOutcomeItem {
  label: string;
  note: string;
  payload: CallOutcomePayload;
}

export interface AppStateResponse {
  stats: DashboardStats;
  fcrRequests: FcrRequestRow[];
  nonFcrRequests: NonFcrRequestRow[];
  emails: SentEmailRecord[];
  rejections: AuditRejection[];
  sampleOutcomes: SampleOutcomeItem[];
  expectedSummary: {
    totalCalls: number;
    fcrRows: number;
    nonFcrRows: number;
    emailsSent: number;
    duplicatesSuppressed: number;
  };
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  emailMode: 'simulator' | 'smtp';
  testRecipientEmail: string;
  authConfigured: boolean;
  ollamaModel?: string;
  dbDriver?: 'mysql' | 'sqlite';
  dbTarget?: string;
  allowedIssues: IssueType[];
  allowedServices: ServiceType[];
}

export interface OllamaModelInfo {
  name: string;
  sizeMb: number | null;
  family: string | null;
  parameterSize: string | null;
}

export interface DoctorBotStatusResponse {
  ok: boolean;
  connected: boolean;
  fallbackAvailable?: boolean;
  engine?: 'ollama' | 'cloud-llm' | 'clinical-fallback';
  providerLabel?: string;
  baseUrl: string;
  defaultModel: string;
  models: OllamaModelInfo[];
  excludedEmbeddingModels?: string[];
  ollamaOfflineReason?: string;
  error?: string;
}

export interface DoctorChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface DoctorSuggestedRoute {
  issue: IssueType;
  service: ServiceType;
  route: 'FCR' | 'Non-FCR';
}

export interface DoctorChatResponse {
  ok: boolean;
  model: string;
  reply: string;
  spokenText: string;
  urgency: 'ROUTINE' | 'EMERGENCY';
  redFlags: string[];
  suggestedRoute: DoctorSuggestedRoute;
  latencyMs: number;
  error?: string;
}

export interface DoctorConsultationRecord {
  id: number;
  customer_number: string;
  model_used: string;
  patient_message: string;
  doctor_reply: string;
  urgency: 'ROUTINE' | 'EMERGENCY';
  suggested_issue: string | null;
  suggested_service: string | null;
  latency_ms: number;
  created_at: string;
}

export interface BatchResultItem {
  label: string;
  note: string;
  statusCode: number;
  durationMs: number;
  response: {
    ok: boolean;
    route?: 'FCR' | 'Non-FCR';
    sheet?: string;
    emailStatus?: EmailStatus;
    emailSentAt?: string;
    data?: {
      customer_number: string;
      issue: string;
      timestamp: string;
      service: string;
      day_ist: string;
    };
    error?: string;
  };
}

export interface BatchRunResponse {
  ok: boolean;
  elapsedMs: number;
  results: BatchResultItem[];
  summary: DashboardStats;
  expected: {
    totalCalls: number;
    fcrRows: number;
    nonFcrRows: number;
    emailsSent: number;
    duplicatesSuppressed: number;
  };
}
