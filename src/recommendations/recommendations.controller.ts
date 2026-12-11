import { Throttle } from '@nestjs/throttler';
import { Controller, Get, UseGuards } from '@nestjs/common';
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
  constructor(private readonly recommendationsService: RecommendationsService) {}

  @Get('projects')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOperation({ summary: 'Get personalized project recommendations for the current user' })
  @ApiResponse({
    status: 200,
    description: 'List of recommended projects with reasons',
    type: [RecommendedProjectDto],
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 500, description: 'Internal server error (e.g., Gemini API issue)' })
  async getProjectRecommendations(
    @CurrentUser() user: User,
  ): Promise<RecommendedProjectDto[]> {
    return this.recommendationsService.getProjectRecommendations(user);
  }
}
