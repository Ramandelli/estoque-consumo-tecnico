export function matchesSearchTerms(values: (string | null | undefined)[], search: string): boolean {
  const terms = search.toLocaleLowerCase('pt-BR').trim().split(/\s+/).filter(Boolean);
  const searchableText = values.filter(Boolean).join(' ').toLocaleLowerCase('pt-BR');
  return terms.every((term) => searchableText.includes(term));
}
