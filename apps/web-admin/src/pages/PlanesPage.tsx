import { type ReactNode, useEffect, useState } from "react"
import {
  type Carrera,
  carrerasApi,
  HttpError,
  type Plan,
  type PlanCreate,
  planesApi,
} from "../lib/api"

export function PlanesPage(): ReactNode {
  const [carreras, setCarreras] = useState<Carrera[]>([])
  const [carreraId, setCarreraId] = useState<string>("")
  const [items, setItems] = useState<Plan[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingCarreras, setLoadingCarreras] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const loadCarreras = async () => {
    setLoadingCarreras(true)
    setError(null)
    try {
      const res = await carrerasApi.list({ limit: 200 })
      setCarreras(res.data)
      if (res.data.length > 0 && !carreraId) {
        setCarreraId(res.data[0]?.id ?? "")
      }
    } catch (e) {
      setError(
        e instanceof HttpError ? `${e.status}: ${e.detail || e.title}` : String(e),
      )
    } finally {
      setLoadingCarreras(false)
    }
  }

  const loadPlanes = async (cid: string) => {
    if (!cid) {
      setItems([])
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await planesApi.list({ carrera_id: cid, limit: 200 })
      setItems(res.data)
    } catch (e) {
      setError(
        e instanceof HttpError ? `${e.status}: ${e.detail || e.title}` : String(e),
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadCarreras()
  }, [])

  useEffect(() => {
    void loadPlanes(carreraId)
  }, [carreraId])

  const carreraMap = new Map(carreras.map((c) => [c.id, c]))

  const handleDelete = async (p: Plan) => {
    if (
      !window.confirm(
        `¿Eliminar el plan ${p.version} (${p.año_inicio})? Esta acción es lógica (soft-delete).`,
      )
    ) {
      return
    }
    setDeletingId(p.id)
    setError(null)
    try {
      await planesApi.delete(p.id)
      await loadPlanes(carreraId)
    } catch (e) {
      setError(
        e instanceof HttpError ? `${e.status}: ${e.detail || e.title}` : String(e),
      )
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold">Planes de estudio</h2>
          <p className="text-slate-600 mt-1">
            Versiones de plan vigentes y derogadas por carrera.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(!showForm)}
          disabled={carreras.length === 0 || !carreraId}
          className="rounded-md bg-blue-600 text-white px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
        >
          {showForm ? "Cancelar" : "Crear plan"}
        </button>
      </header>

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <label className="flex flex-col gap-1 max-w-md">
          <span className="text-xs font-medium text-slate-700">Carrera</span>
          {loadingCarreras ? (
            <span className="text-sm text-slate-500">Cargando carreras…</span>
          ) : carreras.length === 0 ? (
            <span className="text-sm text-slate-500">
              No hay carreras creadas. Primero creá una carrera.
            </span>
          ) : (
            <select
              value={carreraId}
              onChange={(e) => setCarreraId(e.target.value)}
              className={inputClass}
            >
              {carreras.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.codigo} · {c.nombre}
                </option>
              ))}
            </select>
          )}
        </label>
      </div>

      {showForm && carreraId && (
        <PlanForm
          carreraId={carreraId}
          onCreated={async () => {
            setShowForm(false)
            await loadPlanes(carreraId)
          }}
        />
      )}

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900">
          {error}
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-500 text-sm">Cargando…</div>
        ) : !carreraId ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            Seleccioná una carrera para ver sus planes.
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            No hay planes en esta carrera.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Versión</th>
                <th className="px-4 py-2 font-medium">Año inicio</th>
                <th className="px-4 py-2 font-medium">Carrera</th>
                <th className="px-4 py-2 font-medium">Ordenanza</th>
                <th className="px-4 py-2 font-medium">Estado</th>
                <th className="px-4 py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-b border-slate-100">
                  <td className="px-4 py-2 font-mono text-xs">{p.version}</td>
                  <td className="px-4 py-2">{p.año_inicio}</td>
                  <td className="px-4 py-2 text-slate-600 text-xs">
                    {carreraMap.get(p.carrera_id)?.nombre ?? p.carrera_id}
                  </td>
                  <td className="px-4 py-2 text-slate-600 text-xs">
                    {p.ordenanza ?? "—"}
                  </td>
                  <td className="px-4 py-2">
                    <span
                      className={
                        p.vigente
                          ? "inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-xs"
                          : "inline-flex items-center rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-xs"
                      }
                    >
                      {p.vigente ? "vigente" : "derogado"}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => handleDelete(p)}
                      disabled={deletingId === p.id}
                      className="text-xs text-red-700 hover:text-red-900 disabled:opacity-50"
                    >
                      {deletingId === p.id ? "Eliminando…" : "Eliminar"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

function PlanForm({
  carreraId,
  onCreated,
}: {
  carreraId: string
  onCreated: () => void
}): ReactNode {
  const currentYear = new Date().getFullYear()
  const [form, setForm] = useState<PlanCreate>({
    carrera_id: carreraId,
    version: "",
    año_inicio: currentYear,
    ordenanza: "",
    vigente: true,
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const payload: PlanCreate = {
        ...form,
        carrera_id: carreraId,
        ordenanza: form.ordenanza?.trim() ? form.ordenanza : undefined,
      }
      await planesApi.create(payload)
      onCreated()
    } catch (e) {
      setError(
        e instanceof HttpError ? `${e.status}: ${e.detail || e.title}` : String(e),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-lg border border-slate-200 bg-white p-6 space-y-4"
    >
      <h3 className="font-medium">Nuevo plan de estudio</h3>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Versión" required>
          <input
            type="text"
            value={form.version}
            onChange={(e) => setForm({ ...form, version: e.target.value })}
            required
            minLength={1}
            maxLength={50}
            className={inputClass}
            placeholder="2024"
          />
        </Field>

        <Field label="Año de inicio" required>
          <input
            type="number"
            value={form.año_inicio}
            onChange={(e) =>
              setForm({ ...form, año_inicio: Number(e.target.value) })
            }
            min={1900}
            max={2100}
            required
            className={inputClass}
          />
        </Field>

        <Field label="Ordenanza">
          <input
            type="text"
            value={form.ordenanza ?? ""}
            onChange={(e) => setForm({ ...form, ordenanza: e.target.value })}
            maxLength={100}
            className={inputClass}
            placeholder="Opcional — Res. CS Nº 12/24"
          />
        </Field>

        <Field label="Vigencia" required>
          <select
            value={form.vigente ? "true" : "false"}
            onChange={(e) =>
              setForm({ ...form, vigente: e.target.value === "true" })
            }
            required
            className={inputClass}
          >
            <option value="true">Vigente</option>
            <option value="false">Derogado</option>
          </select>
        </Field>
      </div>

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-900">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-blue-600 text-white px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
        >
          {submitting ? "Creando..." : "Crear"}
        </button>
      </div>
    </form>
  )
}

const inputClass =
  "w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-600"

function Field({
  label,
  required,
  children,
}: {
  label: string
  required?: boolean
  children: ReactNode
}): ReactNode {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-slate-700">
        {label}
        {required && <span className="text-red-600 ml-0.5">*</span>}
      </span>
      {children}
    </label>
  )
}
