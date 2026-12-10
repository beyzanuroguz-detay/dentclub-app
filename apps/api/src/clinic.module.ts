import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { DentalController } from './dental/dental.controller';
import { PerioController, PerioService } from './dental/perio';
import { LoyaltyController, LoyaltyService } from './loyalty/loyalty';
import { DentalService } from './dental/dental.service';
import { ImagesService } from './dental/images.service';
import { AnamnesisController } from './anamnesis/anamnesis.controller';
import { AnamnesisService } from './anamnesis/anamnesis.service';
import { AppointmentsController } from './appointments/appointments.controller';
import { AppointmentsService } from './appointments/appointments.service';
import { AccessLogService } from './common/access-log.service';
import { NotificationsController } from './mobile/notifications.controller';
import { NotificationsService } from './mobile/notifications.service';
import { LabController } from './lab/lab.controller';
import { LabService } from './lab/lab.service';
import { PaymentsController } from './payments/payments.controller';
import { PaymentsService } from './payments/payments.service';
import { EarningsService } from './payments/earnings.service';
import { MessageSender } from './recall/message-sender';
import { RecallController } from './recall/recall.controller';
import { RecallService } from './recall/recall.service';
import { AppointmentRequestsController, PortalAuthController, PortalController } from './portal/portal.controller';
import { PortalGuard } from './portal/portal.guard';
import { PortalService } from './portal/portal.service';
import { StockController } from './stock/stock.controller';
import { StockService } from './stock/stock.service';
import { RxController } from './rx/rx.controller';
import { RxService } from './rx/rx.service';
import { MetaController } from './meta/meta.controller';
import { ConsentsController } from './consents/consents.controller';
import { ConsentsService } from './consents/consents.service';
import { SessionsController } from './sessions/sessions.controller';
import { SessionsService } from './sessions/sessions.service';
import { PlansController } from './plans/plans.controller';
import { PlansService } from './plans/plans.service';
import { PatientsController } from './patients/patients.controller';
import { PatientsService } from './patients/patients.service';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { AccessLogsService } from './settings/access-logs.service';
import { BackupService } from './settings/backup.service';
import { ImportService } from './settings/import.service';
import { MessagesService } from './settings/messages.service';
import { SettingsController } from './settings/settings.controller';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

/** Klinik iş modülleri: meta listeler, hasta, randevu, pano, raporlar, tedavi planı, onam, seans, ayarlar, bildirimler, laboratuvar, reçete, ödeme, hatırlatmalar, stok/cihaz/sterilizasyon, hasta portalı. */
@Module({
  imports: [AuthModule],
  controllers: [MetaController, PatientsController, AppointmentsController, ReportsController, UsersController, AnamnesisController, DentalController, PlansController, ConsentsController, SessionsController, SettingsController, NotificationsController, LabController, RxController, PaymentsController, RecallController, StockController, PortalAuthController, PortalController, AppointmentRequestsController, PerioController, LoyaltyController],
  providers: [AccessLogService, PatientsService, AppointmentsService, ReportsService, UsersService, AnamnesisService, DentalService, ImagesService, PlansService, ConsentsService, SessionsService, AccessLogsService, MessagesService, ImportService, BackupService, NotificationsService, LabService, RxService, PaymentsService, EarningsService, MessageSender, RecallService, StockService, PortalService, PortalGuard, PerioService, LoyaltyService],
})
export class ClinicModule {}
