import type { DocumentStatus } from "@/types/document";

export interface DocumentStatusResponse {
  id: string;
  status: DocumentStatus;
  pageCount: number;
  errorMessage: string | null;
}

// The same document can be rendered by several cards at once (overview,
// documents tab) plus the upload dialog. Share one request per document and
// reuse its result briefly so they don't each hit the status route.
const CACHE_MS = 1500;
const inFlight = new Map<string, Promise<DocumentStatusResponse | null>>();
const recent = new Map<string, { at: number; value: DocumentStatusResponse | null }>();

export function fetchDocumentStatus(
  documentId: string
): Promise<DocumentStatusResponse | null> {
  const cached = recent.get(documentId);
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return Promise.resolve(cached.value);
  }

  const pending = inFlight.get(documentId);
  if (pending) return pending;

  const request = fetch(`/api/documents/${documentId}/status`)
    .then(async (res) => (res.ok ? ((await res.json()) as DocumentStatusResponse) : null))
    .catch(() => null)
    .then((value) => {
      recent.set(documentId, { at: Date.now(), value });
      return value;
    })
    .finally(() => inFlight.delete(documentId));

  inFlight.set(documentId, request);
  return request;
}
