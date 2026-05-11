import { readClient } from './client';

/** Slim type for a published rental as we need it for de-dup checks. */
export interface ExistingRental {
  _id: string;
  name: string;
  slug: string;
  category: 'lehenga' | 'jewelry' | string;
}

export async function listRentals(): Promise<ExistingRental[]> {
  const client = readClient();
  return client.fetch<ExistingRental[]>(
    `*[_type == "rentalItem"]{
      _id,
      name,
      "slug": slug.current,
      category
    }`,
  );
}

export async function findRentalBySlug(slug: string): Promise<ExistingRental | null> {
  const client = readClient();
  return client.fetch<ExistingRental | null>(
    `*[_type == "rentalItem" && slug.current == $slug][0]{
      _id, name, "slug": slug.current, category
    }`,
    { slug },
  );
}

export async function countBlogPosts(): Promise<number> {
  const client = readClient();
  return client.fetch<number>(`count(*[_type == "blogPost"])`);
}
