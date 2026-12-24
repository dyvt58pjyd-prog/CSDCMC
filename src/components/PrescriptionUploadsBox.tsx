import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Eye, FileText, Image as ImageIcon, Trash2, Upload, X } from 'lucide-react';
import { compressImageTo2Mb } from '../utils/imageCompress.ts';

const STORAGE_TOKEN_KEY = 'clinic_staff_token';
const MAX_BYTES = 8 * 1024 * 1024;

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

interface PrescriptionUploadsBoxProps {
  patientId: number;
}

function getAuthHeaders(): Record<string, string> {
  try {
    const token =
      window.localStorage.getItem(STORAGE_TOKEN_KEY) ??
      window.sessionStorage.getItem(STORAGE_TOKEN_KEY) ??
      '';
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export function PrescriptionUploadsBox({ patientId }: PrescriptionUploadsBoxProps) {
  const [items, setItems] = useState<AttachmentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<AttachmentRecord | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadPrescriptions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/patients/${patientId}/attachments`, {
        headers: getAuthHeaders(),
      });
      const data = (await res.json()) as {
        attachments?: AttachmentRecord[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load uploaded prescriptions');
      const rxOnly = (data.attachments ?? []).filter((a) => a.category === 'prescription');
      setItems(rxOnly);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load uploaded prescriptions');
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void loadPrescriptions();
  }, [loadPrescriptions]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploading) return;
    setError('');

    const isPdf = file.type === 'application/pdf';
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      setError('Only photo (JPG/PNG/WEBP) or PDF files are allowed.');
      return;
    }
    if (isPdf && file.size > MAX_BYTES) {
      setError('PDF file is too large. Maximum size is 8 MB.');
      return;
    }

    setUploading(true);
    try {
      const compressed = await compressImageTo2Mb(file);
      if (compressed.sizeBytes > MAX_BYTES) {
        throw new Error('File is too large after compression. Maximum size is 8 MB.');
      }
      const res = await fetch(`/api/patients/${patientId}/attachments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          fileName: compressed.fileName,
          mimeType: compressed.mimeType,
          dataBase64: compressed.dataBase64,
          category: 'prescription',
        }),
      });
      const data = (await res.json()) as { attachment?: AttachmentRecord; error?: string };
      if (!res.ok || !data.attachment) {
        throw new Error(data.error || 'Upload failed');
      }
      setItems((prev) => [data.attachment!, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (att: AttachmentRecord) => {
    setError('');
    try {
      const res = await fetch(`/api/attachments/${att.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Failed to delete prescription');
      }
      setItems((prev) => prev.filter((item) => item.id !== att.id));
      if (preview?.id === att.id) setPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete prescription');
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-slate-900">
            Uploaded Paper Prescriptions ({items.length})
          </h4>
          <p className="text-[11px] text-slate-500">
            Upload a photo or scan of the handwritten paper prescription (photos auto-compressed to ≤ 1.5 MB).
          </p>
        </div>
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,application/pdf"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            {uploading ? 'Uploading...' : 'Upload Paper Rx'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-[11px] text-slate-500">Loading uploaded prescriptions...</p>
      ) : items.length === 0 ? (
        <p className="text-[11px] text-slate-500 italic">
          No paper prescriptions uploaded for this patient yet.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {items.map((att) => {
            const isImage = att.mimeType.startsWith('image/');
            return (
              <div
                key={att.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isImage && att.url ? (
                    <img
                      src={att.url}
                      alt={att.fileName}
                      className="h-10 w-10 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="h-10 w-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500 shrink-0">
                      {isImage ? (
                        <ImageIcon className="w-4 h-4" />
                      ) : (
                        <FileText className="w-4 h-4" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{att.fileName}</div>
                    <div className="text-[10px] text-slate-500">
                      {att.createdAt.slice(0, 10)}
                      {att.uploadedBy ? ` · ${att.uploadedBy}` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {att.url && (
                    <button
                      type="button"
                      onClick={() => setPreview(att)}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                      title="View prescription"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(att)}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-red-50 text-slate-400 hover:text-red-600 cursor-pointer"
                    title="Delete prescription"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {preview && preview.url && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">{preview.fileName}</div>
                <div className="text-[11px] text-slate-500">
                  Uploaded {preview.createdAt.slice(0, 10)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center">
              {preview.mimeType.startsWith('image/') ? (
                <img
                  src={preview.url}
                  alt={preview.fileName}
                  className="max-h-[75vh] w-auto rounded-lg object-contain shadow"
                />
              ) : (
                <iframe
                  src={preview.url}
                  title={preview.fileName}
                  className="h-[75vh] w-full rounded-lg border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
