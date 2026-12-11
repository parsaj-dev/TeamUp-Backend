import { createHash } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CACHE_STORE, CacheStore } from '../cache/cache.types';
import { UserService } from '../users/user.service';
import { ProfileService } from '../profiles/profile.service';
import { ProjectService } from '../projects/project.service';
import { User } from '../users/user.entity';
import { Project } from '../projects/project.entity';
import { RecommendedProjectDto } from './dto/recommendations.dto';
import { ProjectDto } from '../projects/dto/project.dto';

// Expected structure for a single recommendation from the LLM.
interface LlmRecommendation {
  projectId: string;
  reasons: string[]; // Short keywords
}

type LlmProvider = 'groq' | 'gemini';

// Per-provider connection defaults. Both expose an OpenAI-compatible
// /chat/completions endpoint, so a single request path serves either one.
// Models are tried in order, falling through to the next on any failure
// (rate limits, outages, bad output).
const PROVIDER_DEFAULTS: Record<
  LlmProvider,
  { baseUrl: string; models: string[]; apiKeyEnv: string }
> = {
  groq: {
    baseUrl: 'https://api.groq.com/openai/v1',
    // Groq's current chat models (checked 2026-12-11; the llama-3.3 and
    // qwen3-32b ids this used before now return 404). All three are reasoning models.
    models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'],
    apiKeyEnv: 'GROQ_API_KEY',
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-2.5-flash'],
    apiKeyEnv: 'GEMINI_API_KEY',
  },
};

// Reasoning models need reasoning_format set when JSON mode is on, and the
// param is invalid for non-reasoning models, so we only send it for these.
// Per-attempt cap so one hung provider cannot eat the whole request budget.
const LLM_TIMEOUT_MS = 8_000;

const REASONING_MODEL_PATTERN = /gpt-oss|qwen3|deepseek-r1/i;

/**
 * Deterministic ranking used when no model answers: a project scores 3 for each
 * of the user's skills it asks for and 2 for each of the user's interests that
 * appears in its tags, title or description. Projects with no overlap are left out.
 */
export function rankByProfile(
  profile: { skills: string[]; interests: string[] },
  candidates: Pick<
    Project,
    'id' | 'title' | 'description' | 'requiredSkills' | 'tags'
  >[],
): LlmRecommendation[] {
  const norm = (value: string) => value.trim().toLowerCase();
  const scored = candidates.map((project, index) => {
    const required = new Set((project.requiredSkills ?? []).map(norm));
    const tags = (project.tags ?? []).map(norm);
    const text = norm(`${project.title} ${project.description ?? ''}`);
    const skills = profile.skills.filter((skill) => required.has(norm(skill)));
    const interests = profile.interests.filter((interest) => {
      const needle = norm(interest);
      if (!needle) return false;
      const inTags = tags.some(
        (tag) =>
          tag === needle ||
          (needle.length > 2 && tag.includes(needle)) ||
          (tag.length > 2 && needle.includes(tag)),
      );
      // Whole words only in free text, so "AI" does not match "maintained".
      const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return inTags || new RegExp(`\\b${escaped}\\b`).test(text);
    });
    return {
      index,
      projectId: project.id,
      score: skills.length * 3 + interests.length * 2,
      reasons: [
        ...skills.map((skill) => `${skill} Skill`),
        ...interests.map((interest) => `${interest} Interest`),
      ].slice(0, 2),
    };
  });
  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 5)
    .map(({ projectId, reasons }) => ({ projectId, reasons }));
}

export interface RecommendationResult {
  items: RecommendedProjectDto[];
  /** HIT when the LLM output came from the cache. */
  cache: 'HIT' | 'MISS';
  /** llm: ranked by the model. rules: ranked by skill and interest overlap because no model answered. */
  source: 'llm' | 'rules';
}

interface ChainEntry {
  provider: LlmProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
}

