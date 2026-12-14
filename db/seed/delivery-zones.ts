import { db } from '../client';
import { deliveryZones } from '../schema';

// Seed for delivery_zones. "Local" is the one resolved row (free, per
// docs/spec.md §7: Kwa-Chaneng, Rustenburg North, Phokeng, Ga-Luka).
// "Regional" towns/fee and the POA cutoff rule are still open — see
// wayfinder issue #6 (https://github.com/sumyunggun/bouncyhouse/issues/6).
// The second row is a deliberate placeholder, not a real zone: its fee is
// NULL (which the schema treats as POA) until the owner sets pricing.
async function seedDeliveryZones() {
  await db.insert(deliveryZones).values([
    {
      name: 'Local',
      fee: '0',
    },
    {
      name: 'Regional (TBD — pending owner pricing)',
      fee: null,
    },
  ]);
}

seedDeliveryZones()
  .then(() => {
    console.log('Seeded delivery_zones.');
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
