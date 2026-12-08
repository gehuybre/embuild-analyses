"use client"

import * as React from "react"
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts"
import { Card, CardHeader, CardTitle, CardContent } from "@embuild/shared/components/ui/card"
import { ExportButtons } from "@embuild/shared/components/shared/ExportButtons"
import { useJsonBundle } from "@embuild/shared/lib/use-json-bundle"
import { getLocalPublicPath } from "@embuild/shared/lib/path-utils"
import { CHART_SERIES_COLORS, CHART_THEME } from "@embuild/shared/lib/chart-theme"
import { LABOR_CATEGORIES, LABOR_SIZES, buildLaborChart, type LaborIndex } from "@/lib/price-revision"

function dateLabel(value: string | number): string {
  return new Date(typeof value === "number" ? value : `${value}T12:00:00`).toLocaleDateString("nl-BE")
}

const chipClass = (active: boolean) =>
  `cursor-pointer rounded-full border px-3 py-1 text-sm transition-colors focus-within:ring-2 focus-within:ring-ring ${active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted"}`

export type LaborChartParams = { sizes?: string[]; categories?: string[] }

export function LaborIndexChart({ initial }: { initial?: LaborChartParams }) {
  const { data, loading, error } = useJsonBundle<{ labor: LaborIndex[] }>({ labor: "/data/labor_indices.json" })
  const [sizes, setSizes] = React.useState(initial?.sizes?.length ? initial.sizes : ["<10 werklieden"])
  const [categories, setCategories] = React.useState(initial?.categories?.length ? initial.categories : ["A"])
  const { series, points } = React.useMemo(
    () => buildLaborChart(data?.labor ?? [], sizes, categories), [data, sizes, categories]
  )
  const toggle = (values: string[], value: string) => values.includes(value)
    ? values.filter(item => item !== value) : [...values, value]

  const exportData = React.useMemo(() => points.map(point => {
    const row: { label: string; value: number; periodCells: string[]; [key: string]: string | number | string[] } = {
      label: dateLabel(point.timestamp), value: 0, periodCells: [dateLabel(point.timestamp)],
    }
    series.forEach(item => { const value = (point as Record<string, string | number | null>)[item.id]; if (typeof value === "number") row[item.label] = value })
    return row
  }), [points, series])

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle><h2 className="text-2xl font-bold">Evolutie S-waarden</h2></CardTitle>
          <ExportButtons
            data={exportData}
            periodHeaders={["Datum"]}
            title="Evolutie S-waarden"
            slug="prijsherziening-index-i-2021"
            sectionId="s-waarden"
            viewType="chart"
            embedParams={{ view: "chart", groottes: sizes.join("|"), categorieen: categories.join(",") }}
            dataSource="FOD Economie - S-waarden (lonen, sociale lasten en verzekeringen)"
            dataSourceUrl="https://economie.fgov.be/nl/themas/ondernemingen/specifieke-sectoren/bouw/prijsherzieningsindexen"
          />
        </div>
      </CardHeader>
      <CardContent className="space-y-3 pb-4">
        <div className="space-y-2">
          <fieldset className="flex flex-wrap items-center gap-2">
            <legend className="sr-only">Aantal werknemers (werklieden)</legend>
            <span className="w-full text-xs font-medium text-muted-foreground sm:w-auto sm:min-w-52" aria-hidden="true">Aantal werknemers (werklieden)</span>
            {LABOR_SIZES.map(size => (
              <label key={size.value} className={chipClass(sizes.includes(size.value))}>
                <input type="checkbox" className="sr-only" checked={sizes.includes(size.value)} onChange={() => setSizes(values => toggle(values, size.value))} />
                {size.label.replace(" werknemers", "")}
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-2">
            <legend className="sr-only">Categorie</legend>
            <span className="w-full text-xs font-medium text-muted-foreground sm:w-auto sm:min-w-52" aria-hidden="true">Categorie</span>
            {LABOR_CATEGORIES.map(category => (
              <label key={category.code} className={chipClass(categories.includes(category.code))} title={category.description}>
                <input type="checkbox" className="sr-only" checked={categories.includes(category.code)} onChange={() => setCategories(values => toggle(values, category.code))} />
                {category.code} (RSZ {category.rsz})
              </label>
            ))}
          </fieldset>
        </div>
        {loading ? <p role="status">S-waarden laden...</p> : error ? (
          <p role="alert" className="text-sm text-destructive">S-waarden konden niet worden geladen: {error}</p>
        ) : series.length === 0 ? (
          <p role="status">Selecteer minstens één werkgeversgrootte en één categorie.</p>
        ) : points.length === 0 ? (
          <p role="status">Geen S-waarden beschikbaar voor deze selectie.</p>
        ) : <>
          <div className="h-[380px] min-w-0" role="img" aria-label={`Evolutie S-waarden: ${series.map(item => item.label).join("; ")}`}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={CHART_THEME.margin}>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.gridStroke} vertical={false} />
                <XAxis dataKey="timestamp" type="number" domain={["dataMin", "dataMax"]} scale="time"
                  tickFormatter={value => new Date(value).toLocaleDateString("nl-BE", { year: "numeric", timeZone: "UTC" })}
                  tickLine={false} axisLine={false} fontSize={CHART_THEME.fontSize} />
                <YAxis tickFormatter={value => Number(value).toLocaleString("nl-BE")} tickLine={false} axisLine={false}
                  fontSize={CHART_THEME.fontSize} width={55} />
                <Tooltip contentStyle={CHART_THEME.tooltip} labelFormatter={value => dateLabel(Number(value))}
                  formatter={(value, name) => [typeof value === "number" ? value.toLocaleString("nl-BE", { minimumFractionDigits: 3 }) : "Niet beschikbaar", name]} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                {series.map(item => (
                  <Line key={item.id} dataKey={item.id} name={item.label} type="stepAfter" dot={false} connectNulls={false}
                    stroke={CHART_SERIES_COLORS[item.colorIndex % CHART_SERIES_COLORS.length]}
                    strokeDasharray={[undefined, "6 3", "2 3"][Math.floor(item.colorIndex / CHART_SERIES_COLORS.length)]}
                    strokeWidth={2} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">S-waarden en PDF-bronnen bekijken</summary>
            <div className="mt-3 max-h-96 overflow-auto">
              <table className="w-full text-left text-sm">
                <thead><tr><th scope="col" className="p-2">Reeks</th><th scope="col" className="p-2">Geldig vanaf (S)</th><th scope="col" className="p-2">Waarde (€)</th><th scope="col" className="p-2">Bron</th></tr></thead>
                <tbody>{series.flatMap(item => [...item.rows].sort((a, b) => (b.initial_effective_date ?? "").localeCompare(a.initial_effective_date ?? "")).map(row => (
                  <tr key={`${item.id}-${row.effective_date}`} className="border-t">
                    <th scope="row" className="p-2 font-normal">{item.label}</th>
                    <td className="p-2 whitespace-nowrap">{dateLabel(row.initial_effective_date ?? row.effective_date)}</td>
                    <td className="p-2">{row.value.toLocaleString("nl-BE", { minimumFractionDigits: 3 })}</td>
                    <td className="p-2">{row.source_pdf && row.source_page ? (
                      <a className="underline" href={`${getLocalPublicPath(row.source_pdf)}#page=${row.source_page}`} target="_blank" rel="noopener noreferrer">{row.circular}, p. {row.source_page}</a>
                    ) : row.circular}</td>
                  </tr>
                )))}</tbody>
              </table>
            </div>
          </details>
        </>}
      </CardContent>
    </Card>
  )
}