@Injectable()
export class RecommendationsService {
  private readonly logger = new Logger(RecommendationsService.name);
  /** Ordered attempts: the configured provider's models, then the other provider's (if it has a key). */
  private readonly chain: ChainEntry[];
  private readonly cacheTtlSeconds: number;

  constructor(
    private readonly configService: ConfigService,
    private readonly userService: UserService,
    private readonly profileService: ProfileService,
    private readonly projectService: ProjectService,
    @Inject(CACHE_STORE) private readonly cache: CacheStore,
  ) {
    this.cacheTtlSeconds = Number(
      this.configService.get('RECOMMENDATIONS_CACHE_TTL_SECONDS') ?? 21_600,
    );
    const configured = (
      this.configService.get<string>('LLM_PROVIDER') ?? 'groq'
    ).toLowerCase();
    const primary: LlmProvider =
      configured in PROVIDER_DEFAULTS ? (configured as LlmProvider) : 'groq';
    const secondary: LlmProvider = primary === 'groq' ? 'gemini' : 'groq';
    const override = this.configService.get<string>('LLM_MODEL');

    this.chain = [];
    for (const provider of [primary, secondary]) {
      const defaults = PROVIDER_DEFAULTS[provider];
      const apiKey = this.configService.get<string>(defaults.apiKeyEnv) ?? '';
      if (!apiKey) {
        if (provider === primary) {
          this.logger.error(
            `${defaults.apiKeyEnv} is not configured for the primary provider.`,
          );
        }
        continue;
      }
      // LLM_MODEL applies to the primary provider only; model names are provider specific.
      const models =
        provider === primary && override
          ? override
              .split(',')
              .map((m) => m.trim())
              .filter(Boolean)
          : defaults.models;
      for (const model of models) {
        this.chain.push({ provider, baseUrl: defaults.baseUrl, apiKey, model });
      }
    }
    if (this.chain.length === 0) {
      this.logger.error(
        'No LLM provider is configured. Recommendations will not work.',
      );
    }
    this.logger.log(
      `Recommendations LLM chain: [${this.chain.map((c) => `${c.provider}:${c.model}`).join(', ')}]`,
    );
  }

  /** Cache key for a user's recommendations; one entry per user, validated by an input hash. */
  static cacheKey(userId: string): string {
    return `rec:${userId}`;
  }

