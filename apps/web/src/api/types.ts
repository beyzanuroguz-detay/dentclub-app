import type {
  AllocationInput,
  PublicReminderView,
  RecallKind,
  RecallOverview,
  RecallSendResult,
  ReminderReply,
  PatientAccount,
  CashCloseInput,
  CashClosing,
  EarningsView,
  PaymentInput,
  PaymentOverview,
  PaymentPlanInput,
  PaymentPlanView,
  PaymentView,
  AccessLogPage,
  AccessLogQuery,
  BackupStatus,
  ChannelSettings,
  ImportKind,
  ImportResult,
  MessageTemplate,
  MessageTemplateInput,
  DelayedTreatment,
  PatientProgress,
  SessionInput,
  SessionView,
  ConsentInput,
  ConsentStatus,
  ConsentTemplate,
  ConsentTemplateInput,
  PatientConsentView,
  PlanInput,
  PlanStatus,
  PlanSummary,
  PlanView,
  PriceItem,
  PriceItemInput,
  RejectReason,
  DentalChartView,
  ExaminationInput,
  ExaminationView,
  ImageUploadMeta,
  PatientImageView,
  ToothRecordInput,
  ToothRecordView,
  AnamnesisData,
  AnamnesisVersion,
  AnamnesisView,
  AppointmentStatus,
  AppointmentView,
  DashboardToday,
  InstitutionView,
  KvkkConsentInput,
  PatientDetail,
  PatientInput,
  PatientPage,
  MetaView,
  PatientSource,
  PatientSummary,
  Permission,
  ReportPeriod,
  ReportSummary,
  ReportDetail,
  Role,
  StaffUser,
  StaffUserInput,
  LabInput,
  LabOrderInput,
  LabOrderQuery,
  LabOrderUpdate,
  LabOrderView,
  LabStatusInput,
  LabView,
  PrescriptionInput,
  PrescriptionView,
  RxTemplate,
  RxTemplateInput,
} from '@dentclub/shared';

export interface SessionUser {
  id: string;
  fullName: string;
  role: Role;
  permissions: readonly Permission[];
}

export interface NewAppointment {
  patientId: string;
  doctorId: string;
  unitId?: string | null;
  procedureTypeId?: string | null;
  startsAt: string;
  durationMin?: number;
  isEmergency: boolean;
  note?: string;
  /** Mesai dışı saat onay penceresinde kabul edildi. */
  offShiftConfirmed?: boolean;
}

export interface MoveInput {
  startsAt?: string;
  doctorId?: string;
  durationMin?: number;
  offShiftConfirmed?: boolean;
}

export interface QuickPatient {
  firstName: string;
  lastName: string;
  phone: string;
  nationalId?: string;
  source: PatientSource;
  referredBy?: string;
}

