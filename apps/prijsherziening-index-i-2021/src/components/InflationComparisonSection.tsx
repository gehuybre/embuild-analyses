"use client"

import * as React from "react"
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@embuild/shared/components/ui/card"
import { ExportButtons } from "@embuild/shared/components/shared/ExportButtons"
import { CHART_SERIES_COLORS, CHART_THEME } from "@embuild/shared/lib/chart-theme"
import { useJsonBundle } from "@embuild/shared/lib/use-json-bundle"
import {
  LABOR_CATEGORIES, LABOR_REGIME, LABOR_SIZES, calculateRevision, findLaborIndex, liveMaterialSeries,
  matchesLaborSize, previousMaterialMonth, type LaborIndex, type MaterialIndex,
} from "@/lib/price-revision"

type CpiMonthly = {
  source: string
  sourceUrl: string
  baseYear: number
  lastActualMonth: string
  forecastLabel: string
  points: Array<{ period: string; value: number; forecast: boolean }>
}

export type InflationComparisonParams = {
  start?: string | null
  laborShare?: number | null
  materialShare?: number | null
  category?: string | null
  size?: string | null
  view?: "chart" | "table"
}

const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"]
const DEFAULT_START = "2022-01"
const selectClass = "h-9 rounded-md border bg-background px-3 text-sm"

function monthLabel(period: string): string {
  return `${MONTHS[Number(period.slice(5)) - 1]} ${period.slice(0, 4)}`
}

