import { request, uploadFile } from '../../http/httpClient.ts';
import type {
  AutoDmStats,
  CoverSource,
  PostDraft,
  PostDraftInput,
  PostDraftSummary,
  PostDraftUpdate,
  PrepareVideoPostsInput,
} from '../../../domain/postDraft/entities/PostDraft.ts';
import type { PublishTargets } from '../../../domain/publish/entities/Publish.ts';

/** La vidéo principale (YouTube, TikTok) ou la version propre à Instagram. */
export type VideoVariant = 'main' | 'instagram';
const variantQuery = (variant: VideoVariant): string =>
  variant === 'instagram' ? '?variant=instagram' : '';

export const postDraftApi = {
  list: (archived = false) =>
    request<PostDraft[]>('/api/post-drafts', { query: { archived: archived || undefined } }),

  forProduction: (productionId: string) =>
    request<PostDraft[]>('/api/post-drafts', { query: { productionId } }),

  prepare: (input: PrepareVideoPostsInput) =>
    request<PostDraft[]>('/api/post-drafts/prepare', { method: 'POST', body: input }),

  autoDmStats: (id: string) => request<AutoDmStats>(`/api/post-drafts/${id}/auto-dm`),

  summary: () => request<PostDraftSummary>('/api/post-drafts/summary'),

  create: (input: PostDraftInput) =>
    request<PostDraft>('/api/post-drafts', { method: 'POST', body: input }),

  update: (id: string, input: PostDraftUpdate) =>
    request<PostDraft>(`/api/post-drafts/${id}`, { method: 'PATCH', body: input }),

  remove: (id: string) => request<void>(`/api/post-drafts/${id}`, { method: 'DELETE' }),

  /** Avant le lancement, tout part ; après, seules les plateformes en échec repartent. */
  publishNow: (id: string) =>
    request<PostDraft>(`/api/post-drafts/${id}/publish`, { method: 'POST' }),

  /** Sous `/api/publish` : c'est là que nginx admet 2 Go. */
  uploadVideo: (
    id: string,
    file: File,
    onProgress?: (fraction: number) => void,
    variant: VideoVariant = 'main',
  ) =>
    uploadFile<PostDraft>(
      `/api/publish/drafts/${id}/video${variantQuery(variant)}`,
      file,
      onProgress,
    ),

  removeVideo: (id: string, variant: VideoVariant = 'main') =>
    request<PostDraft>(`/api/publish/drafts/${id}/video${variantQuery(variant)}`, {
      method: 'DELETE',
    }),

  setCover: (id: string, source: CoverSource) =>
    request<PostDraft>(`/api/publish/drafts/${id}/cover`, { method: 'PUT', body: source }),

  removeCover: (id: string) =>
    request<PostDraft>(`/api/publish/drafts/${id}/cover`, { method: 'DELETE' }),

  targets: () => request<PublishTargets>('/api/publish/targets'),
};