  async getProjectRecommendations(user: User): Promise<RecommendationResult> {
    // 1. Fetch User Profile Data
    let userProfileData: {
      skills: string[];
      interests: string[];
      experience: string;
    };
    try {
      const profile = await this.profileService.findByUserId(user.id, [
        'skills',
        'interests',
      ]);
      userProfileData = {
        skills: profile.skills?.map((s) => s.name) || [],
        interests: profile.interests?.map((i) => i.name) || [],
        experience:
          profile.bio ||
          profile.signupExperience ||
          'No experience description provided.',
      };
      this.logger.verbose(
        `User Profile Data for ${user.id}: Skills=${userProfileData.skills.length}, Interests=${userProfileData.interests.length}`,
      );
    } catch (error) {
      if (error instanceof NotFoundException) {
        this.logger.warn(
          `Profile not found for user ${user.id}. Cannot generate recommendations.`,
        );
        return { items: [], cache: 'MISS', source: 'llm' };
      }
      this.logger.error(`Failed to fetch profile for user ${user.id}`);
      throw new InternalServerErrorException(
        'Failed to retrieve user profile for recommendations.',
      );
    }

    // 2. Fetch Candidate Projects
    let candidateProjects: Project[] = [];
    try {
      const { projects } = await this.projectService.findAll({
        take: 50,
        skip: 0,
      });
      candidateProjects = projects.filter(
        (project) =>
          project.ownerId !== user.id &&
          !project.memberships.some(
            (membership) => membership.userId === user.id,
          ),
      );
      this.logger.verbose(
        `Fetched ${candidateProjects.length} candidate projects for user ${user.id}.`,
      );

      if (candidateProjects.length === 0) {
        this.logger.log(
          `No candidate projects found for user ${user.id} after filtering.`,
        );
        return { items: [], cache: 'MISS', source: 'llm' };
      }
    } catch {
      this.logger.error(`Failed to fetch candidate projects: `);
      throw new InternalServerErrorException(
        'Failed to retrieve projects for recommendations.',
      );
    }

    // 3. Prepare data for the prompt
    const userContext = `
            User Skills: ${userProfileData.skills.join(', ') || 'None'}
            User Interests: ${userProfileData.interests.join(', ') || 'None'}
            User Experience/Bio: ${userProfileData.experience}
        `;

    const projectContext = candidateProjects.map((p) => ({
      id: p.id,
      title: p.title,
      description:
        p.description.substring(0, 200) +
        (p.description.length > 200 ? '...' : ''),
      requiredSkills: p.requiredSkills || [],
      tags: p.tags || [],
    }));

    // 4. Construct the prompt
    const prompt = `
            Based on the following user profile:
            ${userContext}

            Recommend the top 5 most relevant projects from the list below. Prioritize matches based on skills, then interests, then description similarity.

            Available Projects:
            ${JSON.stringify(projectContext, null, 2)}

            Respond with a JSON object of the form:
            { "recommendations": [ { "projectId": "PROJECT_ID_STRING", "reasons": ["KEYWORD_1", "KEYWORD_2"] } ] }
            Include at most 5 recommendations (fewer if fewer projects are suitable). The "reasons" array should contain 1 or 2 short keywords (1-2 words max each, e.g., "React Skill", "Design Interest", "Web Dev") explaining the primary reason(s). Do not include projects that are a poor match. If none are suitable, return { "recommendations": [] }.
        `;

    // 5. Cache-aside around the LLM call. The key is per user; the stored hash is
    // the prompt itself (profile + candidate set), so any change to the inputs
    // is a miss even without an explicit invalidation.
    const cacheKey = RecommendationsService.cacheKey(user.id);
    const inputHash = createHash('sha256').update(prompt).digest('hex');
    let recommendations: LlmRecommendation[] | null = null;
    let cacheStatus: 'HIT' | 'MISS' = 'MISS';

    let source: 'llm' | 'rules' = 'llm';

    const cached =
      this.chain.length > 0 ? await this.readCache(cacheKey, inputHash) : null;
    if (this.chain.length === 0) {
      this.logger.warn('No LLM provider configured, ranking by profile rules.');
      recommendations = rankByProfile(userProfileData, candidateProjects);
      source = 'rules';
    } else if (cached) {
      recommendations = cached;
      cacheStatus = 'HIT';
    } else {
      // Recommendations must not depend on a third party being up: on any LLM
      // failure (bad key, quota, malformed response, outage) rank by skill and
      // interest overlap instead. Fallback answers are never cached, so the
      // model is asked again on the next request.
      try {
        this.logger.log(`Requesting recommendations for user ${user.id}...`);
        recommendations = await this.requestRecommendations(prompt);
        this.logger.log(
          `Received ${recommendations.length} recommendations for user ${user.id}.`,
        );
      } catch {
        this.logger.error(
          `LLM call failed for user ${user.id}, ranking by profile rules.`,
        );
        recommendations = rankByProfile(userProfileData, candidateProjects);
        source = 'rules';
      }
    }

    if (source === 'llm' && cacheStatus === 'MISS') {
      // Trust nothing from the model: keep only candidate projects, once each, at most 5.
      const candidateIds = new Set(candidateProjects.map((p) => p.id));
      const seen = new Set<string>();
      recommendations = recommendations
        .filter((rec) => {
          if (
            typeof rec?.projectId !== 'string' ||
            !candidateIds.has(rec.projectId) ||
            seen.has(rec.projectId)
          ) {
            return false;
          }
          seen.add(rec.projectId);
          return true;
        })
        .slice(0, 5);

      await this.cache.set(
        cacheKey,
        JSON.stringify({ hash: inputHash, recommendations }),
        this.cacheTtlSeconds,
      );
    }

    if (recommendations.length === 0) {
      return { items: [], cache: cacheStatus, source };
    }

    // 6. Fetch full project details for the recommended projects
    const projectDetailsMap = new Map<string, ProjectDto>();
    const fetchedProjects = await Promise.all(
      recommendations.map((rec) =>
        this.projectService
          .findOne(rec.projectId)
          .then((project) => ({ id: rec.projectId, project }))
          .catch(() => {
            this.logger.warn(
              `Could not fetch details for recommended project ID ${rec.projectId}`,
            );
            return { id: rec.projectId, project: null };
          }),
      ),
    );
    fetchedProjects.forEach(({ id, project }) => {
      if (project) {
        projectDetailsMap.set(id, this.projectService.mapProjectToDto(project));
      }
    });

    // 7. Combine details with reasons
    const items = recommendations
      .map((rec) => {
        const projectDto = projectDetailsMap.get(rec.projectId);
        const reasons = Array.isArray(rec.reasons)
          ? rec.reasons.slice(0, 2)
          : []; // Max 2 reasons
        return projectDto ? { project: projectDto, reasons } : null;
      })
      .filter((rec): rec is RecommendedProjectDto => rec !== null);
    return { items, cache: cacheStatus, source };
  }