function fmt(value: number, digits = 1): string {
  return value.toLocaleString("nl-BE", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function signed(value: number, digits = 1): string {
  return `${value >= 0 ? "+" : ""}${fmt(value, digits)}`
}

export function InflationComparisonSection({
  monthlyData, initial = {},
}: { monthlyData: MaterialIndex[]; initial?: InflationComparisonParams }) {
  const { data, loading, error } = useJsonBundle<{ labor: LaborIndex[]; cpi: CpiMonthly }>({
    labor: "/data/labor_indices.json",
    cpi: "/data/cpi_monthly.json",
  })
  const [start, setStart] = React.useState(initial.start ?? DEFAULT_START)
  const [laborShare, setLaborShare] = React.useState(initial.laborShare ?? 40)
  const [materialShare, setMaterialShare] = React.useState(initial.materialShare ?? 40)
  const [category, setCategory] = React.useState(initial.category ?? "D")
  const [size, setSize] = React.useState(initial.size ?? LABOR_SIZES[0].value)
  const [view, setView] = React.useState<"chart" | "table">(initial.view ?? "chart")

  const materials = React.useMemo(
    () => liveMaterialSeries(monthlyData).find(series => series.id === "Index I-2021"), [monthlyData])
  const laborRows = React.useMemo(
    () => (data?.labor ?? []).filter(row => row.regime === LABOR_REGIME && matchesLaborSize(row, size) && row.category === category),
    [data, size, category])
  const cpi = React.useMemo(() => new Map((data?.cpi.points ?? []).map(point => [point.period, point])), [data])

  // Months for which the revision can be calculated: the I-2021 reference month (previous month) must be published.
  const startOptions = React.useMemo(() => {
    const last = materials?.observations.at(-1)?.date.slice(0, 7)
    if (!last) return []
    const months = materials!.observations.map(item => item.date.slice(0, 7)).filter(period => period >= "2020-11" && period <= last)
    return months.map(period => { // revision date = first day of the month after the reference month
      const [year, month] = [Number(period.slice(0, 4)), Number(period.slice(5))]
      return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`
    })
  }, [materials])

  const rows = React.useMemo(() => {
    if (!materials || !laborRows.length || !startOptions.includes(start)) return []
    const initialDate = `${start}-01`
    const initialMonth = previousMaterialMonth(initialDate)
    const S = findLaborIndex(laborRows, initialDate, true)
    const I0 = materials.observations.find(item => item.date === initialMonth)
    const cpi0 = cpi.get(initialMonth.slice(0, 7))
    if (!S || !I0 || !cpi0) return []
    const out: Array<{ period: string; label: string; revision: number; inflation: number; gap: number; forecast: boolean }> = []
    for (const period of startOptions.filter(item => item >= start)) {
      const date = `${period}-01`
      const month = previousMaterialMonth(date)
      const s = findLaborIndex(laborRows, date, false)
      const I = materials.observations.find(item => item.date === month)
      const price = cpi.get(month.slice(0, 7))
      if (!s || !I || !price) continue
      const result = calculateRevision({
        price: 100, laborShare: laborShare / 100, materialShare: materialShare / 100,
        initialLabor: S.value, revisionLabor: s.value,
        materials: [{ id: materials.id, label: materials.label, weight: 1, initial: I0.value, revision: I.value }],
      })
      if (!result.ok) return []
      const revision = 100 * result.factor
      const inflation = 100 * price.value / cpi0.value
      out.push({ period, label: monthLabel(period), revision, inflation, gap: revision - inflation, forecast: price.forecast })
    }
    return out
  }, [materials, laborRows, startOptions, start, laborShare, materialShare, cpi])

  // Per calendar year: a contract starting in January, revised 12 months later (or at the latest available month).
  // Independent of the chosen start month, so the yearly comparison is not driven by the entry point.
  const yearly = React.useMemo(() => {
    if (!materials || !laborRows.length || !startOptions.length) return []
    const lastPeriod = startOptions.at(-1)!
    const out: Array<{ year: string; revision: number; inflation: number; gap: number; end: string; partial: boolean; forecast: boolean }> = []
    for (let year = 2021; year <= Number(lastPeriod.slice(0, 4)); year++) {
      const from = `${year}-01`
      if (!startOptions.includes(from)) continue
      const wanted = `${year + 1}-01`
      const to = startOptions.includes(wanted) ? wanted : lastPeriod
      if (to <= from) continue
      const initialMonth = previousMaterialMonth(`${from}-01`)
      const endMonth = previousMaterialMonth(`${to}-01`)
      const S = findLaborIndex(laborRows, `${from}-01`, true)
      const s = findLaborIndex(laborRows, `${to}-01`, false)
      const I0 = materials.observations.find(item => item.date === initialMonth)
      const I = materials.observations.find(item => item.date === endMonth)
      const cpi0 = cpi.get(initialMonth.slice(0, 7))
      const price = cpi.get(endMonth.slice(0, 7))
      if (!S || !s || !I0 || !I || !cpi0 || !price) continue
      const result = calculateRevision({
        price: 100, laborShare: laborShare / 100, materialShare: materialShare / 100,
        initialLabor: S.value, revisionLabor: s.value,
        materials: [{ id: materials.id, label: materials.label, weight: 1, initial: I0.value, revision: I.value }],
      })
      if (!result.ok) continue
      const revision = 100 * result.factor - 100
      const inflation = 100 * price.value / cpi0.value - 100
      out.push({ year: String(year), revision, inflation, gap: revision - inflation, end: to, partial: to !== wanted, forecast: price.forecast })
    }
    return out
  }, [materials, laborRows, startOptions, laborShare, materialShare, cpi])

  const latest = rows.at(-1)
  const invalidShares = laborShare + materialShare > 100
  const exportData = rows.map(row => ({
    label: row.label, value: Number(row.revision.toFixed(2)), periodCells: [row.label],
    "Prijsherziening (index, start = 100)": Number(row.revision.toFixed(2)),
    "Inflatie (index, start = 100)": Number(row.inflation.toFixed(2)),
    "Verschil (procentpunt)": Number(row.gap.toFixed(2)),
  }))
  const embedParams = {
    view, start, lonen: laborShare, materialen: materialShare, categorie: category, grootte: size,
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">Prijsherziening versus inflatie</h2>
        <ExportButtons
            data={exportData}
            periodHeaders={["Herzieningsmaand"]}
            title="Prijsherziening versus inflatie"
            slug="prijsherziening-index-i-2021"
            sectionId="inflatie-vergelijking"
            viewType={view}
            dataSource={`FOD Economie (I-2021, S/s); ${data?.cpi.source ?? "Statbel"}`}
            dataSourceUrl="https://economie.fgov.be/nl/themas/ondernemingen/specifieke-sectoren/bouw/prijsherzieningsindexen"
            embedParams={embedParams}
          />
      </div>
      <p className="text-sm text-muted-foreground">
        Wat levert de prijsherziening volgens de standaardcalculator op ten opzichte van de algemene inflatie (consumptieprijsindex)?
        Beide reeksen starten op 100 in de gekozen startmaand. De prijsherziening volgt de formule P = P₀ × (a × s/S + b × i/I + c) met
        de standaardindex I-2021; de inflatie is de evolutie van de consumptieprijsindex van Statbel, dezelfde reeks als in de analyse{" "}
        <a className="underline underline-offset-2" href="https://analyses-u.pages.dev/analyses/nbb-rente/" target="_blank" rel="noopener noreferrer">NBB-rente</a>.
        Voor materialen en inflatie wordt telkens de voorgaande maand gebruikt, zoals in de calculator.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm font-medium">Startmaand (contractdatum)
          <select className={`${selectClass} block`} value={start} onChange={event => setStart(event.target.value)}>
            {startOptions.slice(0, -1).map(period => <option key={period} value={period}>{monthLabel(period)}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">Aandeel lonen (%)
          <input type="number" min={0} max={100} step={5} className={`${selectClass} block w-28`} value={laborShare}
            onChange={event => setLaborShare(Number(event.target.value))} />
        </label>
        <label className="space-y-1 text-sm font-medium">Aandeel materialen (%)
          <input type="number" min={0} max={100} step={5} className={`${selectClass} block w-28`} value={materialShare}
            onChange={event => setMaterialShare(Number(event.target.value))} />
        </label>
        <label className="space-y-1 text-sm font-medium">Categorie
          <select className={`${selectClass} block`} value={category} onChange={event => setCategory(event.target.value)}>
            {LABOR_CATEGORIES.map(item => <option key={item.code} value={item.code}>Categorie {item.code}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">Werknemers
          <select className={`${selectClass} block`} value={size} onChange={event => setSize(event.target.value)}>
            {LABOR_SIZES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <p className="pb-2 text-sm text-muted-foreground">Vast deel: {fmt(Math.max(0, 100 - laborShare - materialShare), 0)}%</p>
      </div>

      {loading ? <p role="status">Gegevens laden...</p> : error ? (
        <p role="alert" className="text-sm text-destructive">Gegevens konden niet worden geladen: {error}</p>
      ) : invalidShares ? (
        <p role="alert" className="text-sm text-destructive">De aandelen lonen en materialen mogen samen niet meer dan 100% zijn.</p>
      ) : !latest ? (
        <p role="status" className="text-sm">Voor deze selectie zijn geen waarden beschikbaar.</p>
      ) : <>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Card><CardContent className="pt-4">
            <div className="text-sm text-muted-foreground">Prijsherziening sinds {monthLabel(start)}</div>
            <div className="text-2xl font-bold">{signed(latest.revision - 100)}%</div>
          </CardContent></Card>
          <Card><CardContent className="pt-4">
            <div className="text-sm text-muted-foreground">Inflatie sinds {monthLabel(start)}</div>
            <div className="text-2xl font-bold">{signed(latest.inflation - 100)}%</div>
          </CardContent></Card>
          <Card><CardContent className="pt-4">
            <div className="text-sm text-muted-foreground">Verschil</div>
            <div className="text-2xl font-bold">{signed(latest.gap)} pp</div>
          </CardContent></Card>
          <Card><CardContent className="pt-4">
            <div className="text-sm text-muted-foreground">Laatste herzieningsmaand</div>
            <div className="text-2xl font-bold">{latest.label}</div>
          </CardContent></Card>
        </div>

        <div className="flex gap-2" role="tablist" aria-label="Weergave">
          {(["chart", "table"] as const).map(value => (
            <button key={value} type="button" role="tab" aria-selected={view === value} onClick={() => setView(value)}
              className={`h-8 rounded-md border px-3 text-sm ${view === value ? "bg-muted font-medium" : ""}`}>
              {value === "chart" ? "Grafiek" : "Tabel"}
            </button>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Prijsherziening en inflatie, start = 100 in {monthLabel(start)}</CardTitle>
            <CardDescription>
              Standaardformule met {laborShare}% lonen (categorie {category}), {materialShare}% materialen (I-2021) en {Math.max(0, 100 - laborShare - materialShare)}% vast deel.
              {rows.some(row => row.forecast) ? ` Inflatie na ${monthLabel(data!.cpi.lastActualMonth)} is gebaseerd op de prognose van het Federaal Planbureau (${data!.cpi.forecastLabel}).` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {view === "chart" ? (
              <div className="h-[400px]" role="img" aria-label={`Prijsherziening ${signed(latest.revision - 100)}% en inflatie ${signed(latest.inflation - 100)}% sinds ${monthLabel(start)}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={rows} margin={CHART_THEME.margin}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.gridStroke} vertical={false} />
                    <XAxis dataKey="label" interval="preserveStartEnd" angle={-45} textAnchor="end" height={70}
                      fontSize={CHART_THEME.fontSize} tickLine={false} axisLine={false} />
                    <YAxis domain={["auto", "auto"]} tickFormatter={value => fmt(Number(value), 0)} width={45}
                      fontSize={CHART_THEME.fontSize} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={CHART_THEME.tooltip} formatter={(value) => fmt(Number(value), 2)} />
                    <Legend iconType="circle" />
                    <Line dataKey="revision" name="Prijsherziening (calculator)" type="monotone" dot={false} strokeWidth={2} stroke={CHART_SERIES_COLORS[0]} />
                    <Line dataKey="inflation" name="Inflatie (consumptieprijsindex)" type="monotone" dot={false} strokeWidth={2} stroke={CHART_SERIES_COLORS[1]} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="max-h-[400px] overflow-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b">
                    <th className="p-2 text-left">Herzieningsmaand</th>
                    <th className="p-2 text-right">Prijsherziening</th>
                    <th className="p-2 text-right">Inflatie</th>
                    <th className="p-2 text-right">Verschil (pp)</th>
                  </tr></thead>
                  <tbody>{[...rows].reverse().map(row => (
                    <tr key={row.period} className="border-b">
                      <td className="p-2">{row.label}{row.forecast ? "*" : ""}</td>
                      <td className="p-2 text-right">{fmt(row.revision, 2)}</td>
                      <td className="p-2 text-right">{fmt(row.inflation, 2)}</td>
                      <td className="p-2 text-right">{signed(row.gap, 2)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Prijsherziening en inflatie per jaar</CardTitle>
            <CardDescription>
              Voor elk jaar een contract dat start in januari, herzien na 12 maanden (procentuele stijging). Dit is onafhankelijk van de gekozen startmaand hierboven.
              {yearly.some(row => row.partial) ? ` Het laatste jaar loopt tot ${monthLabel(yearly.at(-1)!.end)}.` : ""}
              {yearly.some(row => row.forecast) ? " Inflatie die op prognose steunt is gemarkeerd met *." : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {view === "chart" ? (
              <div className="h-[360px]" role="img" aria-label="Staafgrafiek prijsherziening en inflatie per jaar">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={yearly.map(row => ({ ...row, label: `${row.year}${row.partial ? ` (tot ${monthLabel(row.end)})` : ""}${row.forecast ? "*" : ""}` }))} margin={CHART_THEME.margin}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.gridStroke} vertical={false} />
                    <XAxis dataKey="label" fontSize={CHART_THEME.fontSize} tickLine={false} axisLine={false} />
                    <YAxis tickFormatter={value => `${fmt(Number(value), 0)}%`} width={50}
                      fontSize={CHART_THEME.fontSize} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={CHART_THEME.tooltip} formatter={(value) => `${fmt(Number(value), 2)}%`} />
                    <Legend iconType="circle" />
                    <Bar dataKey="revision" name="Prijsherziening (calculator)" fill={CHART_SERIES_COLORS[0]} radius={[3, 3, 0, 0]} />
                    <Bar dataKey="inflation" name="Inflatie (consumptieprijsindex)" fill={CHART_SERIES_COLORS[1]} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead><tr className="border-b">
                  <th className="p-2 text-left">Jaar</th>
                  <th className="p-2 text-right">Prijsherziening (%)</th>
                  <th className="p-2 text-right">Inflatie (%)</th>
                  <th className="p-2 text-right">Verschil (pp)</th>
                </tr></thead>
                <tbody>{yearly.map(row => (
                  <tr key={row.year} className="border-b">
                    <td className="p-2">{row.year}{row.partial ? ` (tot ${monthLabel(row.end)})` : ""}{row.forecast ? "*" : ""}</td>
                    <td className="p-2 text-right">{signed(row.revision, 2)}</td>
                    <td className="p-2 text-right">{signed(row.inflation, 2)}</td>
                    <td className="p-2 text-right">{signed(row.gap, 2)}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </CardContent>
        </Card>
        <p className="text-xs text-muted-foreground">
          Bronnen: FOD Economie (index I-2021, S/s-waarden) en {data!.cpi.source} (basis {data!.cpi.baseYear} = 100). Illustratie met de standaardverdeling,
          geen contractadvies en geen vervanging van de officiële berekening.
        </p>
      </>}
    </div>
  )
}
