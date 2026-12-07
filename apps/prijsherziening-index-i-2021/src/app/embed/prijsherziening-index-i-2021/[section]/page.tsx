import { Suspense } from "react"
import { PrijsherzieningEmbedRouteClient } from "@/components/PrijsherzieningEmbedRouteClient"
import { getValidSections } from "@embuild/shared/lib/embed-config"

export function generateStaticParams() {
  return getValidSections("prijsherziening-index-i-2021").map((section) => ({ section }))
}

export default function Page({ params }: { params: { section: string } }) {
  return (
    <Suspense fallback={null}>
      <PrijsherzieningEmbedRouteClient section={params.section} />
    </Suspense>
  )
}
