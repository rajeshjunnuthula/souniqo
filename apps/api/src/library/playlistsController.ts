import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  addPlaylistTrackRequestSchema,
  createPlaylistRequestSchema,
  libraryPageQuerySchema,
  movePlaylistTrackRequestSchema,
  playlistIdParamSchema,
  playlistTrackParamsSchema,
  renamePlaylistRequestSchema,
  type AddPlaylistTrackRequest,
  type AddPlaylistTrackResponse,
  type CreatePlaylistRequest,
  type LibraryPageQuery,
  type MovePlaylistTrackRequest,
  type PlaylistDetail,
  type PlaylistIdParam,
  type PlaylistSummary,
  type PlaylistTrackParams,
  type RenamePlaylistRequest,
} from '@souniqo/contracts';
import type { Response } from 'express';
import type { AuthContext } from '../auth/authTypes.js';
import { CurrentUser } from '../auth/currentUser.js';
import { ZodValidationPipe } from '../common/zodValidationPipe.js';
import { rateLimits } from '../rateLimit/rateLimits.js';
import { PlaylistsService } from './playlistsService.js';

const write = { default: rateLimits.playlistsWrite };
const idParam = new ZodValidationPipe(playlistIdParamSchema);
const trackParams = new ZodValidationPipe(playlistTrackParamsSchema);

/**
 * The signed-in person's playlists. Every route takes the user from the login, and the service finds
 * playlists only among that person's own, so someone else's playlist is always a plain 404.
 */
@Controller('v1')
export class PlaylistsController {
  constructor(private readonly playlists: PlaylistsService) {}

  @Get('me/playlists')
  async list(
    @CurrentUser() auth: AuthContext,
  ): Promise<{ playlists: PlaylistSummary[] }> {
    return { playlists: await this.playlists.list(auth.userId) };
  }

  @Throttle(write)
  @Post('me/playlists')
  @HttpCode(201)
  async create(
    @Body(new ZodValidationPipe(createPlaylistRequestSchema))
    body: CreatePlaylistRequest,
    @CurrentUser() auth: AuthContext,
  ): Promise<{ playlist: PlaylistSummary }> {
    return { playlist: await this.playlists.create(auth.userId, body.name) };
  }

  @Get('playlists/:playlistId')
  detail(
    @Param(idParam) params: PlaylistIdParam,
    @Query(new ZodValidationPipe(libraryPageQuerySchema))
    query: LibraryPageQuery,
    @CurrentUser() auth: AuthContext,
  ): Promise<PlaylistDetail> {
    return this.playlists.detail(auth.userId, params.playlistId, query);
  }

  @Throttle(write)
  @Patch('playlists/:playlistId')
  async rename(
    @Param(idParam) params: PlaylistIdParam,
    @Body(new ZodValidationPipe(renamePlaylistRequestSchema))
    body: RenamePlaylistRequest,
    @CurrentUser() auth: AuthContext,
  ): Promise<{ playlist: PlaylistSummary }> {
    return {
      playlist: await this.playlists.rename(
        auth.userId,
        params.playlistId,
        body.name,
      ),
    };
  }

  @Throttle(write)
  @Delete('playlists/:playlistId')
  @HttpCode(204)
  async remove(
    @Param(idParam) params: PlaylistIdParam,
    @CurrentUser() auth: AuthContext,
  ): Promise<void> {
    await this.playlists.remove(auth.userId, params.playlistId);
  }

  /** 201 when the song was added, 200 when it was already there. */
  @Throttle(write)
  @Post('playlists/:playlistId/tracks')
  async addTrack(
    @Param(idParam) params: PlaylistIdParam,
    @Body(new ZodValidationPipe(addPlaylistTrackRequestSchema))
    body: AddPlaylistTrackRequest,
    @CurrentUser() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AddPlaylistTrackResponse['data']> {
    const result = await this.playlists.addTrack(
      auth.userId,
      params.playlistId,
      body.trackId,
    );
    res.status(result.added ? 201 : 200);
    return result;
  }

  @Throttle(write)
  @Delete('playlists/:playlistId/tracks/:trackId')
  @HttpCode(204)
  async removeTrack(
    @Param(trackParams) params: PlaylistTrackParams,
    @CurrentUser() auth: AuthContext,
  ): Promise<void> {
    await this.playlists.removeTrack(
      auth.userId,
      params.playlistId,
      params.trackId,
    );
  }

  @Throttle(write)
  @Put('playlists/:playlistId/tracks/:trackId/position')
  async moveTrack(
    @Param(trackParams) params: PlaylistTrackParams,
    @Body(new ZodValidationPipe(movePlaylistTrackRequestSchema))
    body: MovePlaylistTrackRequest,
    @CurrentUser() auth: AuthContext,
  ): Promise<{ playlist: PlaylistSummary }> {
    return {
      playlist: await this.playlists.moveTrack(
        auth.userId,
        params.playlistId,
        params.trackId,
        body.position,
      ),
    };
  }
}
