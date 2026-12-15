// Quote — db/schema/money.ts. status is plain text per that schema's note
// (spec §2 doesn't enumerate Quote states). Shared by the Quotes section
// and the admin home KPIs.
export interface QuoteRow {
  customerName: string;
  amount: number;
  status: string;
}

export const SAMPLE_QUOTES: readonly Readonly<QuoteRow>[] = [
  { customerName: 'Naledi Mokoena', amount: 2400, status: 'sent' },
  { customerName: 'Johan Pretorius', amount: 3150, status: 'draft' },
  { customerName: 'Amogelang Khumalo', amount: 5600, status: 'accepted' },
];
