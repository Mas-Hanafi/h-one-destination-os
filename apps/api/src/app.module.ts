import { Module } from '@nestjs/common';
import { DatabaseService } from './common/database.service.ts';
import { HealthController } from './health/health.controller.ts';
import { AdmissionController } from './modules/admission/admission.controller.ts';
import { AdmissionService } from './modules/admission/admission.service.ts';
import { AuditService } from './modules/audit/audit.service.ts';
import { AuthController } from './modules/auth/auth.controller.ts';
import { AuthService } from './modules/auth/auth.service.ts';
import { ScopedRbacGuard } from './modules/auth/rbac.guard.ts';
import { CapacityController } from './modules/capacity/capacity.controller.ts';
import { CapacityService } from './modules/capacity/capacity.service.ts';
import { CatalogController } from './modules/catalog/catalog.controller.ts';
import { CatalogService } from './modules/catalog/catalog.service.ts';
import { OrdersController } from './modules/orders/orders.controller.ts';
import { OrdersService } from './modules/orders/orders.service.ts';
import { ShiftsController } from './modules/shifts/shifts.controller.ts';
import { ShiftsService } from './modules/shifts/shifts.service.ts';
import { WorkersService } from './modules/workers/workers.service.ts';

@Module({
  imports: [],
  controllers: [
    HealthController,
    AuthController,
    CatalogController,
    CapacityController,
    OrdersController,
    AdmissionController,
    ShiftsController,
  ],
  providers: [
    DatabaseService,
    AuthService,
    ScopedRbacGuard,
    AuditService,
    CapacityService,
    CatalogService,
    OrdersService,
    AdmissionService,
    ShiftsService,
    WorkersService,
  ],
})
export class AppModule {}
