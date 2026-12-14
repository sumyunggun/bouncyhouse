// Catalog Item — a type of thing bouncyhouse offers for booking (see
// GLOSSARY.md "Catalog Item"). Mirrors db/schema/catalog.ts's catalogItems
// table shape as returned over the Supabase REST/JS client.
export interface CatalogItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  kind: 'equipment' | 'bar_service';
}
