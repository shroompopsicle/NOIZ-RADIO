export function pageCount(length) { return Math.max(1, Math.ceil(Math.max(0, length) / 5)); }
export function queuePage(rows, page = 0) {
  const pages = pageCount(rows.length);
  const safePage = Math.min(Math.max(0, Math.floor(Number(page) || 0)), pages - 1);
  return { page: safePage, pages, total: rows.length, entries: rows.slice(safePage * 5, safePage * 5 + 5) };
}
