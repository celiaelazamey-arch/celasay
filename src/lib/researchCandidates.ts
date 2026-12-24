import { rankFiles, type RetrievableFile } from '@/lib/repoRetrieval';

/**
 * Candidate source paths for a comparison-scaffold row (REAL-DATA plan
 * wave 2): real tree paths from the generated nexus map, ranked by the
 * same deterministic retriever the agent uses over the working tree.
 *
 * Candidates are *leads*, not evidence: the caller keeps the row's
 * evidence tag `unlinked` until a human binds a real source. This module
 * performs no I/O and mutates nothing.
 */
export function candidateSourcesForItem(
  itemName: string,
  paths: readonly string[],
  limit = 3
): string[] {
  const query = typeof itemName === 'string' ? itemName.trim() : '';
  if (!query || paths.length === 0 || limit <= 0) return [];
  const files: RetrievableFile[] = paths.map((path) => ({ path, content: path }));
  const { order, scores } = rankFiles(files, query);
  return order
    .filter((index) => scores[index] > 0)
    .slice(0, limit)
    .map((index) => files[index].path);
}
