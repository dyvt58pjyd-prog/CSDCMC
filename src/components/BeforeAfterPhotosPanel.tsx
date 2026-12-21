import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Columns2,
  Eye,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { compressImageTo2Mb } from '../utils/imageCompress.ts';

interface PhotoItem {
  id: number;
  patientId: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: string;
  uploadedBy: string;
  createdAt: string;
  url: string | null;
}

interface BeforeAfterPhotosPanelProps {
  patientId: number;
  department: 'skin' | 'dental';
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BeforeAfterPhotosPanel({
  patientId,
  department,
  staffFetch,
}: BeforeAfterPhotosPanelProps) {
  const beforeCat = department === 'dental' ? 'before_dental' : 'before_skin';
  const afterCat = department === 'dental' ? 'after_dental' : 'after_skin';

  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);
  const [storageConfigured, setStorageConfigured] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [preview, setPreview] = useState<PhotoItem | null>(null);
  const [sliderPos, setSliderPos] = useState(50);

  const beforeRef = useRef<HTMLInputElement | null>(null);
  const afterRef = useRef<HTMLInputElement | null>(null);
  const examRef = useRef<HTMLInputElement | null>(null);

  const loadPhotos = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await staffFetch(`/api/patients/${patientId}/attachments`);
      const data = (await res.json()) as {
        attachments?: PhotoItem[];
        storageConfigured?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load photos');
      setPhotos(data.attachments ?? []);
      setStorageConfigured(data.storageConfigured !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load photos');
    } finally {
      setLoading(false);
    }
  }, [patientId, staffFetch]);

  useEffect(() => {
    void loadPhotos();
  }, [loadPhotos]);

  const beforePhotos = useMemo(
    () => photos.filter((p) => p.category === beforeCat && p.mimeType.startsWith('image/')),
    [photos, beforeCat],
  );
  const afterPhotos = useMemo(
    () => photos.filter((p) => p.category === afterCat && p.mimeType.startsWith('image/')),
    [photos, afterCat],
  );
  const examPhotos = useMemo(
    () =>
      photos.filter(
        (p) =>
          (p.category === 'exam_photo' || p.category === 'photo') &&
          p.mimeType.startsWith('image/'),
      ),
    [photos],
  );

  const handleUpload = async (file: File | undefined, targetCategory: string, label: string) => {
    if (!file) return;
    setUploadingTarget(targetCategory);
    setError('');
    setSuccessMsg('');
    try {
      const prepared = await compressImageTo2Mb(file);
      const res = await staffFetch(`/api/patients/${patientId}/attachments`, {
        method: 'POST',
        body: JSON.stringify({
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          dataBase64: prepared.dataBase64,
          category: targetCategory,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setSuccessMsg(
        `${label} photo saved (${formatSize(prepared.sizeBytes)}${prepared.wasCompressed ? ', compressed ≤ 2 MB' : ''}).`,
      );
      await loadPhotos();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed');
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Delete this clinical photo permanently?')) return;
    try {
      const res = await staffFetch(`/api/attachments/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error || 'Could not delete photo');
      }
      setPhotos((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const latestBefore = beforePhotos[0]?.url ? beforePhotos[0] : null;
  const latestAfter = afterPhotos[0]?.url ? afterPhotos[0] : null;

  const PhotoCard = ({ item, badge }: { item: PhotoItem; badge: string }) => (
    <div className="relative rounded-xl border border-[#e2e6ec] bg-white overflow-hidden group">
      {item.url ? (
        <button
          type="button"
          onClick={() => setPreview(item)}
          className="block w-full aspect-[4/3] bg-slate-100 overflow-hidden cursor-pointer"
        >
          <img
            src={item.url}
            alt={item.fileName}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
          />
        </button>
      ) : (
        <div className="w-full aspect-[4/3] bg-slate-100 flex items-center justify-center text-[10px] text-slate-400">
          No Preview
        </div>
      )}
      <span className="absolute top-1.5 left-1.5 rounded-full bg-slate-900/75 text-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide">
        {badge}
      </span>
      <div className="p-2 flex items-center justify-between gap-1 text-[10px] text-slate-500">
        <span className="truncate font-mono-tabular">
          {new Date(item.createdAt).toLocaleDateString('en-IN')} · {formatSize(item.sizeBytes)}
        </span>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setPreview(item)}
            className="p-1 rounded hover:bg-slate-100 text-slate-600"
            title="View full photo"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleDelete(item.id)}
            className="p-1 rounded hover:bg-rose-50 text-rose-600"
            title="Delete photo"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-extrabold text-[#28328c] uppercase tracking-wide">
            {department === 'dental' ? 'Dental' : 'Skin'} Before / After &amp; Examination Photos
          </h4>
          <p className="text-[11px] text-slate-500">
            All photos are automatically compressed to <strong>≤ 2 MB</strong> before uploading.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <input
            ref={beforeRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleUpload(f, beforeCat, 'Before');
            }}
          />
          <input
            ref={afterRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleUpload(f, afterCat, 'After');
            }}
          />
          <input
            ref={examRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleUpload(f, 'exam_photo', 'Examination');
            }}
          />
          <button
            type="button"
            disabled={uploadingTarget !== null || !storageConfigured}
            onClick={() => beforeRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#28328c] hover:bg-[#1d256b] text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
          >
            {uploadingTarget === beforeCat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Upload Before
          </button>
          <button
            type="button"
            disabled={uploadingTarget !== null || !storageConfigured}
            onClick={() => afterRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
          >
            {uploadingTarget === afterCat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Upload After
          </button>
          <button
            type="button"
            disabled={uploadingTarget !== null || !storageConfigured}
            onClick={() => examRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
          >
            {uploadingTarget === 'exam_photo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
            Exam Photo
          </button>
        </div>
      </div>

      {!storageConfigured && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
          Cloud file storage is not configured yet on this server. Connect R2 / S3 storage to enable photo uploads.
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 font-medium">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 font-semibold">
          {successMsg}
        </div>
      )}

      {/* Interactive Before / After Comparison Slider */}
      {latestBefore?.url && latestAfter?.url && (
        <div className="rounded-xl border border-[#e2e6ec] bg-slate-50 p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#28328c]">
            <span className="inline-flex items-center gap-1">
              <Columns2 className="w-3.5 h-3.5 text-[#199fd9]" /> Interactive Before / After Comparison
            </span>
            <span className="text-slate-500 font-normal">Drag slider to compare</span>
          </div>
          <div className="relative w-full max-w-lg mx-auto aspect-[4/3] rounded-xl overflow-hidden bg-slate-900 select-none">
            <img
              src={latestAfter.url}
              alt="After"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
            >
              <img
                src={latestBefore.url}
                alt="Before"
                className="w-full h-full object-cover"
              />
            </div>
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.6)]"
              style={{ left: `${sliderPos}%` }}
            />
            <span className="absolute top-2 left-2 rounded-full bg-[#28328c]/85 text-white px-2.5 py-0.5 text-[10px] font-bold uppercase">
              Before
            </span>
            <span className="absolute top-2 right-2 rounded-full bg-emerald-600/90 text-white px-2.5 py-0.5 text-[10px] font-bold uppercase">
              After
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={sliderPos}
              onChange={(e) => setSliderPos(Number(e.target.value))}
              aria-label="Before and after comparison slider"
              className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
            />
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-slate-400 py-4 text-center">Loading clinical photos...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase text-slate-500">
              Before Treatment ({beforePhotos.length})
            </div>
            {beforePhotos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-[11px] text-slate-400">
                No Before photos uploaded yet.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {beforePhotos.map((p) => (
                  <PhotoCard key={p.id} item={p} badge="Before" />
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase text-slate-500">
              After Treatment ({afterPhotos.length})
            </div>
            {afterPhotos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-[11px] text-slate-400">
                No After photos uploaded yet.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {afterPhotos.map((p) => (
                  <PhotoCard key={p.id} item={p} badge="After" />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {examPhotos.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-[#e2e6ec]">
          <div className="text-[11px] font-bold uppercase text-slate-500">
            Examination Photos ({examPhotos.length})
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {examPhotos.map((p) => (
              <PhotoCard key={p.id} item={p} badge="Exam" />
            ))}
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox Preview */}
      {preview?.url && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="relative max-w-3xl w-full bg-slate-900 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900 text-white text-xs">
              <span className="font-semibold truncate">{preview.fileName}</span>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="p-1 rounded hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={preview.url}
              alt={preview.fileName}
              className="w-full max-h-[80dvh] object-contain bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
}
