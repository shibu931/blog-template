import { serializeJsonLd } from "@/lib/jsonld";

/** Structured data for crawlers. The payload is built from public data and serialized so it cannot close the tag. */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
