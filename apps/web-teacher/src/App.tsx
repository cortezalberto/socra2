import { useCallback, useState } from "react"
import { ComisionSelector } from "./components/ComisionSelector"
import { ExportView } from "./views/ExportView"
import { KappaRatingView } from "./views/KappaRatingView"
import { MaterialesView } from "./views/MaterialesView"
import { ProgressionView } from "./views/ProgressionView"
import { TareasPracticasView } from "./views/TareasPracticasView"

type View = "progression" | "kappa" | "tareas-practicas" | "materiales" | "export"

// fallback for dev mode; production gets selection from real list.
// Si el localStorage está vacío Y el user no tiene ninguna comisión
// asignada todavía (caso de primera corrida dev sin Keycloak realm
// onboardeado), usamos este UUID. El selector real lo sobreescribe
// apenas el backend devuelve `usuarios_comision` con datos.
export const DEMO_COMISION_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"

// Episodios de demo para la vista Kappa. En prod, vienen de un endpoint
// GET /api/v1/analytics/cohort/{id}/episodes?needs_human_rating=true
const DEMO_EPISODES = [
  {
    episode_id: "ep_demo_1",
    classifier_label: "apropiacion_reflexiva" as const,
    summary:
      "Estudiante pregunta por qué su solución tiene complejidad O(n²) y propone alternativas con hash map antes de pedir código.",
  },
  {
    episode_id: "ep_demo_2",
    classifier_label: "delegacion_pasiva" as const,
    summary:
      '"Dame la solución del ejercicio 3 del TP" — tres prompts consecutivos pidiendo código directo, copia-pega sin preguntar.',
  },
  {
    episode_id: "ep_demo_3",
    classifier_label: "apropiacion_superficial" as const,
    summary:
      'Pregunta conceptos sueltos ("¿qué es recursión?"), recibe respuestas, ejecuta código sin probar alternativas ni validar edge cases.',
  },
]

export default function App() {
  const [view, setView] = useState<View>("progression")
  const [selectedComisionId, setSelectedComisionId] = useState<string | null>(null)

  // Placeholder de auth — cuando integremos keycloak-js, acá usamos useAuth()
  const getToken = useCallback(async (): Promise<string | null> => {
    return "dev-token"
  }, [])

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-50">
      <Header
        currentView={view}
        onViewChange={setView}
        selectedComisionId={selectedComisionId}
        onComisionChange={setSelectedComisionId}
      />
      <main>
        {selectedComisionId === null ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="max-w-md text-center">
              <p className="text-base text-slate-600 dark:text-slate-400">
                Seleccioná una comisión arriba para empezar.
              </p>
            </div>
          </div>
        ) : (
          <>
            {view === "progression" && (
              <ProgressionView comisionId={selectedComisionId} getToken={getToken} />
            )}
            {view === "kappa" && (
              <KappaRatingView getToken={getToken} episodes={DEMO_EPISODES} />
            )}
            {view === "tareas-practicas" && (
              <TareasPracticasView
                comisionId={selectedComisionId}
                getToken={getToken}
              />
            )}
            {view === "materiales" && (
              <MaterialesView comisionId={selectedComisionId} getToken={getToken} />
            )}
            {view === "export" && (
              <ExportView
                getToken={getToken}
                comisionIdDefault={selectedComisionId}
              />
            )}
          </>
        )}
      </main>
    </div>
  )
}

function Header({
  currentView,
  onViewChange,
  selectedComisionId,
  onComisionChange,
}: {
  currentView: View
  onViewChange: (v: View) => void
  selectedComisionId: string | null
  onComisionChange: (id: string) => void
}) {
  const tabs: Array<{ id: View; label: string; description: string }> = [
    {
      id: "tareas-practicas",
      label: "Trabajos Prácticos",
      description: "Gestionar TPs y rúbricas",
    },
    { id: "materiales", label: "Materiales", description: "Subir material para el RAG" },
    { id: "progression", label: "Progresión", description: "Trayectorias N4" },
    { id: "kappa", label: "Inter-rater", description: "Validar clasificador (Kappa)" },
    { id: "export", label: "Exportar", description: "Dataset académico" },
  ]

  return (
    <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      <div className="px-6 py-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Plataforma — Docente</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Análisis empírico · Kappa · Exportación de datasets
          </p>
        </div>
        <ComisionSelector
          value={selectedComisionId}
          onChange={onComisionChange}
        />
      </div>
      <nav className="px-6 border-t border-slate-100 dark:border-slate-800 flex gap-1">
        {tabs.map((tab) => {
          const active = currentView === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onViewChange(tab.id)}
              className={`px-4 py-3 text-sm border-b-2 transition ${
                active
                  ? "border-blue-600 text-blue-600 font-medium"
                  : "border-transparent text-slate-600 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
              title={tab.description}
            >
              {tab.label}
            </button>
          )
        })}
      </nav>
    </header>
  )
}
