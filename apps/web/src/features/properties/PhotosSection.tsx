// FR-PROP media: property photos. Online only: files go straight to storage. Each photo is
// re-encoded on the device first (at most 1600 px, JPEG), which keeps uploads small on mobile
// data and drops embedded metadata such as the GPS position.
import { ImagePlus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useMe } from '../../app/session.tsx';
import { Button, Notice } from '../../components/ui.tsx';
import { supabase } from '../../data/supabase.ts';
import { t, tf } from '../../i18n/index.ts';
import { Section } from '../shared/PageTop.tsx';

type Photo = { id: string; storage_path: string; sort_order: number; url: string | null };

const maxSide = 1600;
const maxPhotos = 30;

// Re-encodes an image as JPEG within maxSide; the canvas keeps pixels only, no metadata
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('encode failed'))),
      'image/jpeg',
      0.85,
    );
  });
}

export function PhotosSection({ propertyId, canEdit }: { propertyId: string; canEdit: boolean }) {
  const { profile } = useMe();
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!navigator.onLine) {
      setPhotos(null);
      return;
    }
    const { data } = await supabase
      .from('property_media')
      .select('id, storage_path, sort_order')
      .eq('property_id', propertyId)
      .eq('kind', 'photo')
      .is('deleted_at', null)
      .order('sort_order')
      .order('created_at');
    const rows = (data ?? []) as Omit<Photo, 'url'>[];
    // Private bucket: short-lived links, made in one call
    const signed = rows.length
      ? (
          await supabase.storage.from('media').createSignedUrls(
            rows.map((row) => row.storage_path),
            60 * 60,
          )
        ).data
      : [];
    setPhotos(rows.map((row, index) => ({ ...row, url: signed?.[index]?.signedUrl ?? null })));
  }, [propertyId]);

  useEffect(() => {
    void load();
    // Opened offline: load once the connection is back
    const reload = () => void load();
    window.addEventListener('online', reload);
    return () => window.removeEventListener('online', reload);
  }, [load]);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])].slice(0, maxPhotos - (photos?.length ?? 0));
    event.target.value = '';
    if (!files.length) return;
    setError(false);
    let order = Math.max(-1, ...(photos ?? []).map((photo) => photo.sort_order)) + 1;
    try {
      for (const [index, file] of files.entries()) {
        setBusy(files.length - index);
        const id = crypto.randomUUID();
        const path = `${profile.org_id}/properties/${propertyId}/photo/${id}.jpg`;
        const blob = await shrinkPhoto(file);
        const stored = await supabase.storage
          .from('media')
          .upload(path, blob, { contentType: 'image/jpeg' });
        if (stored.error) throw stored.error;
        const row = await supabase.from('property_media').insert({
          id,
          property_id: propertyId,
          kind: 'photo',
          storage_path: path,
          sort_order: order++,
          size_bytes: blob.size,
        });
        if (row.error) {
          await supabase.storage.from('media').remove([path]);
          throw row.error;
        }
      }
    } catch {
      setError(true);
    } finally {
      setBusy(null);
      await load();
    }
  }

  async function remove(photo: Photo) {
    if (!window.confirm(t('photos.removeConfirm'))) return;
    const { error: updateError } = await supabase
      .from('property_media')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', photo.id);
    if (updateError) setError(true);
    await load();
  }

  if (photos === null) {
    return canEdit ? (
      <Section title={t('photos.title')}>
        <p className="text-sm text-slate-600">{t('photos.offline')}</p>
      </Section>
    ) : null;
  }
  if (!canEdit && photos.length === 0) return null;

  return (
    <Section title={t('photos.title')}>
      <div className="space-y-3">
        {error && <Notice tone="error">{t('photos.failed')}</Notice>}
        {photos.length > 0 && (
          <ul className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4">
            {photos.map((photo, index) => (
              <li key={photo.id} className="relative shrink-0 snap-start">
                {photo.url && (
                  <img
                    src={photo.url}
                    alt={tf('photos.alt', { n: index + 1 })}
                    className="h-44 w-auto rounded-2xl object-cover"
                    loading="lazy"
                  />
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void remove(photo)}
                    aria-label={tf('photos.remove', { n: index + 1 })}
                    className="absolute top-2 right-2 flex size-9 items-center justify-center rounded-full bg-white/90 text-red-700 shadow"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && photos.length < maxPhotos && (
          <>
            <input
              ref={input}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              aria-label={t('photos.add')}
              onChange={(event) => void upload(event)}
            />
            <Button
              variant="secondary"
              icon={ImagePlus}
              className="w-full"
              disabled={busy !== null}
              onClick={() => input.current?.click()}
            >
              {busy !== null ? tf('photos.uploading', { n: busy }) : t('photos.add')}
            </Button>
          </>
        )}
      </div>
    </Section>
  );
}
