/**
 * Cliente API del web-teacher.
 *
 * F8: usa OIDC real con useAuthenticatedFetch. Todas las funciones toman
 * un TokenGetter como primer parámetro.
 */

export type AppropriationLabel =
  | "delegacion_pasiva"
  | "apropiacion_superficial"
  | "apropiacion_reflexiva"

export interface TrajectoryPoint {
  episode_id: string
  classified_at: string
  appropriation: AppropriationLabel
}

export interface StudentTrajectory {
  student_alias: string
  n_episodes: number
  first_classification: AppropriationLabel | null
  last_classification: AppropriationLabel | null
  max_appropriation_reached: AppropriationLabel | null
  progression_label: "mejorando" | "estable" | "empeorando" | "insuficiente"
  tercile_means: [number, number, number] | null
  points: TrajectoryPoint[]
}

export interface CohortProgression {
  comision_id: string
  n_students: number
  n_students_with_enough_data: number
  mejorando: number
  estable: number
  empeorando: number
  insuficiente: number
  net_progression_ratio: number
  trajectories: StudentTrajectory[]
}

export interface KappaRating {
  episode_id: string
  rater_a: AppropriationLabel
  rater_b: AppropriationLabel
}

export interface KappaResult {
  kappa: number
  n_episodes: number
  observed_agreement: number
  expected_agreement: number
  interpretation: string
  per_class_agreement: Record<string, number>
  confusion_matrix: Record<string, Record<string, number>>
}

export interface ExportJobStatus {
  job_id: string
  status: "pending" | "running" | "succeeded" | "failed"
  comision_id: string
  requested_at: string
  period_days: number
  include_prompts: boolean
  salt_hash: string
  cohort_alias: string
  started_at: string | null
  completed_at: string | null
  error: string | null
}

type TokenGetter = () => Promise<string | null>

async function authHeaders(getToken?: TokenGetter): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (getToken) {
    const token = await getToken()
    if (token) headers.Authorization = `Bearer ${token}`
  }
  return headers
}

async function throwIfNotOk(r: Response): Promise<void> {
  if (r.ok) return
  const raw = await r.text()
  let detail = raw
  try {
    const body = JSON.parse(raw)
    detail = body.detail ?? body.title ?? raw
  } catch { /* not JSON, use raw text */ }
  throw new Error(`${r.status}: ${detail}`)
}

// ── Progression ───────────────────────────────────────────────────────

export async function getCohortProgression(
  comisionId: string,
  getToken?: TokenGetter,
): Promise<CohortProgression> {
  const r = await fetch(
    `/api/v1/analytics/cohort/${comisionId}/progression`,
    { headers: await authHeaders(getToken) },
  )
  await throwIfNotOk(r)
  return r.json()
}

// ── Kappa ─────────────────────────────────────────────────────────────

export async function computeKappa(
  ratings: KappaRating[],
  getToken?: TokenGetter,
): Promise<KappaResult> {
  const r = await fetch("/api/v1/analytics/kappa", {
    method: "POST",
    headers: await authHeaders(getToken),
    body: JSON.stringify({ ratings }),
  })
  await throwIfNotOk(r)
  return r.json()
}

// ── Export dataset ────────────────────────────────────────────────────

