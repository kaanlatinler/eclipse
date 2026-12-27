import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  type Attachment,
  createFileSchema,
  type fileUrlSchema,
  idSchema,
  pictureQuerySchema,
  type pictureUrlsSchema,
  type uploadSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { type Auth, CurrentAuth } from '../auth/auth.decorators.js';
import { FilesService } from './files.service.js';

const id = { schema: idSchema };

@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post()
  declare(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: createFileSchema }) body: z.output<typeof createFileSchema>,
  ): Promise<z.output<typeof uploadSchema>> {
    return this.files.declare(userId, body);
  }

  @Post('pictures')
  @HttpCode(HttpStatus.OK)
  pictures(
    @CurrentAuth() { userId }: Auth,
    @Body({ schema: pictureQuerySchema }) { ids }: z.output<typeof pictureQuerySchema>,
  ): Promise<z.output<typeof pictureUrlsSchema>> {
    return this.files.pictures(userId, ids);
  }

  @Post(':fileId/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @CurrentAuth() { userId }: Auth,
    @Param('fileId', id) fileId: string,
  ): Promise<Attachment> {
    return this.files.complete(userId, fileId);
  }

  @Get(':fileId/url')
  url(
    @CurrentAuth() { userId }: Auth,
    @Param('fileId', id) fileId: string,
  ): Promise<z.output<typeof fileUrlSchema>> {
    return this.files.url(userId, fileId);
  }

  @Delete(':fileId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentAuth() { userId }: Auth, @Param('fileId', id) fileId: string): Promise<void> {
    return this.files.remove(userId, fileId);
  }
}
