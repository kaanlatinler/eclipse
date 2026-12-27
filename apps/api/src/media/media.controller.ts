import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  type Call,
  idSchema,
  type VoiceChannel,
  type VoiceState,
  voiceStateSchema,
  type VoiceTicket,
} from '@eclipse/shared';
import type { Request } from 'express';
import { type Auth, CurrentAuth, Public } from '../auth/auth.decorators.js';
import { RoomsService } from './rooms.service.js';

const id = { schema: idSchema };
const state = { schema: voiceStateSchema };

@Controller()
export class MediaController {
  constructor(private readonly rooms: RoomsService) {}

  @Post('channels/:channelId/voice')
  @HttpCode(HttpStatus.OK)
  joinChannel(
    @CurrentAuth() auth: Auth,
    @Param('channelId', id) channelId: string,
    @Body(state) body: VoiceState,
  ): Promise<VoiceTicket> {
    return this.rooms.joinChannel(auth, channelId, body);
  }

  @Delete('channels/:channelId/voice/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  disconnect(
    @CurrentAuth() { userId }: Auth,
    @Param('channelId', id) channelId: string,
    @Param('userId', id) targetId: string,
  ): Promise<void> {
    return this.rooms.disconnect(userId, channelId, targetId);
  }

  @Get('servers/:serverId/voice')
  async inServer(
    @CurrentAuth() { userId }: Auth,
    @Param('serverId', id) serverId: string,
  ): Promise<{ channels: VoiceChannel[] }> {
    return { channels: await this.rooms.inServer(userId, serverId) };
  }

  @Post('conversations/:conversationId/call')
  @HttpCode(HttpStatus.OK)
  joinCall(
    @CurrentAuth() auth: Auth,
    @Param('conversationId', id) conversationId: string,
    @Body(state) body: VoiceState,
  ): Promise<VoiceTicket> {
    return this.rooms.joinCall(auth, conversationId, body);
  }

  @Get('calls')
  async calls(@CurrentAuth() { userId }: Auth): Promise<{ calls: Call[] }> {
    return { calls: await this.rooms.callsOf(userId) };
  }

  @Post('calls/:callId/decline')
  @HttpCode(HttpStatus.NO_CONTENT)
  decline(@CurrentAuth() { userId }: Auth, @Param('callId', id) callId: string): Promise<void> {
    return this.rooms.decline(userId, callId);
  }

  @Put('voice/state')
  @HttpCode(HttpStatus.NO_CONTENT)
  setState(@CurrentAuth() auth: Auth, @Body(state) body: VoiceState): Promise<void> {
    return this.rooms.setState(auth, body);
  }

  @Delete('voice')
  @HttpCode(HttpStatus.NO_CONTENT)
  leave(@CurrentAuth() auth: Auth): Promise<void> {
    return this.rooms.leave(auth);
  }

  /** Called by LiveKit. The signature takes the place of a login. */
  @Public()
  @Post('media/webhook')
  @HttpCode(HttpStatus.NO_CONTENT)
  async webhook(
    @Req() { body }: Request,
    @Headers('authorization') authorization: string | undefined,
  ): Promise<void> {
    if (typeof body !== 'string') throw new UnauthorizedException();
    await this.rooms.report(body, authorization);
  }
}