export async function requestCohortExport(
  params: {
    comision_id: string
    period_days?: number
    include_prompts?: boolean
    salt: string
    cohort_alias?: string
  },
  getToken?: TokenGetter,
): Promise<{ job_id: string; status: string }> {
  const r = await fetch("/api/v1/analytics/cohort/export", {
    method: "POST",
    headers: await authHeaders(getToken),
    body: JSON.stringify(params),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function getExportStatus(
  jobId: string,
  getToken?: TokenGetter,
): Promise<ExportJobStatus> {
  const r = await fetch(
    `/api/v1/analytics/cohort/export/${jobId}/status`,
    { headers: await authHeaders(getToken) },
  )
  await throwIfNotOk(r)
  return r.json()
}

export async function downloadExport(
  jobId: string,
  getToken?: TokenGetter,
): Promise<unknown> {
  const r = await fetch(
    `/api/v1/analytics/cohort/export/${jobId}/download`,
    { headers: await authHeaders(getToken) },
  )
  if (r.status === 425) throw new Error("Job aún no terminado")
  await throwIfNotOk(r)
  return r.json()
}

// ── Materiales (RAG) ──────────────────────────────────────────────────

export type MaterialTipo = "pdf" | "markdown" | "code_archive" | "video" | "text"
export type MaterialEstado =
  | "uploaded"
  | "extracting"
  | "chunking"
  | "embedding"
  | "indexed"
  | "failed"

export interface Material {
  id: string
  tenant_id: string
  comision_id: string
  tipo: MaterialTipo
  nombre: string
  tamano_bytes: number
  storage_path: string
  estado: MaterialEstado
  chunks_count: number | null
  error_message: string | null
  indexed_at: string | null
  uploaded_by: string
  created_at: string
  meta?: Record<string, unknown>
}

export interface MaterialListResponse {
  items: Material[]
  next_cursor: string | null
}

/**
 * Subida multipart al api-gateway. No usa el flujo de `authHeaders()` con
 * Content-Type JSON — para multipart hay que dejar que el browser arme el
 * boundary solo. El proxy de Vite sigue inyectando los X-* en dev.
 */
async function multipartUpload<T>(
  path: string,
  fields: Record<string, string | Blob>,
  getToken?: TokenGetter,
): Promise<T> {
  const headers = new Headers()
  if (getToken) {
    const token = await getToken()
    if (token) headers.set("Authorization", `Bearer ${token}`)
  }

  const body = new FormData()
  for (const [key, val] of Object.entries(fields)) {
    body.append(key, val)
  }

  const r = await fetch(path, { method: "POST", headers, body })
  await throwIfNotOk(r)
  if (r.status === 204) return undefined as T
  return r.json()
}

export async function listMateriales(
  params: { comision_id: string; cursor?: string; limit?: number },
  getToken?: TokenGetter,
): Promise<MaterialListResponse> {
  const qs = new URLSearchParams({ comision_id: params.comision_id })
  if (params.cursor) qs.set("cursor", params.cursor)
  if (params.limit) qs.set("limit", String(params.limit))
  const r = await fetch(`/api/v1/materiales?${qs.toString()}`, {
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function getMaterial(
  id: string,
  getToken?: TokenGetter,
): Promise<Material> {
  const r = await fetch(`/api/v1/materiales/${id}`, {
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function uploadMaterial(
  comisionId: string,
  file: File,
  getToken?: TokenGetter,
): Promise<Material> {
  return multipartUpload<Material>(
    "/api/v1/materiales",
    { comision_id: comisionId, file },
    getToken,
  )
}

export async function deleteMaterial(
  id: string,
  getToken?: TokenGetter,
): Promise<void> {
  const r = await fetch(`/api/v1/materiales/${id}`, {
    method: "DELETE",
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
}

export const materialesApi = {
  list: listMateriales,
  get: getMaterial,
  upload: uploadMaterial,
  delete: deleteMaterial,
}

// ── Tareas Prácticas (TPs) ────────────────────────────────────────────

export type TareaEstado = "draft" | "published" | "archived"

export interface TareaPractica {
  id: string
  tenant_id: string
  comision_id: string
  codigo: string
  titulo: string
  enunciado: string // markdown
  fecha_inicio: string | null // ISO 8601
  fecha_fin: string | null
  peso: string // decimal serializado como string
  rubrica: Record<string, unknown> | null
  estado: TareaEstado
  version: number
  parent_tarea_id: string | null
  created_by: string
  created_at: string
  updated_at: string
}

export interface TareaPracticaCreate {
  comision_id: string
  codigo: string
  titulo: string
  enunciado: string
  fecha_inicio?: string | null
  fecha_fin?: string | null
  peso?: string
  rubrica?: Record<string, unknown> | null
}

export interface TareaPracticaUpdate {
  codigo?: string
  titulo?: string
  enunciado?: string
  fecha_inicio?: string | null
  fecha_fin?: string | null
  peso?: string
  rubrica?: Record<string, unknown> | null
}

export interface TareaPracticaListResponse {
  items: TareaPractica[]
  next_cursor: string | null
}

export interface TareaPracticaVersionRef {
  id: string
  version: number
  estado: TareaEstado
  titulo: string
  created_at: string
  is_current: boolean
}

export async function listTareasPracticas(
  params: {
    comision_id: string
    estado?: TareaEstado
    cursor?: string
    limit?: number
  },
  getToken?: TokenGetter,
): Promise<TareaPracticaListResponse> {
  const qs = new URLSearchParams({ comision_id: params.comision_id })
  if (params.estado) qs.set("estado", params.estado)
  if (params.cursor) qs.set("cursor", params.cursor)
  if (params.limit) qs.set("limit", String(params.limit))
  const r = await fetch(`/api/v1/tareas-practicas?${qs.toString()}`, {
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function getTareaPractica(
  id: string,
  getToken?: TokenGetter,
): Promise<TareaPractica> {
  const r = await fetch(`/api/v1/tareas-practicas/${id}`, {
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function createTareaPractica(
  body: TareaPracticaCreate,
  getToken?: TokenGetter,
): Promise<TareaPractica> {
  const r = await fetch("/api/v1/tareas-practicas", {
    method: "POST",
    headers: await authHeaders(getToken),
    body: JSON.stringify(body),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function updateTareaPractica(
  id: string,
  patch: TareaPracticaUpdate,
  getToken?: TokenGetter,
): Promise<TareaPractica> {
  const r = await fetch(`/api/v1/tareas-practicas/${id}`, {
    method: "PATCH",
    headers: await authHeaders(getToken),
    body: JSON.stringify(patch),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function deleteTareaPractica(
  id: string,
  getToken?: TokenGetter,
): Promise<void> {
  const r = await fetch(`/api/v1/tareas-practicas/${id}`, {
    method: "DELETE",
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
}

export async function publishTareaPractica(
  id: string,
  getToken?: TokenGetter,
): Promise<TareaPractica> {
  const r = await fetch(`/api/v1/tareas-practicas/${id}/publish`, {
    method: "POST",
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function archiveTareaPractica(
  id: string,
  getToken?: TokenGetter,
): Promise<TareaPractica> {
  const r = await fetch(`/api/v1/tareas-practicas/${id}/archive`, {
    method: "POST",
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function newVersionTareaPractica(
  id: string,
  patch: TareaPracticaUpdate,
  getToken?: TokenGetter,
): Promise<TareaPractica> {
  const r = await fetch(`/api/v1/tareas-practicas/${id}/new-version`, {
    method: "POST",
    headers: await authHeaders(getToken),
    body: JSON.stringify(patch),
  })
  await throwIfNotOk(r)
  return r.json()
}

export async function listVersionsTareaPractica(
  id: string,
  getToken?: TokenGetter,
): Promise<TareaPracticaVersionRef[]> {
  const r = await fetch(`/api/v1/tareas-practicas/${id}/versions`, {
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
  return r.json()
}

export const tareasPracticasApi = {
  list: listTareasPracticas,
  get: getTareaPractica,
  create: createTareaPractica,
  update: updateTareaPractica,
  delete: deleteTareaPractica,
  publish: publishTareaPractica,
  archive: archiveTareaPractica,
  newVersion: newVersionTareaPractica,
  versions: listVersionsTareaPractica,
}

// ── Comisiones ────────────────────────────────────────────────────────

export interface Comision {
  id: string
  tenant_id: string
  materia_id: string
  periodo_id: string
  codigo: string
  cupo_maximo: number
  horario: Record<string, unknown>
  ai_budget_monthly_usd: string
  curso_config_hash: string | null
  created_at: string
  deleted_at: string | null
}

/**
 * Devuelve las comisiones donde el user actual tiene un rol activo
 * (docente, jtp, ayudante…) según `usuarios_comision`. Backend:
 * `GET /api/v1/comisiones/mis`.
 *
 * Respuesta: la API académica usa `{data, meta}`; lo normalizamos al
 * shape `{items, next_cursor}` que ya consumen el resto de los selectors
 * del web-teacher (materiales, TPs).
 */
export async function listMyComisiones(
  getToken?: TokenGetter,
): Promise<{ items: Comision[]; next_cursor: string | null }> {
  const r = await fetch("/api/v1/comisiones/mis", {
    headers: await authHeaders(getToken),
  })
  await throwIfNotOk(r)
  const body = (await r.json()) as {
    data: Comision[]
    meta: { cursor_next: string | null }
  }
  return { items: body.data, next_cursor: body.meta.cursor_next }
}

export const comisionesApi = {
  listMine: listMyComisiones,
}
