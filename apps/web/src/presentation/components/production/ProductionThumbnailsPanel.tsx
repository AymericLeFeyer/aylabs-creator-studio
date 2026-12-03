import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ImagePlus, LoaderCircle, Upload } from 'lucide-react';
import {
  useThumbnails,
  useUploadThumbnail,
} from '../../../application/thumbnail/usecases/useThumbnails.ts';
import { prepareFinalThumbnail } from '../thumbnails/prepareImage.ts';
import { Button } from '../ui/button.tsx';
import { Card, CardContent } from '../ui/card.tsx';
import { WorkspaceCard } from '../thumbnails/WorkspaceCard.tsx';
import { ThumbnailCard } from '../thumbnails/ThumbnailCard.tsx';

/**
 * L'onglet Miniatures d'une fiche : les miniatures **enregistrées** pour cette vidéo, la
 * plus récemment gardée d'abord. On les génère et on les enregistre depuis Production →
 * Miniatures (le bouton y ouvre l'écran sur cette vidéo) ; ici on les retrouve, on les
 * télécharge, on en retire. Pas de limite de nombre.
 *
 * **« Importer ma miniature »** pose une miniature faite ailleurs (Photoshop, Canva) comme
 * miniature finale : enregistrée d'office, elle coche l'étape comme une générée.
 */
export const ProductionThumbnailsPanel = ({ productionId }: { productionId: string }) => {
  const { data: thumbnails = [], isLoading } = useThumbnails(productionId, { saved: true });
  const upload = useUploadThumbnail();
  const input = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const importFile = async (file: File) => {
    setError(null);
    setPreparing(true);
    try {
      const prepared = await prepareFinalThumbnail(file);
      await upload.mutateAsync({ productionId, ...prepared });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import impossible');
    } finally {
      setPreparing(false);
    }
  };
  const busy = preparing || upload.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Enregistrer une miniature coche l’étape « Miniature » de la vidéo.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void importFile(file);
            }}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            Importer ma miniature
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to={`/miniatures?video=${productionId}`}>
              <ImagePlus className="h-4 w-4" />
              Générer une miniature
            </Link>
          </Button>
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}

      <WorkspaceCard productionId={productionId} />

      {!isLoading && thumbnails.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Aucune miniature enregistrée pour cette vidéo.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {thumbnails.map((thumbnail) => (
            <ThumbnailCard key={thumbnail.id} thumbnail={thumbnail} variant="saved" />
          ))}
        </div>
      )}
    </div>
  );
};
