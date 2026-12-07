"use client"

import * as React from "react"
import { Calculator } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@embuild/shared/components/ui/card"
import { Input } from "@embuild/shared/components/ui/input"
import { Label } from "@embuild/shared/components/ui/label"
import { getLocalPublicPath } from "@embuild/shared/lib/path-utils"
import { useJsonBundle } from "@embuild/shared/lib/use-json-bundle"
import { CalculatorDateInput } from "./CalculatorDateInput"
import {
  calculateRevision, findLaborIndex, findMaterialObservation, laborStart, laborEnd,
  liveMaterialSeries, previousMaterialMonth, type LaborIndex, type MaterialIndex,
  LABOR_REGIME as REGIME, LABOR_CATEGORIES as CATEGORIES, LABOR_SIZES as SIZES, matchesLaborSize,
} from "@/lib/price-revision"

const SOURCE = "https://economie.fgov.be/nl/themas/ondernemingen/specifieke-sectoren/bouw/prijsherzieningsindexen"
const HISTORY = "https://economie.fgov.be/sites/default/files/Files/Entreprises/prijzen-bouw-waarden-S-s-Historiek.pdf"
const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
const linkClass = "underline underline-offset-2"

function dateLabel(value: string): string {
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("nl-BE")
}

function monthLabel(value: string): string {
  return new Date(`${value.slice(0, 7)}-01T12:00:00`).toLocaleDateString("nl-BE", { month: "long", year: "numeric" })
}

function numericInput(value: string): number {
  return value.trim() ? Number(value) : NaN
}

