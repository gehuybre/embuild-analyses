"use client"

import { useMemo, type ReactNode } from "react"
import { format, parseISO } from "date-fns"
import { nl } from "date-fns/locale"
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@embuild/shared/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@embuild/shared/components/ui/table"
import { ExportButtons } from "@embuild/shared/components/shared/ExportButtons"
import { TimeSeriesSection } from "@embuild/shared/components/shared/TimeSeriesSection"
import { CHART_THEME } from "@embuild/shared/lib/chart-theme"
import { createYAxisLabel } from "@embuild/shared/lib/number-formatters"
import type { InflationForecast, InflationForecastMetadata } from "./types"

const INVESTMENT_AMOUNT = 1_000_000
const INVESTMENT_START_PERIOD = "2026-01"

function formatPeriod(period: string, pattern: string) {
  return format(parseISO(`${period}-01`), pattern, { locale: nl })
}

function formatDate(isoDate: string) {
  return format(parseISO(isoDate), "d MMMM yyyy", { locale: nl })
}

function formatIndex(value: number) {
  return new Intl.NumberFormat("nl-BE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

function formatGrowthRate(value: number | null) {
  if (value === null) {
    return "n.b."
  }

  return `${new Intl.NumberFormat("nl-BE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)}%`
}

function formatAxisIndex(value: number) {
  return new Intl.NumberFormat("nl-BE", {
    maximumFractionDigits: 0,
  }).format(value)
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("nl-BE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value)
}

function formatCurrencyAxis(value: number) {
  return new Intl.NumberFormat("nl-BE", {
    maximumFractionDigits: 0,
  }).format(value)
}

function joinLabels(labels: string[]) {
  if (labels.length <= 1) {
    return labels[0] ?? ""
  }

  if (labels.length === 2) {
    return `${labels[0]} en ${labels[1]}`
  }

  return `${labels.slice(0, -1).join(", ")} en ${labels[labels.length - 1]}`
}

// Chronologie: oudste prognose = licht en dun, nieuwste = donker en dik (sequentieel teal-blauw).
function forecastColor(index: number, total: number) {
  const t = total <= 1 ? 1 : index / (total - 1)
  const hue = 195 + (215 - 195) * t
  const saturation = 55 + 15 * t
  const lightness = 72 - 50 * t
  return `hsl(${hue.toFixed(0)} ${saturation.toFixed(0)}% ${lightness.toFixed(0)}%)`
}

function forecastStrokeWidth(index: number, total: number) {
  const t = total <= 1 ? 1 : index / (total - 1)
  return Number((1.5 + 1.5 * t).toFixed(2))
}

export type InflationChartId = "cpi-per-prognose" | "reele-koopkracht" | "reele-waarde-dec-2027"

export const INFLATION_CHART_SECTIONS: Record<InflationChartId, string> = {
  "cpi-per-prognose": "inflatie-cpi-per-prognose",
  "reele-koopkracht": "inflatie-reele-koopkracht",
  "reele-waarde-dec-2027": "inflatie-reele-waarde-dec-2027",
}

function ForecastLegend({
  forecasts,
}: {
  forecasts: InflationForecast[]
}) {
  return (
    <div className="mb-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
      {forecasts.map((forecast, index) => (
        <div key={forecast.forecastMonth} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-block w-5 rounded-full"
            style={{
              backgroundColor: forecastColor(index, forecasts.length),
              height: `${forecastStrokeWidth(index, forecasts.length)}px`,
            }}
          />
          <span>{forecast.forecastLabel}</span>
        </div>
      ))}
    </div>
  )
}

function SourcePageSummary({
  title,
  items,
}: {
  title: string
  items: string[]
}) {
  if (items.length === 0) {
    return null
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="space-y-2 text-sm text-muted-foreground">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

export function NbbInflatieSection({
  forecasts,
  metadata,
  slug,
  sectionId,
  title,
  defaultView = "chart",
  chart = null,
}: {
  forecasts: InflationForecast[]
  metadata: InflationForecastMetadata
  slug: string
  sectionId: string
  title: string
  defaultView?: "chart" | "table"
  chart?: InflationChartId | null
}) {
  const comparisonForecasts = useMemo(() => {
    const allowedMonths = new Set(metadata.comparableForecastMonths)
    return forecasts
      .filter((forecast) => allowedMonths.has(forecast.forecastMonth))
      .sort((left, right) => left.forecastSortValue - right.forecastSortValue)
  }, [forecasts, metadata.comparableForecastMonths])

  const latestForecast = forecasts[forecasts.length - 1] ?? null

  const latestAnnualFigures = useMemo(() => {
    if (!latestForecast) {
      return {
        rate2026: null,
        rate2027: null,
      }
    }

    const annualLookup = new Map(
      latestForecast.annualPoints.map((point) => [point.year, point.cpiGrowthRate]),
    )

    return {
      rate2026: annualLookup.get(2026) ?? null,
      rate2027: annualLookup.get(2027) ?? null,
    }
  }, [latestForecast])

  const chartData = useMemo(() => {
    const rows = new Map<
      string,
      {
        label: string
        period: string
        sortValue: number
        [key: string]: number | string | null
      }
    >()

    comparisonForecasts.forEach((forecast) => {
      forecast.monthlyPoints.forEach((point) => {
        const existing = rows.get(point.period)
        const row =
          existing ??
          {
            label: formatPeriod(point.period, "LLL/yy"),
            period: point.period,
            sortValue: point.sortValue,
          }

        row[forecast.forecastLabel] = point.cpiIndex
        rows.set(point.period, row)
      })
    })

    return [...rows.values()].sort((left, right) => left.sortValue - right.sortValue)
  }, [comparisonForecasts])

  const realValueChartData = useMemo(() => {
    const rows = new Map<
      string,
      {
        label: string
        period: string
        sortValue: number
        [key: string]: number | string | null
      }
    >()

    comparisonForecasts.forEach((forecast) => {
      const basePoint = forecast.monthlyPoints.find((point) => point.period === INVESTMENT_START_PERIOD)
      const baseIndex = basePoint?.cpiIndex ?? null

      forecast.monthlyPoints.forEach((point) => {
        const existing = rows.get(point.period)
        const row =
          existing ??
          {
            label: formatPeriod(point.period, "LLL/yy"),
            period: point.period,
            sortValue: point.sortValue,
          }

        row[forecast.forecastLabel] =
          typeof baseIndex === "number" && typeof point.cpiIndex === "number"
            ? (INVESTMENT_AMOUNT * baseIndex) / point.cpiIndex
            : null
        rows.set(point.period, row)
      })
    })

    return [...rows.values()].sort((left, right) => left.sortValue - right.sortValue)
  }, [comparisonForecasts])

  const forecastOrder = useMemo(
    () => new Map(comparisonForecasts.map((forecast, index) => [forecast.forecastLabel, index])),
    [comparisonForecasts],
  )
  const forecastItemSorter = (item: { name?: unknown }) => forecastOrder.get(String(item.name)) ?? 0

  const TARGET_PERIOD = "2027-12"
  const endValueData = useMemo(() => {
    return comparisonForecasts.flatMap((forecast) => {
      const base = forecast.monthlyPoints.find((point) => point.period === INVESTMENT_START_PERIOD)?.cpiIndex
      const end = forecast.monthlyPoints.find((point) => point.period === TARGET_PERIOD)?.cpiIndex
      if (typeof base !== "number" || typeof end !== "number") return []
      return [
        {
          label: forecast.forecastLabel,
          publicationDate: forecast.sourcePublicationDate,
          value: (INVESTMENT_AMOUNT * base) / end,
        },
      ]
    })
  }, [comparisonForecasts])

  const realValueYAxis = useMemo(() => {
    return {
      formatter: formatCurrencyAxis,
      label: createYAxisLabel("Reële waarde van 1 miljoen", "", true),
    }
  }, [])

  const exportData = useMemo(() => {
    return chartData.map((row) => {
      const exportRow: {
        label: string
        value: number
        periodCells: Array<string | number>
        [key: string]: string | number | Array<string | number> | null
      } = {
        label: row.period,
        value: 0,
        periodCells: [formatPeriod(row.period, "MMMM yyyy")],
      }

      comparisonForecasts.forEach((forecast) => {
        exportRow[forecast.forecastLabel] =
          typeof row[forecast.forecastLabel] === "number"
            ? Number((row[forecast.forecastLabel] as number).toFixed(2))
            : null
      })

      return exportRow
    })
  }, [chartData, comparisonForecasts])

  const excludedForecasts = useMemo(() => {
    const allowedMonths = new Set(metadata.comparableForecastMonths)
    const latestYear = latestForecast?.forecastYear ?? null

    return forecasts.filter((forecast) => {
      if (latestYear === null || forecast.forecastYear !== latestYear) {
        return false
      }

      return !allowedMonths.has(forecast.forecastMonth)
    })
  }, [forecasts, latestForecast?.forecastYear, metadata.comparableForecastMonths])

  const comparisonLabelText = useMemo(() => {
    return joinLabels(comparisonForecasts.map((forecast) => forecast.forecastLabel))
  }, [comparisonForecasts])
  const realExportData = useMemo(() => {
    return realValueChartData.map((row) => {
      const exportRow: {
        label: string
        value: number
        periodCells: Array<string | number>
        [key: string]: string | number | Array<string | number> | null
      } = { label: row.period, value: 0, periodCells: [formatPeriod(row.period, "MMMM yyyy")] }
      comparisonForecasts.forEach((forecast) => {
        const value = row[forecast.forecastLabel]
        exportRow[forecast.forecastLabel] = typeof value === "number" ? Math.round(value) : null
      })
      return exportRow
    })
  }, [realValueChartData, comparisonForecasts])

  const endExportData = useMemo(() => {
    return endValueData.map((row) => ({
      label: row.label,
      value: Math.round(row.value),
      periodCells: [row.label, row.publicationDate],
    }))
  }, [endValueData])

  const chartButtons = (id: InflationChartId) => {
    const config = {
      "cpi-per-prognose": {
        data: exportData,
        title: "Consumptieprijsindex per prognose",
        periodHeaders: ["Periode"],
        valueLabel: metadata.comparableBaseIndexLabel,
      },
      "reele-koopkracht": {
        data: realExportData,
        title: "Reële koopkracht van 1 miljoen euro uit januari 2026",
        periodHeaders: ["Periode"],
        valueLabel: "Reële waarde (€)",
      },
      "reele-waarde-dec-2027": {
        data: endExportData,
        title: "Reële waarde van 1 miljoen euro in december 2027, per prognosedatum",
        periodHeaders: ["Prognose", "Publicatiedatum"],
        valueLabel: "Reële waarde dec. 2027 (€)",
      },
    }[id]
    return (
      <ExportButtons
        data={config.data}
        title={config.title}
        slug={slug}
        sectionId={INFLATION_CHART_SECTIONS[id]}
        viewType="chart"
        periodHeaders={config.periodHeaders}
        valueLabel={config.valueLabel}
        dataSource={`${metadata.sourceProvider} - ${metadata.sourceTitle}`}
        dataSourceUrl={metadata.sourceUrl}
      />
    )
  }

  const chartCards: Record<InflationChartId, ReactNode> = {
    "cpi-per-prognose": (
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                  <CardTitle>Consumptieprijsindex per prognose</CardTitle>
                  {chartButtons("cpi-per-prognose")}
                </CardHeader>
                <CardContent>
                  <div className="space-y-1">
                    <div className="text-sm font-medium ml-16 mb-1">{metadata.comparableBaseIndexLabel}</div>
                    <ForecastLegend forecasts={comparisonForecasts} />
                    <p className="mb-2 text-xs text-muted-foreground">Van licht en dun (oudste prognose) naar donker en dik (meest recente prognose).</p>
                    <div className="h-[360px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={CHART_THEME.margin}>
                          <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.gridStroke} vertical={false} />
                          <XAxis
                            dataKey="label"
                            angle={-45}
                            textAnchor="end"
                            height={72}
                            interval="preserveStartEnd"
                            fontSize={CHART_THEME.fontSize}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            domain={[100, 110]}
                            tickFormatter={(value) => formatAxisIndex(Number(value))}
                            fontSize={CHART_THEME.fontSize}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            itemSorter={forecastItemSorter}
                            contentStyle={CHART_THEME.tooltip}
                            cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
                            formatter={(value, name) => [formatIndex(Number(value ?? 0)), String(name)]}
                            labelFormatter={(_, payload) => {
                              const period = payload?.[0]?.payload?.period as string | undefined
                              return period ? formatPeriod(period, "MMMM yyyy") : ""
                            }}
                          />
                          {comparisonForecasts.map((forecast, index) => (
                            <Line
                              key={forecast.forecastMonth}
                              type="monotone"
                              dataKey={forecast.forecastLabel}
                              name={forecast.forecastLabel}
                              stroke={forecastColor(index, comparisonForecasts.length)}
                              strokeWidth={forecastStrokeWidth(index, comparisonForecasts.length)}
                              dot={false}
                              activeDot={{ r: 4 }}
                            />
                          ))}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </CardContent>
              </Card>
    ),
    "reele-koopkracht": (
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                  <CardTitle>Reële koopkracht van 1 miljoen euro uit januari 2026</CardTitle>
                  {chartButtons("reele-koopkracht")}
                </CardHeader>
                <CardContent>
                  <p className="mb-4 text-sm text-muted-foreground">
                    Deze simulatie houdt een investering van {formatCurrency(INVESTMENT_AMOUNT)} in{" "}
                    {formatPeriod(INVESTMENT_START_PERIOD, "MMMM yyyy")} nominaal constant, en drukt die uit in euro
                    van {formatPeriod(INVESTMENT_START_PERIOD, "MMMM yyyy")}. Hogere inflatieprognoses doen de reële
                    waarde dus sneller dalen.
                  </p>
                  <div className="space-y-1">
                    <div className="text-sm font-medium ml-16 mb-1">
                      {realValueYAxis.label.text}
                      <span className="font-bold">{realValueYAxis.label.boldText}</span>
                    </div>
                    <ForecastLegend forecasts={comparisonForecasts} />
                    <p className="mb-2 text-xs text-muted-foreground">Van licht en dun (oudste prognose) naar donker en dik (meest recente prognose).</p>
                    <div className="h-[360px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={realValueChartData}
                          margin={{ ...CHART_THEME.margin, left: 16 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.gridStroke} vertical={false} />
                          <XAxis
                            dataKey="label"
                            angle={-45}
                            textAnchor="end"
                            height={72}
                            interval="preserveStartEnd"
                            fontSize={CHART_THEME.fontSize}
                            tickLine={false}
                            axisLine={false}
                          />
                          <YAxis
                            domain={[920_000, 1_000_000]}
                            tickFormatter={realValueYAxis.formatter}
                            ticks={[920_000, 940_000, 960_000, 980_000, 1_000_000]}
                            width={72}
                            fontSize={CHART_THEME.fontSize}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            itemSorter={forecastItemSorter}
                            contentStyle={CHART_THEME.tooltip}
                            cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
                            formatter={(value, name) => {
                              const numericValue = Number(value ?? 0)
                              return [
                                formatCurrency(numericValue),
                                String(name),
                              ]
                            }}
                            labelFormatter={(_, payload) => {
                              const period = payload?.[0]?.payload?.period as string | undefined
                              return period ? formatPeriod(period, "MMMM yyyy") : ""
                            }}
                          />
                          {comparisonForecasts.map((forecast, index) => (
                            <Line
                              key={forecast.forecastMonth}
                              type="monotone"
                              dataKey={forecast.forecastLabel}
                              name={forecast.forecastLabel}
                              stroke={forecastColor(index, comparisonForecasts.length)}
                              strokeWidth={forecastStrokeWidth(index, comparisonForecasts.length)}
                              dot={false}
                              activeDot={{ r: 4 }}
                            />
                          ))}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </CardContent>
              </Card>
    ),
    "reele-waarde-dec-2027": (
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                  <CardTitle>Reële waarde van 1 miljoen euro in december 2027, per prognosedatum</CardTitle>
                  {chartButtons("reele-waarde-dec-2027")}
                </CardHeader>
                <CardContent>
                  <p className="mb-4 text-sm text-muted-foreground">
                    Elk punt toont wat 1 miljoen euro uit januari 2026 in december 2027 nog waard is volgens de
                    prognose van die maand. Zo zie je hoe de verwachting doorheen de tijd evolueert.
                  </p>
                  <div className="h-[320px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={endValueData} margin={{ ...CHART_THEME.margin, left: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.gridStroke} vertical={false} />
                        <XAxis
                          dataKey="label"
                          angle={-45}
                          textAnchor="end"
                          height={96}
                          interval={0}
                          fontSize={CHART_THEME.fontSize}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          domain={["auto", "auto"]}
                          tickFormatter={realValueYAxis.formatter}
                          width={72}
                          fontSize={CHART_THEME.fontSize}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip
                          contentStyle={CHART_THEME.tooltip}
                          cursor={{ stroke: "var(--muted)", strokeWidth: 1 }}
                          formatter={(value) => [formatCurrency(Number(value ?? 0)), "Reële waarde dec. 2027"]}
                          labelFormatter={(label, payload) => {
                            const date = payload?.[0]?.payload?.publicationDate as string | undefined
                            return date ? `Prognose ${label} (gepubliceerd ${formatDate(date)})` : String(label)
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="value"
                          name="Reële waarde dec. 2027"
                          stroke={forecastColor(comparisonForecasts.length - 1, comparisonForecasts.length)}
                          strokeWidth={2.5}
                          dot={{ r: 4 }}
                          activeDot={{ r: 6 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

    ),
  }

  if (chart) {
    return <div className="space-y-6">{chartCards[chart]}</div>
  }

  const description =
    metadata.description ||
    `Het Federaal Planbureau publiceert elke maand een nieuwe inflatieprognose. Deze vergelijking toont ${
      comparisonLabelText || metadata.latestForecastLabel
    } op basis van ${metadata.comparableBaseIndexLabel.toLowerCase()}.${
      latestForecast ? ` Laatste update: ${formatDate(latestForecast.sourcePublicationDate)}.` : ""
    }${
      excludedForecasts.length > 0
        ? ` Prognoses met een andere indexbasis, zoals ${joinLabels(excludedForecasts.map((forecast) => forecast.forecastLabel))}, worden niet meegetoond.`
        : ""
    }`

  return (
    <TimeSeriesSection
      title={title}
      slug={slug}
      sectionId={sectionId}
      dataSource={`${metadata.sourceProvider} - ${metadata.sourceTitle}`}
      dataSourceUrl={metadata.sourceUrl}
      defaultView={defaultView}
      headerContent={
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{description}</p>

          {metadata.sourcePage ? (
            <div className="rounded-md border bg-muted/20 p-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <SourcePageSummary title="Spilindex" items={metadata.sourcePage.pivotalIndex} />
                {metadata.sourcePage.nextUpdate ? (
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">Volgende update</h3>
                    <p className="text-sm text-muted-foreground">{metadata.sourcePage.nextUpdate}</p>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Card>
              <CardContent className="pt-4">
                <div className="text-sm text-muted-foreground">Laatste prognose</div>
                <div className="text-2xl font-bold">{metadata.latestForecastLabel}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="text-sm text-muted-foreground">Inflatie 2026</div>
                <div className="text-2xl font-bold">{formatGrowthRate(latestAnnualFigures.rate2026)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="text-sm text-muted-foreground">Inflatie 2027</div>
                <div className="text-2xl font-bold">{formatGrowthRate(latestAnnualFigures.rate2027)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="text-sm text-muted-foreground">Vergelijkte prognoses</div>
                <div className="text-2xl font-bold">{metadata.comparableForecastCount}</div>
              </CardContent>
            </Card>
          </div>
        </div>
      }
      views={[
        {
          value: "chart",
          label: "Grafiek",
          content: (
            <div className="space-y-6">
              {chartCards["cpi-per-prognose"]}
              {chartCards["reele-koopkracht"]}
              {chartCards["reele-waarde-dec-2027"]}
            </div>
          ),
        },
        {
          value: "table",
          label: "Tabel",
          exportData,
          exportMeta: {
            viewType: "table",
            periodHeaders: ["Periode"],
            valueLabel: metadata.comparableBaseIndexLabel,
          },
          content: (
            <Card>
              <CardContent className="pt-6">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Periode</TableHead>
                      {comparisonForecasts.map((forecast) => (
                        <TableHead key={forecast.forecastMonth} className="text-right">
                          {forecast.forecastLabel}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {chartData.map((row) => (
                      <TableRow key={row.period}>
                        <TableCell>{formatPeriod(row.period, "MMMM yyyy")}</TableCell>
                        {comparisonForecasts.map((forecast) => {
                          const value = row[forecast.forecastLabel]
                          return (
                            <TableCell key={forecast.forecastMonth} className="text-right">
                              {typeof value === "number" ? formatIndex(value) : "n.b."}
                            </TableCell>
                          )
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ),
        },
      ]}
    />
  )
}
