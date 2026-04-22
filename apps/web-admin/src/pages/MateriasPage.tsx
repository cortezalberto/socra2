import { type ReactNode, useEffect, useRef, useState } from "react"
import { Breadcrumb, type BreadcrumbItem } from "../components/Breadcrumb"
import {
  carrerasApi,
  type Materia,
  type MateriaCreate,
  materiasApi,
  type Plan,
  planesApi,
  universidadesApi,
  HttpError,
} from "../lib/api"

interface PlanContext {
  universidad: string
  carrera: string
  plan: string
}

export function MateriasPage(): ReactNode {
  const [planes, setPlanes] = useState<Plan[]>([])
  const [planId, setPlanId] = useState<string>("")
  const [items, setItems] = useState<Materia[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingPlanes, setLoadingPlanes] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [context, setContext] = useState<Partial<PlanContext>>({})
  const [contextLoading, setContextLoading] = useState(false)
  // Cache plan_id → contexto resuelto. Persistido en ref para sobrevivir
  // re-renders sin disparar efectos.
  const contextCache = useRef<Map<string, PlanContext>>(new Map())

  const loadPlanes = async () => {
    setLoadingPlanes(true)
    setError(null)
    try {
      const res = await planesApi.list({ limit: 200 })
      setPlanes(res.data)
      if (res.data.length > 0 && !planId) {
        setPlanId(res.data[0]?.id ?? "")
      }
    } catch (e) {
      setError(
        e instanceof HttpError ? `${e.status}: ${e.detail || e.title}` : String(e),
      )
    } finally {
      setLoadingPlanes(false)
    }
  }

  const loadMaterias = async (pid: string) => {
    if (!pid) {
      setItems([])
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await materiasApi.list({ plan_id: pid })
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
    void loadPlanes()
  }, [])

  useEffect(() => {
    void loadMaterias(planId)
  }, [planId])

  // Chain fetch: plan → carrera → universidad. No bloquea la lista de materias.
  // Cacheado por plan_id en `contextCache` para evitar refetch al re-seleccionar.
  useEffect(() => {
    if (!planId) {
      setContext({})
      setContextLoading(false)
      return
    }
    const cached = contextCache.current.get(planId)
    if (cached) {
      setContext(cached)
      setContextLoading(false)
      return
    }
    let cancelled = false
    setContextLoading(true)
    setContext({})
    ;(async () => {
      try {
        const plan = await planesApi.get(planId)
        if (cancelled) return
        const carrera = await carrerasApi.get(plan.carrera_id)
        if (cancelled) return
        const universidad = await universidadesApi.get(carrera.universidad_id)
        if (cancelled) return
        const resolved: PlanContext = {
          universidad: universidad.nombre,
          carrera: carrera.nombre,
          plan: `${plan.version} (${plan.año_inicio})`,
        }
        contextCache.current.set(planId, resolved)
        setContext(resolved)
      } catch {
        // Silencioso: no rompemos la página por un breadcrumb. Queda en "?".
        if (!cancelled) setContext({})
      } finally {
        if (!cancelled) setContextLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [planId])

  const planMap = new Map(planes.map((p) => [p.id, p]))
  const selectedPlan = planMap.get(planId)

  const breadcrumbItems: BreadcrumbItem[] = selectedPlan
    ? contextLoading && !context.plan
      ? [{ label: "… cargando contexto" }]
      : [
          { context: "Universidad", label: context.universidad ?? "?" },
          { context: "Carrera", label: context.carrera ?? "?" },
          {
            context: "Plan",
            label:
              context.plan ?? `${selectedPlan.version} (${selectedPlan.año_inicio})`,
          },
        ]
    : []

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold">Materias</h2>
          <p className="text-slate-600 mt-1">
            Asignaturas de un plan de estudios.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(!showForm)}
          disabled={planes.length === 0 || !planId}
          className="rounded-md bg-blue-600 text-white px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
        >
          {showForm ? "Cancelar" : "Nueva materia"}
        </button>
      </header>

      {breadcrumbItems.length > 0 && <Breadcrumb items={breadcrumbItems} />}

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <label className="flex flex-col gap-1 max-w-md">
          <span className="text-xs font-medium text-slate-700">
            Plan de estudios
          </span>
          {loadingPlanes ? (
            <span className="text-sm text-slate-500">Cargando planes…</span>
          ) : planes.length === 0 ? (
            <span className="text-sm text-slate-500">
              No hay planes creados. Primero creá un plan.
            </span>
          ) : (
            <select
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
              className={inputClass}
            >
              {planes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.version} ({p.año_inicio})
                  {p.vigente ? " · vigente" : ""}
                </option>
              ))}
            </select>
          )}
        </label>
      </div>

      {showForm && planId && (
        <MateriaForm
          planId={planId}
          onCreated={async () => {
            setShowForm(false)
            await loadMaterias(planId)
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
        ) : !planId ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            Seleccioná un plan para ver sus materias.
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            No hay materias en este plan.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Código</th>
                <th className="px-4 py-2 font-medium">Nombre</th>
                <th className="px-4 py-2 font-medium">Plan</th>
                <th className="px-4 py-2 font-medium">Horas</th>
                <th className="px-4 py-2 font-medium">Cuatri.</th>
              </tr>
            </thead>
            <tbody>
              {items.map((m) => (
                <tr key={m.id} className="border-b border-slate-100">
                  <td className="px-4 py-2 font-mono text-xs">{m.codigo}</td>
                  <td className="px-4 py-2">{m.nombre}</td>
                  <td className="px-4 py-2 text-slate-600 text-xs">
                    {planMap.get(m.plan_id)?.version ?? m.plan_id}
                  </td>
                  <td className="px-4 py-2">{m.horas_totales} h</td>
                  <td className="px-4 py-2">
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                      {m.cuatrimestre_sugerido}
                    </span>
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

function MateriaForm({
  planId,
  onCreated,
}: {
  planId: string
  onCreated: () => void
}): ReactNode {
  const [form, setForm] = useState<MateriaCreate>({
    plan_id: planId,
    nombre: "",
    codigo: "",
    horas_totales: 96,
    cuatrimestre_sugerido: 1,
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      await materiasApi.create({ ...form, plan_id: planId })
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
      <h3 className="font-medium">Nueva materia</h3>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Código" required>
          <input
            type="text"
            value={form.codigo}
            onChange={(e) => setForm({ ...form, codigo: e.target.value })}
            required
            pattern="[A-Za-z0-9_.-]+"
            className={inputClass}
            placeholder="PROG1"
          />
        </Field>

        <Field label="Nombre" required>
          <input
            type="text"
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            required
            minLength={2}
            className={inputClass}
            placeholder="Programación I"
          />
        </Field>

        <Field label="Horas totales" required>
          <input
            type="number"
            value={form.horas_totales}
            onChange={(e) =>
              setForm({ ...form, horas_totales: Number(e.target.value) })
            }
            min={16}
            max={500}
            required
            className={inputClass}
          />
        </Field>

        <Field label="Cuatrimestre sugerido" required>
          <input
            type="number"
            value={form.cuatrimestre_sugerido}
            onChange={(e) =>
              setForm({
                ...form,
                cuatrimestre_sugerido: Number(e.target.value),
              })
            }
            min={1}
            max={20}
            required
            className={inputClass}
          />
        </Field>

        <Field label="Objetivos">
          <textarea
            value={form.objetivos ?? ""}
            onChange={(e) =>
              setForm({ ...form, objetivos: e.target.value || undefined })
            }
            maxLength={5000}
            rows={3}
            className={inputClass}
            placeholder="Opcional"
          />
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
