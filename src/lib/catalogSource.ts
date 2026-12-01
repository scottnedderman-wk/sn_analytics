import { seedJsonUrl } from "./dataPath";
import type { SeedData } from "./seed";

type Loader = () => Promise<SeedData>;

let loader: Loader | null = null;

/** Points every server-side catalog read at another source (Postgres). Pass null to go back to seed.json. */
export function setCatalogLoader(next: Loader | null): void {
  loader = next;
}

/** The catalog: Postgres when configured at startup, otherwise the bundled seed.json (read-only). */
export async function readCatalog(): Promise<SeedData> {
  return loader ? loader() : ((await Bun.file(seedJsonUrl).json()) as SeedData);
}
