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

// A Catalog Item as the storefront sells it: price is the regular price,
// effectivePrice what it costs right now after its best live Promotion,
// worked out by the database (public.effective_price(), GLOSSARY.md
// "Promotion"). submit_booking() records the same price on each Booking
// Item.
export interface PricedCatalogItem extends CatalogItem {
  effectivePrice: number;
}