function pct(value: number, digits = 2): string {
  return value.toLocaleString("nl-BE", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function LaborSource({ row, initial }: { row: LaborIndex | undefined; initial: boolean }) {
  if (!row) return null
  const start = laborStart(row, initial)
  const end = laborEnd(row, initial)
  return (
    <p className="text-xs text-muted-foreground">
      {start ? `Geldig vanaf ${dateLabel(start)}` : ""}
      {end ? ` t.e.m. ${dateLabel(end)}` : ""} · Omzendbrief {row.circular}
      {row.source_pdf && row.source_page ? (
        <> · <a className={linkClass} href={`${getLocalPublicPath(row.source_pdf)}#page=${row.source_page}`} target="_blank" rel="noopener noreferrer">
          Controleer in PDF (p. {row.source_page})
        </a></>
      ) : (
        <> · <a className={linkClass} href={HISTORY} target="_blank" rel="noopener noreferrer">Historische PDF</a>
          {" "}(paginaverwijzing nog niet beschikbaar)</>
      )}
    </p>
  )
}

export function PriceRevisionCalculator({ monthlyData }: { monthlyData: MaterialIndex[] }) {
  return <PriceRevisionForm monthlyData={monthlyData} />
}

function PriceRevisionForm({ monthlyData }: { monthlyData: MaterialIndex[] }) {
  const { data, loading, error } = useJsonBundle<{ labor: LaborIndex[] }>({ labor: "/data/labor_indices.json" })
  const formId = React.useId()
  const inputId = (name: string) => `${formId}-${name}`
  const title = "Prijsherzieningscalculator — standaard I-2021"
  const [size, setSize] = React.useState(SIZES[0].value)
  const [category, setCategory] = React.useState("D")
  const [initialDate, setInitialDate] = React.useState("")
  const [revisionDate, setRevisionDate] = React.useState("")
  const [price, setPrice] = React.useState("100000")
  const [laborShare, setLaborShare] = React.useState("40")
  const [materialShare, setMaterialShare] = React.useState("40")

  const laborRows = React.useMemo(
    () => (data?.labor ?? []).filter(row => row.regime === REGIME
      && matchesLaborSize(row, size)
      && row.category === category)
      .sort((a, b) => a.effective_date.localeCompare(b.effective_date)),
    [data, size, category]
  )
  const materialSeries = React.useMemo(
    () => liveMaterialSeries(monthlyData).filter(row => row.id === "Index I-2021"), [monthlyData])
  const initialMonth = previousMaterialMonth(initialDate)
  const revisionMonth = previousMaterialMonth(revisionDate)
  const S = findLaborIndex(laborRows, initialDate, true)
  const s = findLaborIndex(laborRows, revisionDate, false)
  const P0 = numericInput(price)
  const a = numericInput(laborShare) / 100
  const b = numericInput(materialShare) / 100
  const remainder = 1 - a - b
  const fixedShare = Math.abs(remainder) < 1e-10 ? 0 : remainder
  const selectedMaterials = [{ key: 0, id: "Index I-2021", weight: "100" }].map(row => {
    const series = materialSeries.find(item => item.id === row.id)
    return {
      ...row, series,
      initial: series ? findMaterialObservation(series, initialMonth) : undefined,
      revision: series ? findMaterialObservation(series, revisionMonth) : undefined,
    }
  })
  const calculation = calculateRevision({
    price: P0, laborShare: a, materialShare: b, initialLabor: S?.value, revisionLabor: s?.value,
    materials: selectedMaterials.map(row => ({
      id: row.id, label: row.series?.label ?? "Materiaal", weight: numericInput(row.weight) / 100,
      initial: row.initial?.value, revision: row.revision?.value,
    })),
  })
  let validation = ""
  if (!initialDate || !revisionDate) validation = "Kies een aanvangsdatum en een herzieningsdatum om te berekenen."
  else if (initialDate < "2007-06-11") validation = "Deze calculator is alleen voor offerten vanaf 11/06/2007."
  else if (!initialMonth || !revisionMonth) validation = "Vul twee geldige datums in."
  else if (revisionDate < initialDate) validation = "De herzieningsdatum mag niet vóór de aanvangsdatum liggen."
  else if (b > 0 && selectedMaterials.some(row => !row.series)) validation = "Kies voor elke regel een beschikbare materiaalreeks of verwijder de regel."
  else if (!calculation.ok) validation = calculation.error
  const result = !validation && calculation.ok ? calculation : null

  return (
    <Card role="region" aria-label={title}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Calculator className="h-5 w-5 shrink-0" /><h2>{title}</h2></CardTitle>
        <CardDescription>Bereken met S/s en uitsluitend de officiële, vaste samenstelling van I-2021.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <aside aria-label="Disclaimer" className="rounded-md border border-amber-500/50 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100 space-y-2">
          <p className="font-semibold">Uitsluitend voor studiedoeleinden — niet voor werkelijke projecten</p>
          <p>
            Deze app, de gegevens en de berekeningsresultaten mogen uitsluitend voor studie- en educatieve doeleinden worden gebruikt.
            Ze zijn niet geschikt voor toepassing op werkelijke projecten, offertes, contracten, facturen of afrekeningen.
          </p>
          <p>
            Wij geven geen garantie voor de juistheid, volledigheid of actualiteit van de gegevens en resultaten en aanvaarden,
            voor zover wettelijk toegestaan, geen aansprakelijkheid voor fouten, onjuistheden of schade door het gebruik ervan.
          </p>
          <p>
            Raadpleeg en controleer altijd de <a className={linkClass} href={SOURCE} target="_blank" rel="noopener noreferrer">officiële bronnen van FOD Economie</a>,
            de oorspronkelijke publicaties en de toepasselijke contractbepalingen. Deze app vervangt geen officiële berekening,
            professioneel advies of juridisch advies.
          </p>
        </aside>
        <p className="text-sm text-muted-foreground">
          Alleen voor {REGIME}. Kies de aanvangsdatum, herzieningsdatum en aandelen zoals bepaald in uw contract.
          S/s omvat lonen, sociale lasten en verzekeringen.
          {" De materiaalsamenstelling is hier niet aanpasbaar."}
          {" "}<a className={linkClass} href={SOURCE} target="_blank" rel="noopener noreferrer">Meer informatie bij FOD Economie</a>.
        </p>
        {loading ? <p role="status">S/s-waarden laden...</p> : error ? (
          <p role="alert" className="text-sm text-destructive">S/s-waarden konden niet worden geladen: {error}</p>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor={inputId("employerSize")}>Aantal werknemers (werklieden)</Label>
                <select id={inputId("employerSize")} className={selectClass} value={size} onChange={event => setSize(event.target.value)}>
                  {SIZES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor={inputId("workCategory")}>Categorie</Label>
                <select id={inputId("workCategory")} className={selectClass} value={category} onChange={event => setCategory(event.target.value)}>
                  {CATEGORIES.map(option => <option key={option.code} value={option.code}>Categorie {option.code} (RSZ {option.rsz})</option>)}
                </select>
              </div>
            </div>
            <details className="rounded-md border p-3 text-sm" open>
              <summary className="cursor-pointer font-medium">Toelichting categorieën</summary>
              <ul className="mt-2 space-y-2">
                {CATEGORIES.map(option => <li key={option.code}><strong>Categorie {option.code}:</strong> {option.description} [RSZ-kencijfer {option.rsz}].</li>)}
              </ul>
            </details>
            <div className="space-y-2">
              <Label htmlFor={inputId("initialPrice")}>Initiële contractprijs (P₀)</Label>
              <Input id={inputId("initialPrice")} type="number" min="0" step="0.01" value={price} onChange={event => setPrice(event.target.value)} />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {[
                { id: "initialDate", label: "Aanbestedings- / contractdatum", value: initialDate, setValue: setInitialDate },
                { id: "revisionDate", label: "Herzieningsdatum", value: revisionDate, setValue: setRevisionDate },
              ].map(field => (
                <CalculatorDateInput key={field.id} label={field.label} value={field.value} onChange={field.setValue} />
              ))}
              {[
                { label: "Loonwaarde bij aanvang (S)", row: S, initial: true, date: initialDate },
                { label: "Loonwaarde bij herziening (s)", row: s, initial: false, date: revisionDate },
              ].map(field => (
                <div key={field.label} className="space-y-2 rounded-md border p-3">
                  <p className="text-sm font-medium">{field.label}</p>
                  <p>{field.row ? field.row.value.toLocaleString("nl-BE", { minimumFractionDigits: 3 }) : field.date ? "Geen geldige waarde beschikbaar" : "Kies een datum"}</p>
                  <LaborSource row={field.row} initial={field.initial} />
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              S/s: {laborRows.length ? `${dateLabel(laborRows[0].effective_date)} – ${dateLabel(laborRows[laborRows.length - 1].effective_date)}` : "geen waarden beschikbaar"}.
              {" "}S gebruikt de afzonderlijke ingangsdatum voor aanbestedingen; we trekken niet nogmaals tien dagen af.
              {size !== "<10 werklieden" && " Vóór 2011 gebruikt de bron één gezamenlijke klasse voor werkgevers met 10 of meer werklieden."}
            </p>
            <div className="grid gap-4 md:grid-cols-3">
              {[
                { id: "laborShare", label: "Aandeel lonen (%)", value: laborShare, setValue: setLaborShare },
                { id: "materialShare", label: "Aandeel materialen (%)", value: materialShare, setValue: setMaterialShare },
              ].map(field => (
                <div key={field.id} className="space-y-2">
                  <Label htmlFor={inputId(field.id)}>{field.label}</Label>
                  <Input id={inputId(field.id)} type="number" min="0" max="100" step="0.01" value={field.value} onChange={event => field.setValue(event.target.value)} />
                </div>
              ))}
              <div className="space-y-2">
                <Label htmlFor={inputId("fixedShare")}>Vast deel (%) — automatisch</Label>
                <Input id={inputId("fixedShare")} readOnly value={Number.isFinite(fixedShare) ? pct(100 * fixedShare) : ""} />
              </div>
            </div>
            <p className="text-sm">
              Materiaalreferenties: {initialMonth ? monthLabel(initialMonth) : "kies een contractdatum"} → {revisionMonth ? monthLabel(revisionMonth) : "kies een herzieningsdatum"}.
            </p>
            <section role="status" aria-label="Resultaat prijsherziening" className="rounded-lg border bg-muted p-4 space-y-2">
              <h3 className="font-semibold">Resultaat prijsherziening</h3>
              {result ? <>
                <p className="flex justify-between items-center gap-2"><strong>Herziene prijs (P):</strong>
                  <span className="text-2xl font-bold">€ {pct(result.revisedPrice)}</span>
                </p>
                <p className="text-sm">Verschil: € {pct(result.difference)} ({pct(100 * (result.factor - 1), 3)}%)</p>
              </> : <>
                <p className="text-sm font-medium">Nog geen resultaat beschikbaar</p>
                <p className="text-sm">{validation}</p>
              </>}
              <p className="text-xs text-muted-foreground">Het resultaat wordt automatisch bijgewerkt zodra beide datums en alle invoer geldig zijn.</p>
            </section>
            <details className="rounded-md border p-3">
              <summary className="cursor-pointer text-sm font-medium">Berekening en bronnen</summary>
              <div className="mt-3 space-y-3 text-sm">
                <p>Materiaalreferenties gebruiken de voorafgaande maand. Geen interpolatie of vervanging door oudere maanden.</p>
                <p>S = {S?.value.toLocaleString("nl-BE", { minimumFractionDigits: 3 }) ?? "niet beschikbaar"}; s = {s?.value.toLocaleString("nl-BE", { minimumFractionDigits: 3 }) ?? "niet beschikbaar"}. {a === 0 && "Lonen tellen niet mee (0%)."}</p>
                <LaborSource row={S} initial /><LaborSource row={s} initial={false} />
                {selectedMaterials.map(row => (
                  <div key={row.key} className="space-y-1 border-t pt-2">
                    <p className="font-medium">{row.series?.label ?? "Nog geen materiaal gekozen"}</p>
                    <p>{initialMonth ? monthLabel(initialMonth) : "Aanvang"}: {row.initial?.value.toLocaleString("nl-BE", { maximumFractionDigits: 6 }) ?? "niet beschikbaar"}
                      {" "}→ {revisionMonth ? monthLabel(revisionMonth) : "Herziening"}: {row.revision?.value.toLocaleString("nl-BE", { maximumFractionDigits: 6 }) ?? "niet beschikbaar"}.</p>
                    {row.series && <>
                      <p className="text-xs text-muted-foreground">{row.series.note}</p>
                      <p className="text-xs text-muted-foreground">Beschikbare materiaalmaanden: {row.series.observations.length
                        ? `${monthLabel(row.series.observations.reduce((first, item) => item.date < first ? item.date : first, row.series.observations[0].date))} – ${monthLabel(row.series.observations.reduce((last, item) => item.date > last ? item.date : last, row.series.observations[0].date))}`
                        : "geen waarden"}.</p>
                      <a className={linkClass} href={row.series.source_url} target="_blank" rel="noopener noreferrer">Controleer de bron</a>
                    </>}
                  </div>
                ))}
                {result && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <caption className="mb-2 text-left font-medium">Bijdrage aan de prijsherziening</caption>
                      <thead><tr><th scope="col" className="p-2">Component</th><th scope="col" className="p-2">Aandeel totale prijs</th><th scope="col" className="p-2">Verandering</th><th scope="col" className="p-2">Bijdrage (procentpunt)</th></tr></thead>
                      <tbody>{result.contributions.map(row => (
                        <tr key={row.id}><th scope="row" className="p-2 font-normal">{row.label}</th><td className="p-2">{pct(100 * row.share)}%</td><td className="p-2">{pct(100 * row.change, 3)}%</td><td className="p-2">{pct(row.percentagePoints, 5)}</td></tr>
                      ))}
                        <tr><th scope="row" className="p-2 font-normal">Vast deel</th><td className="p-2">{pct(100 * result.fixedShare)}%</td><td className="p-2">0%</td><td className="p-2">0</td></tr>
                        <tr><th scope="row" className="p-2 font-normal">Afronding resultaatfactor</th><td /><td /><td className="p-2">{pct(result.roundingPercentagePoints, 5)}</td></tr>
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Zoals in Revtool: veranderingen per index en de resultaatfactor worden op vijf decimalen afgerond, het bedrag op twee.
                  De som van aandelen lonen en materialen mag niet boven 100% uitkomen. De standaard 40/40/20 is een voorbeeld, geen contractadvies.
                </p>
              </div>
            </details>
          </>
        )}
        <div className="rounded-lg border bg-muted p-4 text-sm space-y-2">
          <p className="font-medium">Formule</p>
          <p className="font-mono text-xs">P = P₀ × (a × s/S + b × i/I + c)</p>
          <p className="text-xs text-muted-foreground">a = loonaandeel; b = materiaalaandeel; i/I = verhouding van de standaardindex I-2021; c = 1 − a − b. Neem de aandelen, reeksen en toepassingsregels uit uw contract over. Dit is een rekenhulpmiddel, geen juridisch advies.</p>
        </div>
      </CardContent>
    </Card>
  )
}
