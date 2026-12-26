import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/** The caller's address, as seen through the configured number of proxies. */
export const ClientIp = createParamDecorator((_: unknown, context: ExecutionContext): string => {
  const { ip } = context.switchToHttp().getRequest<Request>();
  if (!ip) throw new Error('The connection closed before its address was read');
  return ip.replace(/^::ffff:/, '');
});
