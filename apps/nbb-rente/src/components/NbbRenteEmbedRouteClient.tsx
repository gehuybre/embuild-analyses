"use client"

import { useMemo } from "react"
import { useSearchParams } from "next/navigation"
import { NbbRenteEmbed } from "@/components/NbbRenteEmbed"

const SLUG = "nbb-rente"
const SECTIONS = [
  "hypothecaire-rente",
  "inflatieprognoses",
  "reele-waarde",
  "inflatie-cpi-per-prognose",
  "inflatie-reele-koopkracht",
  "inflatie-reele-waarde-dec-2027",
] as const

type Section = (typeof SECTIONS)[number]

function prefixedParam(searchParams: URLSearchParams, key: string): string | null {
  return searchParams.get(`${SLUG}.${key}`) ?? searchParams.get(key)
}

function parseSection(value: string): Section {
  return (SECTIONS as readonly string[]).includes(value)
    ? (value as Section)
    : "hypothecaire-rente"
}

export function NbbRenteEmbedRouteClient({ section }: { section: string }) {
  const searchParams = useSearchParams()

  const viewType = useMemo(() => {
    const view = prefixedParam(searchParams, "view")
    return view === "table" ? "table" : "chart"
  }, [searchParams])

  const startYear = useMemo(() => {
    const value = Number(prefixedParam(searchParams, "startjaar"))
    return Number.isInteger(value) && value > 0 ? value : null
  }, [searchParams])

  return (
    <NbbRenteEmbed
      startYear={startYear}
      section={parseSection(section)}
      viewType={viewType as "chart" | "table"}
    />
  )
}
