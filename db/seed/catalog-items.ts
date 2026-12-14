import { db } from '../client';
import { catalogItems } from '../schema';

// Seed for catalog_items — the 8 merged Catalog Items (docs/spec.md §1/§2,
// GLOSSARY.md "Catalog Item"): the original 4 equipment types + Bar
// Service, plus Stretch Tent, Tables & Chairs and Themed Decorations added
// per the owner's actual business card.
//
// Names, prices and descriptions below are PLACEHOLDER COPY for
// development/demo purposes only — not real pricing or marketing copy.
// The owner/Content Writer should replace these before go-live.
async function seedCatalogItems() {
  await db.insert(catalogItems).values([
    {
      name: 'Jumping Castle',
      description: 'Classic inflatable jumping castle, fun for all ages.',
      price: '850.00',
      kind: 'equipment',
    },
    {
      name: 'Mobile Fridge',
      description: 'Keeps drinks and catering cold throughout the event.',
      price: '450.00',
      kind: 'equipment',
    },
    {
      name: 'Cabana Tent',
      description: 'Shaded seating area for guests, easy setup.',
      price: '600.00',
      kind: 'equipment',
    },
    {
      name: 'Generator',
      description: 'Backup power for lighting, sound and catering equipment.',
      price: '500.00',
      kind: 'equipment',
    },
    {
      name: 'Stretch Tent',
      description: 'Flexible fabric tent for weather cover over any layout.',
      price: '1500.00',
      kind: 'equipment',
    },
    {
      name: 'Tables & Chairs',
      description: 'Seating and table sets, priced per set of 10.',
      price: '350.00',
      kind: 'equipment',
    },
    {
      name: 'Themed Decorations',
      description: 'Decor package matched to your event theme.',
      price: '400.00',
      kind: 'equipment',
    },
    {
      name: 'Bar Service',
      description: 'A staffed bartender for your event.',
      price: '1200.00',
      kind: 'bar_service',
    },
  ]);
}

seedCatalogItems()
  .then(() => {
    console.log('Seeded catalog_items.');
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
