import { type ReactNode, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Breadcrumb, type BreadcrumbItem } from "../components/Breadcrumb"
import {
  type Comision,
  type ComisionCreate,
  comisionesApi,
  HttpError,
  type Materia,
  materiasApi,
  type Periodo,
  type PeriodoCreate,
  periodosApi,
} from "../lib/api"

const PAGE_LIMIT = 50

export function ComisionesPage(): ReactNode {
  const [materiaId, setMateriaId] = useState<string>("")
  const [periodoId, setPeriodoId] = useState<string>("")
  const [cursor, setCursor] = useState<string | undefined>(undefined)
  const [showForm, setShowForm] = useState(false)
  const [showPeriodoForm, setShowPeriodoForm] = useState(false)

  const queryClient = useQueryClient()

  const materiasQuery = useQuery({
    queryKey: ["materias", { limit: 200 }],
    queryFn: () => materiasApi.list({ limit: 200 }),
  })

  const periodosQuery = useQuery({
    queryKey: ["periodos", { limit: 200 }],
    queryFn: () => periodosApi.list({ limit: 200 }),
  })

  const comisionesQuery = useQuery({
    queryKey: [
      "comisiones",
      { materia_id: materiaId, periodo_id: periodoId, cursor, limit: PAGE_LIMIT },
    ],
    queryFn: () =>
      comisionesApi.list({
        materia_id: materiaId,
        periodo_id: periodoId || undefined,
        cursor,
        limit: PAGE_LIMIT,
      }),
    enabled: !!materiaId,
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => comisionesApi.delete(id),
    onMutate: async (id: string) => {
      const key = [
        "comisiones",
        { materia_id: materiaId, periodo_id: periodoId, cursor, limit: PAGE_LIMIT },
      ] as const
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<{
        data: Comision[]
        meta: { cursor_next: string | null; total: number | null }
      }>(key)
      if (previous) {
        queryClient.setQueryData(key, {
          ...previous,
          data: previous.data.filter((c) => c.id !== id),
        })
      }
      return { previous, key }
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(ctx.key, ctx.previous)
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["comisiones"] })
    },
  })

  const materias: Materia[] = materiasQuery.data?.data ?? []
  const periodos: Periodo[] = periodosQuery.data?.data ?? []
  const items: Comision[] = comisionesQuery.data?.data ?? []
  const cursorNext = comisionesQuery.data?.meta.cursor_next ?? null

  const materiaMap = new Map(materias.map((m) => [m.id, m]))
  const periodoMap = new Map(periodos.map((p) => [p.id, p]))

  const queryError =
    materiasQuery.error || periodosQuery.error || comisionesQuery.error
  const errorMsg = queryError
    ? queryError instanceof HttpError
      ? `${queryError.status}: ${queryError.detail || queryError.title}`
      : String(queryError)
    : null

  const loading =
    materiasQuery.isLoading ||
    periodosQuery.isLoading ||
    (comisionesQuery.isFetching && !!materiaId)

  const selectedMateria = materiaMap.get(materiaId)
  const selectedPeriodo = periodoMap.get(periodoId)
  const breadcrumbItems: BreadcrumbItem[] = []
  if (selectedMateria) {
    breadcrumbItems.push({
      context: "Materia",
      label: `${selectedMateria.codigo} · ${selectedMateria.nombre}`,
    })
  }
  if (selectedPeriodo) {
    breadcrumbItems.push({
      context: "Período",
      label: selectedPeriodo.codigo,
    })
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold">Comisiones</h2>
          <p className="text-slate-600 mt-1">
            Comisiones de cursada por materia y periodo del tenant actual.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setShowPeriodoForm(!showPeriodoForm)}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
          >
            {showPeriodoForm ? "Cancelar periodo" : "Nuevo periodo"}
          </button>
          <button
            type="button"
            onClick={() => setShowForm(!showForm)}
            disabled={
              materias.length === 0 || periodos.length === 0 || !materiaId
            }
            className="rounded-md bg-blue-600 text-white px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
          >
            {showForm ? "Cancelar" : "Nueva comisión"}
          </button>
        </div>
      </header>

      {breadcrumbItems.length > 0 && <Breadcrumb items={breadcrumbItems} />}

      <div className="rounded-lg border border-slate-200 bg-white p-4 grid grid-cols-2 gap-4">
        <Field label="Materia" required>
          <select
            value={materiaId}
            onChange={(e) => {
              setMateriaId(e.target.value)
              setCursor(undefined)
            }}
            className={inputClass}
          >
            <option value="">— Seleccioná una materia —</option>
            {materias.map((m) => (
              <option key={m.id} value={m.id}>
                {m.codigo} · {m.nombre}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Periodo (opcional)">
          <select
            value={periodoId}
            onChange={(e) => {
              setPeriodoId(e.target.value)
              setCursor(undefined)
            }}
            className={inputClass}
          >
            <option value="">— Todos los periodos —</option>
            {periodos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.codigo} · {p.nombre}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {showPeriodoForm && (
        <PeriodoForm
          onCreated={async () => {
            setShowPeriodoForm(false)
            await queryClient.invalidateQueries({ queryKey: ["periodos"] })
          }}
        />
      )}

      {showForm && materiaId && (
        <ComisionForm
          materiaId={materiaId}
          periodos={periodos}
          defaultPeriodoId={periodoId || periodos[0]?.id || ""}
          onCreated={async () => {
            setShowForm(false)
            await queryClient.invalidateQueries({ queryKey: ["comisiones"] })
          }}
        />
      )}

      {errorMsg && (
        <div className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900">
          {errorMsg}
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        {!materiaId ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            Seleccioná una materia para ver sus comisiones.
            {materias.length === 0 && " Primero creá una materia."}
          </div>
        ) : loading ? (
          <div className="p-8 text-center text-slate-500 text-sm">Cargando…</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            No hay comisiones para esta materia
            {periodoId ? " en el periodo seleccionado" : ""}.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Código</th>
                <th className="px-4 py-2 font-medium">Materia</th>
                <th className="px-4 py-2 font-medium">Periodo</th>
                <th className="px-4 py-2 font-medium">Cupo</th>
                <th className="px-4 py-2 font-medium">Budget AI (USD/mes)</th>
                <th className="px-4 py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id} className="border-b border-slate-100">
                  <td className="px-4 py-2 font-mono text-xs">{c.codigo}</td>
                  <td className="px-4 py-2 text-slate-600 text-xs">
                    {materiaMap.get(c.materia_id)?.nombre ?? c.materia_id}
                  </td>
                  <td className="px-4 py-2 text-slate-600 text-xs">
                    {periodoMap.get(c.periodo_id)?.codigo ?? c.periodo_id}
                  </td>
                  <td className="px-4 py-2">{c.cupo_maximo}</td>
                  <td className="px-4 py-2">{c.ai_budget_monthly_usd}</td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `¿Eliminar la comisión ${c.codigo}? Esta acción es lógica (soft-delete).`,
                          )
                        ) {
                          deleteMutation.mutate(c.id)
                        }
                      }}
                      disabled={deleteMutation.isPending}
                      className="text-xs text-red-700 hover:text-red-900 disabled:opacity-50"
                    >
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {materiaId && (cursor || cursorNext) && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs">
            <button
              type="button"
              onClick={() => setCursor(undefined)}
              disabled={!cursor}
              className="rounded-md border border-slate-300 bg-white px-3 py-1 hover:bg-slate-100 disabled:opacity-50"
            >
              Inicio
            </button>
            <button
              type="button"
              onClick={() => {
                if (cursorNext) setCursor(cursorNext)
              }}
              disabled={!cursorNext}
              className="rounded-md border border-slate-300 bg-white px-3 py-1 hover:bg-slate-100 disabled:opacity-50"
            >
              Siguiente
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function ComisionForm({
  materiaId,
  periodos,
  defaultPeriodoId,
  onCreated,
}: {
  materiaId: string
  periodos: Periodo[]
  defaultPeriodoId: string
  onCreated: () => void
}): ReactNode {
  const [form, setForm] = useState<ComisionCreate>({
    materia_id: materiaId,
    periodo_id: defaultPeriodoId,
    codigo: "",
    cupo_maximo: 50,
    horario: {},
    ai_budget_monthly_usd: "100.00",
  })
  const [error, setError] = useState<string | null>(null)
  const queryClient = useQueryClient()

  const createMutation = useMutation({
    mutationFn: (data: ComisionCreate) => comisionesApi.create(data),
    onMutate: async (data) => {
      const optimistic: Comision = {
        id: `temp-${Date.now()}`,
        tenant_id: "",
        materia_id: data.materia_id,
        periodo_id: data.periodo_id,
        codigo: data.codigo,
        cupo_maximo: data.cupo_maximo ?? 50,
        horario: data.horario ?? {},
        ai_budget_monthly_usd: String(data.ai_budget_monthly_usd ?? "100.00"),
        curso_config_hash: null,
        created_at: new Date().toISOString(),
        deleted_at: null,
      }
      const queries = queryClient.getQueriesData<{
        data: Comision[]
        meta: { cursor_next: string | null; total: number | null }
      }>({ queryKey: ["comisiones"] })
      const snapshots = queries.map(([key, value]) => ({ key, value }))
      for (const { key, value } of snapshots) {
        if (value) {
          queryClient.setQueryData(key, {
            ...value,
            data: [optimistic, ...value.data],
          })
        }
      }
      return { snapshots }
    },
    onError: (err, _data, ctx) => {
      if (ctx?.snapshots) {
        for (const { key, value } of ctx.snapshots) {
          queryClient.setQueryData(key, value)
        }
      }
      setError(
        err instanceof HttpError
          ? `${err.status}: ${err.detail || err.title}`
          : String(err),
      )
    },
    onSuccess: () => {
      onCreated()
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["comisiones"] })
    },
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    createMutation.mutate(form)
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-lg border border-slate-200 bg-white p-6 space-y-4"
    >
      <h3 className="font-medium">Nueva comisión</h3>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Periodo" required>
          <select
            value={form.periodo_id}
            onChange={(e) => setForm({ ...form, periodo_id: e.target.value })}
            required
            className={inputClass}
          >
            {periodos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.codigo} · {p.nombre}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Código" required>
          <input
            type="text"
            value={form.codigo}
            onChange={(e) => setForm({ ...form, codigo: e.target.value })}
            required
            minLength={1}
            maxLength={50}
            className={inputClass}
            placeholder="C1"
          />
        </Field>

        <Field label="Cupo máximo" required>
          <input
            type="number"
            value={form.cupo_maximo}
            onChange={(e) =>
              setForm({ ...form, cupo_maximo: Number(e.target.value) })
            }
            min={1}
            max={500}
            required
            className={inputClass}
          />
        </Field>

        <Field label="Budget AI mensual (USD)" required>
          <input
            type="number"
            step="0.01"
            value={form.ai_budget_monthly_usd as string | number}
            onChange={(e) =>
              setForm({ ...form, ai_budget_monthly_usd: e.target.value })
            }
            min={0}
            max={10000}
            required
            className={inputClass}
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
          disabled={createMutation.isPending}
          className="rounded-md bg-blue-600 text-white px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
        >
          {createMutation.isPending ? "Creando..." : "Crear"}
        </button>
      </div>
    </form>
  )
}

function PeriodoForm({ onCreated }: { onCreated: () => void }): ReactNode {
  const today = new Date().toISOString().slice(0, 10)
  const inSixMonths = new Date(Date.now() + 1000 * 60 * 60 * 24 * 180)
    .toISOString()
    .slice(0, 10)

  const [form, setForm] = useState<PeriodoCreate>({
    codigo: "",
    nombre: "",
    fecha_inicio: today,
    fecha_fin: inSixMonths,
    estado: "abierto",
  })
  const [error, setError] = useState<string | null>(null)

  const createMutation = useMutation({
    mutationFn: (data: PeriodoCreate) => periodosApi.create(data),
    onError: (err) => {
      setError(
        err instanceof HttpError
          ? `${err.status}: ${err.detail || err.title}`
          : String(err),
      )
    },
    onSuccess: () => {
      onCreated()
    },
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    createMutation.mutate(form)
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-lg border border-slate-200 bg-white p-6 space-y-4"
    >
      <h3 className="font-medium">Nuevo periodo académico</h3>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Código" required>
          <input
            type="text"
            value={form.codigo}
            onChange={(e) => setForm({ ...form, codigo: e.target.value })}
            required
            minLength={4}
            maxLength={20}
            className={inputClass}
            placeholder="2026-S1"
          />
        </Field>

        <Field label="Nombre" required>
          <input
            type="text"
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            required
            minLength={2}
            maxLength={100}
            className={inputClass}
            placeholder="Primer semestre 2026"
          />
        </Field>

        <Field label="Fecha inicio" required>
          <input
            type="date"
            value={form.fecha_inicio}
            onChange={(e) => setForm({ ...form, fecha_inicio: e.target.value })}
            required
            className={inputClass}
          />
        </Field>

        <Field label="Fecha fin" required>
          <input
            type="date"
            value={form.fecha_fin}
            onChange={(e) => setForm({ ...form, fecha_fin: e.target.value })}
            required
            className={inputClass}
          />
        </Field>

        <Field label="Estado" required>
          <select
            value={form.estado}
            onChange={(e) =>
              setForm({
                ...form,
                estado: e.target.value as PeriodoCreate["estado"],
              })
            }
            required
            className={inputClass}
          >
            <option value="abierto">Abierto</option>
            <option value="cerrado">Cerrado</option>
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
          disabled={createMutation.isPending}
          className="rounded-md bg-blue-600 text-white px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
        >
          {createMutation.isPending ? "Creando..." : "Crear periodo"}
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
