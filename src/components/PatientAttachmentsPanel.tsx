import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, FileText, Image as ImageIcon, Paperclip, Trash2, Upload, X } from 'lucide-react';

const STORAGE_TOKEN_KEY = 'clinic_staff_token';

const CATEGORIES = [
  { id: 'report', label: 'Lab Report' },
  { id: 'xray', label: 'X-ray / Scan' },
  { id: 'photo', label: 'Clinical Photo' },
  { id: 'other', label: 'Other' },
] as const;

type CategoryId = (typeof CATEGORIES)[number]['id'];

interface AttachmentRecord {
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

interface PatientAttachmentsPanelProps {
  patientId: number;
}

const MAX_BYTES = 8 * 1024 * 1024;

function categoryLabel(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? 'Other';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(blob);
  });
}

async function prepareUpload(file: File): Promise<{
  dataBase64: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
}> {
  const isImage = file.type.startsWith('image/');
  if (isImage && file.type !== 'image/gif' && file.type !== 'image/heic' && file.type !== 'image/heif') {
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      if (scale < 1 || file.size > 1.2 * 1024 * 1024) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/jpeg', 0.82),
          );
          if (blob) {
            const dataUrl = await readAsDataUrl(blob);
            return {
              dataBase64: dataUrl.split(',')[1] ?? '',
              mimeType: 'image/jpeg',
              fileName: `${file.name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`,
              sizeBytes: blob.size,
            };
          }
        }
      }
    } catch {
      // Fall back to the original file if the browser cannot decode it.
    }
  }
  const dataUrl = await readAsDataUrl(file);
  return {
    dataBase64: dataUrl.split(',')[1] ?? '',
    mimeType: file.type || 'application/octet-stream',
    fileName: file.name || 'attachment',
    sizeBytes: file.size,
  };
}

export function PatientAttachmentsPanel({ patientId }: PatientAttachmentsPanelProps) {
  const [attachments, setAttachments] = useState<AttachmentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [storageConfigured, setStorageConfigured] = useState(true);
  const [category, setCategory] = useState<CategoryId>('report');
  const [preview, setPreview] = useState<AttachmentRecord | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    try {
      const token = window.sessionStorage.getItem(STORAGE_TOKEN_KEY) ?? '';
      return token ? { Authorization: `Bearer ${token}` } : {};
    } catch {
      return {};
    }
  }, []);

  const loadAttachments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/patients/${patientId}/attachments`, {
        headers: authHeaders(),
      });
      const data = (await res.json()) as {
        attachments?: AttachmentRecord[];
        storageConfigured?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load attachments');
      setAttachments(data.attachments ?? []);
      setStorageConfigured(data.storageConfigured !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load attachments');
    } finally {
      setLoading(false);
    }
  }, [patientId, authHeaders]);

  useEffect(() => {
    void loadAttachments();
  }, [loadAttachments]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploading) return;
    setError('');
    const isPdf = file.type === 'application/pdf';
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      setError('Only image files and PDF reports are allowed.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('File is too large. Maximum size is 8 MB.');
      return;
    }
    setUploading(true);
    try {
      const prepared = await prepareUpload(file);
      if (prepared.sizeBytes > MAX_BYTES) {
        throw new Error('File is too large after processing. Maximum size is 8 MB.');
      }
      const res = await fetch(`/api/patients/${patientId}/attachments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          dataBase64: prepared.dataBase64,
          category,
        }),
      });
      const data = (await res.json()) as { attachment?: AttachmentRecord; error?: string };
      if (!res.ok || !data.attachment) {
        throw new Error(data.error || 'Upload failed. Please try again.');
      }
      setAttachments((prev) => [data.attachment!, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (attachment: AttachmentRecord) => {
    if (!window.confirm(`Delete "${attachment.fileName}"? This cannot be undone.`)) return;
    setError('');
    try {
      const res = await fetch(`/api/attachments/${attachment.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not delete attachment');
      setAttachments((prev) => prev.filter((a) => a.id !== attachment.id));
      if (preview?.id === attachment.id) setPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete attachment');
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2 justify-between">
        <div>
          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <Paperclip className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
            Reports, X-rays & Photos ({attachments.length})
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Images are compressed automatically. PDF or image up to 8 MB.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Attachment category"
            value={category}
            onChange={(e) => setCategory(e.target.value as CategoryId)}
            className="min-h-[40px] px-2.5 py-1.5 text-xs border border-slate-200 rounded-xl bg-white"
          >
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,application/pdf"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
            aria-label="Choose attachment file"
          />
          <button
            type="button"
            disabled={uploading || !storageConfigured}
            onClick={() => fileInputRef.current?.click()}
            className="tap-chip min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            {uploading ? 'Uploading...' : 'Upload File'}
          </button>
        </div>
      </div>

      {!storageConfigured && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-800">
          File storage is not configured on this server. Attachments cannot be uploaded right now.
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-[11px] text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-slate-500 py-6 text-center">Loading attachments...</p>
      ) : attachments.length === 0 ? (
        <div className="text-center py-8 border border-dashed border-slate-200 rounded-2xl text-slate-500 space-y-1">
          <Paperclip className="w-5 h-5 mx-auto text-slate-400" aria-hidden="true" />
          <p>No reports or photos uploaded for this patient yet.</p>
          <p className="text-[11px]">Use Upload File to add a lab report, X-ray or clinical photo.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {attachments.map((a) => {
            const isImage = a.mimeType.startsWith('image/');
            return (
              <div
                key={a.id}
                className="border border-slate-200 rounded-2xl p-3 bg-white flex items-center gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 overflow-hidden">
                  {isImage && a.url ? (
                    <img
                      src={a.url}
                      alt=""
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  ) : isImage ? (
                    <ImageIcon className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <FileText className="w-4 h-4" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-900 truncate">{a.fileName}</div>
                  <div className="text-[11px] text-slate-500">
                    {categoryLabel(a.category)} · {formatBytes(a.sizeBytes)} ·{' '}
                    {new Date(a.createdAt).toLocaleDateString('en-IN')}
                    {a.uploadedBy ? ` · ${a.uploadedBy}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!a.url}
                    onClick={() => setPreview(a)}
                    className="min-h-[36px] min-w-[36px] px-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    aria-label={`View ${a.fileName}`}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(a)}
                    className="min-h-[36px] min-w-[36px] px-2.5 rounded-xl border border-slate-200 hover:bg-red-50 hover:text-red-700 text-slate-600 inline-flex items-center cursor-pointer"
                    aria-label={`Delete ${a.fileName}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {preview && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${preview.fileName}`}
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 truncate">{preview.fileName}</div>
                <div className="text-[11px] text-slate-500">{categoryLabel(preview.category)}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {preview.url && (
                  <a
                    href={preview.url}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center"
                  >
                    Open in new tab
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  aria-label="Close preview"
                  className="min-h-[36px] min-w-[36px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="p-3 bg-slate-50 overflow-auto flex-1 flex items-center justify-center">
              {preview.url ? (
                preview.mimeType.startsWith('image/') ? (
                  <img
                    src={preview.url}
                    alt={preview.fileName}
                    className="max-w-full max-h-[75dvh] object-contain rounded-lg bg-white"
                  />
                ) : (
                  <iframe
                    src={preview.url}
                    title={preview.fileName}
                    className="w-full h-[75dvh] rounded-lg bg-white border border-slate-200"
                  />
                )
              ) : (
                <p className="text-xs text-slate-500 py-10">File preview is not available.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
