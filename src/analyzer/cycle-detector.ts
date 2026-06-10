import { DependencyGraph } from '../types';

export function detectCycles(graph: DependencyGraph): string[][] {
  const cycles: string[][] = [];
  const visited = new Set<string>();
  const recStack = new Set<string>();

  function dfs(nodeId: string, path: string[]) {
    visited.add(nodeId);
    recStack.add(nodeId);
    path.push(nodeId);

    const node = graph.nodes.get(nodeId);
    if (node) {
      for (const childId of node.children) {
        if (!visited.has(childId)) {
          dfs(childId, path);
        } else if (recStack.has(childId)) {
          const cycleStart = path.indexOf(childId);
          const cycle = path.slice(cycleStart).concat(childId);
          cycles.push(cycle);
        }
      }
    }

    path.pop();
    recStack.delete(nodeId);
  }

  for (const nodeId of graph.nodes.keys()) {
    if (!visited.has(nodeId)) {
      dfs(nodeId, []);
    }
  }

  // deduplicate by normalized cycle
  const seen = new Set<string>();
  const unique: string[][] = [];
  for (const c of cycles) {
    const normalized = [...c].sort().join(',');
    if (!seen.has(normalized)) {
      seen.add(normalized);
      unique.push(c);
    }
  }
  return unique;
}
