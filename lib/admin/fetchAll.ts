// PostgREST renvoie au plus 1000 lignes par appel : au-delà, un comptage fait
// côté application serait tronqué en silence. `page` doit trier de façon
// stable (ex. .order("id")).

export const FETCH_PAGE_SIZE = 1000;

export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown }>,
  pageSize = FETCH_PAGE_SIZE
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data } = await page(from, from + pageSize - 1);
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < pageSize) return rows;
  }
}
