import { Throttle } from '@nestjs/throttler';
import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { RecommendationsService } from './recommendations.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/user.entity';
import { RecommendedProjectDto } from './dto/recommendations.dto';

@ApiTags('recommendations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('recommendations')
export class RecommendationsController {
  constructor(
    private readonly recommendationsService: RecommendationsService,
  ) {}

  @Get('projects')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOperation({
    summary: 'Get personalized project recommendations for the current user',
  })
  @ApiResponse({
    status: 200,
    description: 'List of recommended projects with reasons',
    type: [RecommendedProjectDto],
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 500,
    description: 'Internal server error (e.g., Gemini API issue)',
  })
  async getProjectRecommendations(
    @CurrentUser() user: User,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RecommendedProjectDto[]> {
    const { items, cache, source } =
      await this.recommendationsService.getProjectRecommendations(user);
    res.setHeader('x-cache', cache);
    res.setHeader('x-recommendations-source', source);
    return items;
  }
}