  private async readCache(
    key: string,
    hash: string,
  ): Promise<LlmRecommendation[] | null> {
    const raw = await this.cache.get(key);
    if (!raw) return null;
    try {
      const entry = JSON.parse(raw) as {
        hash?: string;
        recommendations?: LlmRecommendation[];
      };
      return entry.hash === hash && Array.isArray(entry.recommendations)
        ? entry.recommendations
        : null;
    } catch {
      return null;
    }
  }

  // Tries each configured model in order, falling through to the next on any
  // failure (rate limit, outage, bad output). Throws only if all of them fail.
  private async requestRecommendations(
    prompt: string,
  ): Promise<LlmRecommendation[]> {
    const failures: string[] = [];
    for (const [index, entry] of this.chain.entries()) {
      const label = `${entry.provider}:${entry.model}`;
      try {
        const recs = await this.callModel(entry, prompt);
        if (index > 0) {
          this.logger.warn(`Recommendations served by fallback ${label}.`);
        }
        return recs;
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown error';
        this.logger.warn(`Recommendation model ${label} failed: ${reason}`);
        failures.push(label);
      }
    }
    throw new Error(
      `All recommendation models failed (${failures.join('; ')}).`,
    );
  }

  private async callModel(
    entry: ChainEntry,
    prompt: string,
  ): Promise<LlmRecommendation[]> {
    const { model } = entry;
    const body: Record<string, unknown> = {
      model,
      temperature: 0.3,
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
    };
    // Reasoning models require reasoning_format to be parsed or hidden in JSON
    // mode; we don't need the reasoning, so hide it. Non-reasoning models reject
    // the param, so only send it for reasoning models on Groq.
    if (entry.provider === 'groq' && REASONING_MODEL_PATTERN.test(model)) {
      body.reasoning_format = 'hidden';
    }

    const response = await fetch(`${entry.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${entry.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });

    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Request failed with status ${response.status}`);
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    } | null;
    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('response contained no content.');
    }

    const parsed = JSON.parse(content) as
      | LlmRecommendation[]
      | { recommendations?: LlmRecommendation[] }
      | null;
    const recs = Array.isArray(parsed) ? parsed : parsed?.recommendations;
    if (!Array.isArray(recs)) {
      throw new Error('response did not contain a recommendations array.');
    }
    return recs;
  }
}
