import { Module } from '@nestjs/common';
import { ModerationModule } from '../moderation/moderation.module.js';
import { OverridesController } from './overrides.controller.js';
import { OverridesService } from './overrides.service.js';
import { PermissionService } from './permission.service.js';
import { RolesController } from './roles.controller.js';
import { RolesService } from './roles.service.js';

@Module({
  imports: [ModerationModule],
  controllers: [RolesController, OverridesController],
  providers: [PermissionService, RolesService, OverridesService],
  exports: [PermissionService, RolesService, OverridesService],
})
export class PermissionsModule {}
