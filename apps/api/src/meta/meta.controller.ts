import { Controller, Get } from '@nestjs/common';
import type { Meta } from '@eclipse/shared';
import { Public } from '../auth/auth.decorators.js';
import packageJson from '../../package.json' with { type: 'json' };

@Public()
@Controller('meta')
export class MetaController {
  @Get()
  get(): Meta {
    return { product: 'eclipse', version: packageJson.version };
  }
}
