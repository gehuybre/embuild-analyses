"use client"

export function CalculatorDateInput({ label, value, onChange, minDate }: {
  label: string; value: string; onChange: (value: string) => void; minDate?: string
}) {
  return (
    <label className="block min-w-0 space-y-1 text-sm font-medium">
      {label}
      <input
        type="date"
        className="flex h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm font-normal"
        value={value}
        min={minDate || undefined}
        onChange={event => onChange(event.target.value)}
      />
    </label>
  )
}