/** API'nin döndürdüğü hata: mesaj, alan hataları ve (409'da) mevcut kayıt. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fields: { field: string; message: string }[] = [],
    public existing?: PatientSummary,
  ) {
    super(message);
  }
}

/** Gerçek API ile önizleme verisi aynı arayüzü uygular. */
export interface Api {
  login(email: string, password: string): Promise<SessionUser>;
  restore(): Promise<SessionUser | null>;
  logout(): void;
  meta(): Promise<MetaView>;
  today(): Promise<DashboardToday>;
  listDay(date: string): Promise<AppointmentView[]>;
  /** Hafta ve ay için tek istek (iki uç dahil). */
  listRange(from: string, to: string): Promise<AppointmentView[]>;
  createAppointment(input: NewAppointment): Promise<AppointmentView>;
  moveAppointment(id: string, input: MoveInput): Promise<AppointmentView>;
  changeStatus(id: string, status: AppointmentStatus, cancelReason?: string): Promise<AppointmentView>;
  searchPatients(q: string): Promise<PatientSummary[]>;
  quickPatient(input: QuickPatient): Promise<PatientSummary>;
  reports(period: ReportPeriod): Promise<ReportSummary>;
  reportDetail(from: string, to: string): Promise<ReportDetail>;
  listPatients(q: PatientListQuery): Promise<PatientPage>;
  getPatient(id: string): Promise<PatientDetail>;
  createPatient(input: PatientInput): Promise<PatientDetail>;
  updatePatient(id: string, input: PatientInput): Promise<PatientDetail>;
  kvkkConsent(id: string, input: KvkkConsentInput): Promise<PatientDetail>;
  kvkkSignature(id: string): Promise<{ signature: string | null }>;
  institutions(): Promise<InstitutionView[]>;
  saveInstitution(input: { name: string; note?: string | null; active: boolean }, id?: string): Promise<InstitutionView>;
  users(): Promise<StaffUser[]>;
  createUser(input: StaffUserInput): Promise<StaffUser>;
  updateUser(id: string, input: StaffUserInput): Promise<StaffUser>;
  resetPassword(id: string, password: string): Promise<void>;
  anamnesis(patientId: string): Promise<AnamnesisView>;
  anamnesisVersion(patientId: string, version: number): Promise<AnamnesisVersion>;
  saveAnamnesis(patientId: string, data: AnamnesisData): Promise<AnamnesisView>;
  overrideAlert(patientId: string, reason: string): Promise<AnamnesisView>;
  chart(patientId: string): Promise<DentalChartView>;
  toothHistory(patientId: string, tooth: number): Promise<ToothRecordView[]>;
  createExamination(patientId: string, input: ExaminationInput): Promise<ExaminationView>;
  examination(id: string): Promise<ExaminationView>;
  addToothRecord(patientId: string, input: ToothRecordInput): Promise<ToothRecordView>;
  closeToothRecord(id: string): Promise<ToothRecordView>;
  images(patientId: string, tooth?: number): Promise<PatientImageView[]>;
  uploadImage(patientId: string, file: File, meta: ImageUploadMeta): Promise<PatientImageView>;
  /** Görüntü dosyası (yetkili istekle alınır; <img> için object URL'e çevrilir). */
  imageBlob(id: string): Promise<Blob>;
  priceList(all?: boolean): Promise<PriceItem[]>;
  savePriceItem(input: PriceItemInput, id?: string): Promise<PriceItem>;
  patientPlans(patientId: string): Promise<PlanSummary[]>;
  plans(status?: PlanStatus): Promise<PlanSummary[]>;
  campaignPlans(): Promise<PlanSummary[]>;
  plan(id: string): Promise<PlanView>;
  createPlan(patientId: string, input: PlanInput): Promise<PlanView>;
  updatePlan(id: string, input: PlanInput): Promise<PlanView>;
  offerPlan(id: string): Promise<PlanView>;
  approvePlan(id: string, optionId: string): Promise<PlanView>;
  rejectPlan(id: string, reason: RejectReason, note?: string): Promise<PlanView>;
  consentTemplates(all?: boolean): Promise<ConsentTemplate[]>;
  saveConsentTemplate(input: ConsentTemplateInput, id?: string): Promise<ConsentTemplate>;
  consents(patientId: string): Promise<PatientConsentView[]>;
  consentStatus(patientId: string): Promise<ConsentStatus>;
  signConsent(patientId: string, input: ConsentInput): Promise<PatientConsentView>;
  consentSignature(id: string): Promise<{ signature: string }>;
  sessions(patientId: string): Promise<SessionView[]>;
  createSession(patientId: string, input: SessionInput): Promise<SessionView>;
  approveSession(id: string, satisfactionNote?: string | null): Promise<SessionView>;
  progress(patientId: string): Promise<PatientProgress>;
  delayedTreatments(): Promise<DelayedTreatment[]>;
  notifications(): Promise<import('@dentclub/shared').NotificationPage>;
  readNotifications(ids?: string[]): Promise<import('@dentclub/shared').NotificationPage>;
  pushKey(): Promise<{ publicKey: string | null }>;
  pushSubscribe(sub: PushSubscriptionJSON): Promise<void>;
  accessLogs(q: AccessLogQuery): Promise<AccessLogPage>;
  messageTemplates(): Promise<MessageTemplate[]>;
  saveMessageTemplate(input: MessageTemplateInput, id?: string): Promise<MessageTemplate>;
  channels(): Promise<ChannelSettings>;
  saveChannels(input: ChannelSettings): Promise<ChannelSettings>;
  importRows(kind: ImportKind, rows: { row: number; values: Record<string, string> }[], dryRun: boolean): Promise<ImportResult>;
  backupStatus(): Promise<BackupStatus>;
  backupNow(): Promise<BackupStatus>;
  labs(all?: boolean): Promise<LabView[]>;
  saveLab(input: LabInput, id?: string): Promise<LabView>;
  labOrders(q: LabOrderQuery): Promise<LabOrderView[]>;
  labOrder(id: string): Promise<LabOrderView>;
  labAlerts(): Promise<LabOrderView[]>;
  createLabOrder(input: LabOrderInput): Promise<LabOrderView>;
  updateLabOrder(id: string, input: LabOrderUpdate): Promise<LabOrderView>;
  setLabStatus(id: string, input: LabStatusInput): Promise<LabOrderView>;
  rxTemplates(all?: boolean): Promise<RxTemplate[]>;
  saveRxTemplate(input: RxTemplateInput, id?: string): Promise<RxTemplate>;
  prescriptions(patientId: string): Promise<PrescriptionView[]>;
  createPrescription(patientId: string, input: PrescriptionInput): Promise<PrescriptionView>;
  sendPrescriptionSms(id: string): Promise<PrescriptionView>;
  account(patientId: string): Promise<PatientAccount>;
  addPayment(patientId: string, input: PaymentInput): Promise<PaymentView>;
  /** DENT-65: avansı tedavilere mahsup eder (yeni ödeme oluşmaz). */
  allocatePayment(id: string, allocations: AllocationInput[]): Promise<PaymentView>;
  cancelPayment(id: string, reason: string): Promise<PaymentView>;
  savePaymentPlan(planId: string, input: PaymentPlanInput): Promise<PaymentPlanView>;
  paymentOverview(day?: string): Promise<PaymentOverview>;
  closeCashDay(input: CashCloseInput): Promise<CashClosing>;
  earnings(month: string): Promise<EarningsView>;
  lockEarnings(month: string): Promise<EarningsView>;
  remindInstallment(id: string): Promise<{ remindedAt: string }>;
  recall(): Promise<RecallOverview>;
  sendRecall(kind: RecallKind, patientIds: string[]): Promise<RecallSendResult>;
  publicReminder(token: string): Promise<PublicReminderView>;
  answerReminder(token: string, reply: ReminderReply): Promise<PublicReminderView>;
  stockOverview(): Promise<import('@dentclub/shared').StockOverview>;
  stockItems(all?: boolean): Promise<import('@dentclub/shared').StockItemView[]>;
  saveStockItem(input: import('@dentclub/shared').StockItemInput, id?: string): Promise<import('@dentclub/shared').StockItemView>;
  receiveStock(itemId: string, input: import('@dentclub/shared').StockReceiveInput): Promise<import('@dentclub/shared').StockItemView>;
  adjustStock(itemId: string, input: import('@dentclub/shared').StockAdjustInput): Promise<import('@dentclub/shared').StockItemView>;
  toggleOrdered(itemId: string): Promise<import('@dentclub/shared').StockItemView>;
  stockOrders(): Promise<(import('@dentclub/shared').StockItemView & { suggested: number })[]>;
  stockMoves(q: import('@dentclub/shared').StockMoveQuery): Promise<import('@dentclub/shared').StockMoveView[]>;
  stockLots(): Promise<import('@dentclub/shared').StockLotOption[]>;
  devices(): Promise<import('@dentclub/shared').DeviceView[]>;
  saveDevice(input: import('@dentclub/shared').DeviceInput, id?: string): Promise<import('@dentclub/shared').DeviceView>;
  addDeviceEvent(id: string, input: import('@dentclub/shared').DeviceEventInput): Promise<import('@dentclub/shared').DeviceView>;
  autoclaveCycles(q: { from?: string; to?: string }): Promise<import('@dentclub/shared').AutoclaveCycleView[]>;
  addAutoclaveCycle(input: import('@dentclub/shared').AutoclaveCycleInput, receipt?: File | null): Promise<import('@dentclub/shared').AutoclaveCycleView>;
  receiptBlob(id: string): Promise<Blob>;
  // ── Hasta portalı (DENT-20) ──
  portalRequestCode(phone: string): Promise<{ sent: true }>;
  /** Birden çok hasta aynı numaradaysa seçim listesi döner; aksi hâlde oturum açılır. */
  portalVerify(phone: string, code: string, patientId?: string): Promise<{ choices?: { id: string; name: string }[] }>;
  portalSignedIn(): boolean;
  portalLogout(): void;
  portalHome(): Promise<import('@dentclub/shared').PortalHome>;
  portalReply(appointmentId: string, reply: ReminderReply): Promise<import('@dentclub/shared').PortalHome>;
  portalRequest(input: import('@dentclub/shared').AppointmentRequestInput): Promise<import('@dentclub/shared').AppointmentRequestView>;
  publicRequest(input: import('@dentclub/shared').AppointmentRequestInput): Promise<import('@dentclub/shared').AppointmentRequestView>;
  portalPlans(): Promise<import('@dentclub/shared').PortalPlan[]>;
  portalAnamnesis(): Promise<{ data: import('@dentclub/shared').AnamnesisData | null; at: string | null; due: boolean }>;
  portalSaveAnamnesis(d: import('@dentclub/shared').AnamnesisData): Promise<{ data: import('@dentclub/shared').AnamnesisData | null; at: string | null; due: boolean }>;
  portalConsents(): Promise<import('@dentclub/shared').PortalConsents>;
  portalSignConsent(input: import('@dentclub/shared').PortalConsentInput): Promise<import('@dentclub/shared').PortalConsents>;
  portalAftercare(): Promise<import('@dentclub/shared').PortalAftercare[]>;
  appointmentRequests(status?: import('@dentclub/shared').RequestStatus): Promise<import('@dentclub/shared').AppointmentRequestView[]>;
  closeAppointmentRequest(id: string, status: 'RANDEVU' | 'RED'): Promise<import('@dentclub/shared').AppointmentRequestView>;
  // ── Periodontal ve sadakat (DENT-24) ──
  perioExams(patientId: string): Promise<import('@dentclub/shared').PerioExamView[]>;
  createPerioExam(patientId: string, input: import('@dentclub/shared').PerioExamInput): Promise<import('@dentclub/shared').PerioExamView>;
  loyalty(patientId: string): Promise<import('@dentclub/shared').LoyaltyView>;
  addLoyaltyMove(patientId: string, input: import('@dentclub/shared').LoyaltyMoveInput): Promise<import('@dentclub/shared').LoyaltyView>;
  addLoyaltyOffer(patientId: string, input: import('@dentclub/shared').LoyaltyOfferInput): Promise<import('@dentclub/shared').LoyaltyView>;
  closeLoyaltyOffer(id: string, status: 'KULLANILDI' | 'IPTAL'): Promise<import('@dentclub/shared').LoyaltyView>;
}

export interface PatientListQuery {
  q: string;
  page: number;
  pageSize?: number;
  filter: 'hepsi' | 'bugun' | 'kvkk-eksik';
}
