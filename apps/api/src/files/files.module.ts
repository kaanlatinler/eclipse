import { Module } from '@nestjs/common';
import { PlacesModule } from '../places/places.module.js';
import { FilesCleanupService } from './files-cleanup.service.js';
import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';
import { StorageService } from './storage.service.js';

@Module({
  imports: [PlacesModule],
  controllers: [FilesController],
  providers: [FilesService, FilesCleanupService, StorageService],
  exports: [FilesService],
})
export class FilesModule {}
