"use client"

import { useMemo } from "react"
import { useSearchParams } from "next/navigation"
import { PrijsherzieningDashboard, type DashboardInitialState, type DashboardSection } from "@/components/PrijsherzieningDashboard"

const SLUG = "prijsherziening-index-i-2021"
const SECTIONS: readonly DashboardSection[] = ["evolutie", "s-waarden", "inflatie-vergelijking"]

function prefixedParam(searchParams: URLSearchParams, key: string): string | null {
  return searchParams.get(`${SLUG}.${key}`) ?? searchParams.get(key)
}

function numberParam(value: string | null): number | null {
  if (value === null || value === "") return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : null
}

export function PrijsherzieningEmbedRouteClient({ section }: { section: string }) {
  const searchParams = useSearchParams()
  const activeSection: DashboardSection = (SECTIONS as readonly string[]).includes(section)
    ? (section as DashboardSection)
    : "evolutie"

  const initial = useMemo<DashboardInitialState>(() => {
    const view = prefixedParam(searchParams, "view") === "table" ? "table" : "chart"
    const list = (key: string, separator: string) =>
      (prefixedParam(searchParams, key) ?? "").split(separator).map((item) => item.trim()).filter(Boolean)
    const start = prefixedParam(searchParams, "start")
    return {
      view,
      components: list("componenten", ","),
      labor: { sizes: list("groottes", "|"), categories: list("categorieen", ",") },
      comparison: {
        view,
        start: start && /^\d{4}-\d{2}$/.test(start) ? start : null,
        laborShare: numberParam(prefixedParam(searchParams, "lonen")),
        materialShare: numberParam(prefixedParam(searchParams, "materialen")),
        category: prefixedParam(searchParams, "categorie"),
        size: prefixedParam(searchParams, "grootte"),
      },
    }
  }, [searchParams])

  return (
    <div className="p-4">
      <PrijsherzieningDashboard section={activeSection} initial={initial} />
    </div>
  )
}
