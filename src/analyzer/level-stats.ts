import { DependencyGraph, LevelStats } from '../types';

export function computeLevelStats(graph: DependencyGraph): LevelStats {
  const total = graph.nodes.size;
  const independents: string[] = [];
  const loopDependents: string[] = [];

  // Find independents (no children and no parents)
  for (const node of graph.nodes.values()) {
    if (node.children.length === 0 && node.parents.length === 0) {
      independents.push(node.path);
    }
  }

  // Simple cycle detection for stats
  const visited = new Set<string>();
  const recStack = new Set<string>();

  function dfs(nodeId: string): boolean {
    visited.add(nodeId);
    recStack.add(nodeId);
    const node = graph.nodes.get(nodeId);
    if (node) {
      for (const childId of node.children) {
        if (!visited.has(childId)) {
          if (dfs(childId)) return true;
        } else if (recStack.has(childId)) {
          return true;
        }
      }
    }
    recStack.delete(nodeId);
    return false;
  }

  for (const nodeId of graph.nodes.keys()) {
    if (!visited.has(nodeId)) {
      if (dfs(nodeId)) {
        const node = graph.nodes.get(nodeId);
        if (node) loopDependents.push(node.path);
      }
    }
  }

  // Compute max depth from root nodes (no parents)
  let levels = 0;
  for (const node of graph.nodes.values()) {
    if (node.parents.length === 0) {
      const depth = getMaxDepth(graph, node.id, new Set());
      if (depth > levels) levels = depth;
    }
  }

  return { total, levels, independents, loopDependents };
}

function getMaxDepth(
  graph: DependencyGraph,
  nodeId: string,
  visited: Set<string>
): number {
  if (visited.has(nodeId)) return 0;
  visited.add(nodeId);
  const node = graph.nodes.get(nodeId);
  if (!node || node.children.length === 0) return 1;

  let max = 0;
  for (const childId of node.children) {
    const d = getMaxDepth(graph, childId, new Set(visited));
    if (d > max) max = d;
  }
  return max + 1;
}
