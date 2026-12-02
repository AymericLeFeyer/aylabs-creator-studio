import { useRef, useState, type DragEvent } from 'react';
import { Loader2, Upload, Video, X } from 'lucide-react';
import {
  useRemoveDraftVideo,
  useUploadDraftVideo,
} from '../../../application/postDraft/usecases/usePostDrafts.ts';
import type { VideoVariant } from '../../../infrastructure/postDraft/api/postDraftApi.ts';
import type { PostDraft, PostDraftVideo } from '../../../domain/postDraft/entities/PostDraft.ts';
import { cn } from '../../../shared/cn.ts';

const formatSize = (bytes: number): string =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} Go`
    : `${Math.max(1, Math.round(bytes / 1024 ** 2))} Mo`;

const videoOf = (files: FileList | null): File | null => {
  const file = files?.[0];
  return file && file.type.startsWith('video/') ? file : null;
};

interface SlotProps {
  draft: PostDraft;
  variant: VideoVariant;
  title: string;
  hint: string;
  video: PostDraftVideo | null;
  /** Une raison de ne pas pouvoir déposer ici maintenant (affichée à la place du bouton). */
  blocked?: string;
  locked: boolean;
}

const Slot = ({ draft, variant, title, hint, video, blocked, locked }: SlotProps) => {
  const upload = useUploadDraftVideo();
  const remove = useRemoveDraftVideo();
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabled = locked || Boolean(blocked);

  const send = (file: File) => {
    if (video && !window.confirm(`Remplacer « ${video.fileName} » ?`)) return;
    setError(null);
    setProgress(0);
    upload.mutate(
      { id: draft.id, file, onProgress: setProgress, variant },
      {
        onError: (mutationError) => setError(mutationError.message),
        onSettled: () => setProgress(null),
      },
    );
  };

  const dropProps = disabled
    ? {}
    : {
        onDragOver: (event: DragEvent) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (event: DragEvent) => {
          event.preventDefault();
          setOver(false);
          const file = videoOf(event.dataTransfer.files);
          if (file) send(file);
          else setError('Ce fichier n’est pas une vidéo');
        },
      };

  return (
    <div
      {...dropProps}
      className={cn(
        'space-y-2 rounded-lg border p-3',
        video ? 'border-[var(--positive)]/50' : 'border-dashed border-border',
        over && 'bg-primary/10 ring-2 ring-primary',
        disabled && !video && 'opacity-60',
      )}
    >
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(event) => {
          const file = videoOf(event.target.files);
          event.target.value = '';
          if (file) send(file);
        }}
      />

      {progress !== null ? (
        <div className="space-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Envoi {Math.round(progress * 100)} %
          </span>
          <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full bg-primary transition-[width]"
              style={{ width: `${progress * 100}%` }}
            />
          </span>
        </div>
      ) : video ? (
        <div className="flex items-center gap-2 text-xs">
          <Video className="h-4 w-4 shrink-0 text-[var(--positive)]" />
          <a
            href={video.url}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 truncate underline-offset-2 hover:underline"
            title="Voir la vidéo"
          >
            {video.fileName}
          </a>
          <span className="shrink-0 text-muted-foreground">{formatSize(video.sizeBytes)}</span>
          {!locked && (
            <span className="ml-auto flex shrink-0 items-center gap-2">
              <button
                type="button"
                className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => inputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                Remplacer
              </button>
              <button
                type="button"
                className="text-muted-foreground hover:text-destructive"
                title="Retirer"
                disabled={remove.isPending}
                onClick={() => {
                  const message =
                    variant === 'main' && draft.instagramVideo
                      ? `Retirer « ${video.fileName} » et la version Instagram ?`
                      : `Retirer « ${video.fileName} » ?`;
                  if (window.confirm(message)) remove.mutate({ id: draft.id, variant });
                }}
              >
                <X className="h-4 w-4" />
              </button>
            </span>
          )}
        </div>
      ) : blocked ? (
        <p className="text-xs text-muted-foreground">{blocked}</p>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-border px-3 py-4 text-xs text-muted-foreground hover:border-primary hover:text-foreground"
        >
          <Upload className="h-4 w-4" />
          {over ? 'Lâcher la vidéo' : 'Choisir ou glisser une vidéo'}
        </button>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
};

/**
 * Les deux vidéos d'un vertical : la **principale** (YouTube et TikTok) et, en option, une
 * **version Instagram**. Sans version Instagram, Instagram reçoit la principale. Figées une
 * fois la mise en ligne lancée.
 */
export const VideoSlots = ({ draft }: { draft: PostDraft }) => {
  const locked = draft.publishStartedAt !== null || draft.archivedAt !== null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Slot
        draft={draft}
        variant="main"
        title="Vidéo YouTube / TikTok"
        hint="Aussi envoyée à Instagram tant qu’il n’a pas sa propre version."
        video={draft.video}
        locked={locked}
      />
      <Slot
        draft={draft}
        variant="instagram"
        title="Version Instagram (facultatif)"
        hint="Une vidéo différente, rien que pour Instagram."
        video={draft.instagramVideo}
        blocked={draft.video ? undefined : 'Dépose d’abord la vidéo YouTube / TikTok.'}
        locked={locked}
      />
    </div>
  );
};
