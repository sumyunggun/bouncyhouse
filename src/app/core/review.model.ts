// A Review as the storefront sees it (GLOSSARY.md "Review"): only approved,
// active rows are readable by the public (reviews_public_select_approved in
// db/schema/reviews.ts), and only the text, optional rating and date.
export interface PublicReview {
  id: string;
  text: string;
  rating: number | null;
  dateCreated: string;
}
