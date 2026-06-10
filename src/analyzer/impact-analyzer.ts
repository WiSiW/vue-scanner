import { DependencyGraph, ComponentNode } from '../types';

export function analyzeImpact(
  graph: DependencyGraph,
  nodeId: string
): ComponentNode[] {
  const impacted = new Set<string>();
  const queue = [nodeId];

  while (queue.length) {
    const current = queue.shift()!;
    const node = graph.nodes.get(current);
    if (!node) continue;

    for (const parentId of node.parents) {
      if (!impacted.has(parentId)) {
        impacted.add(parentId);
        queue.push(parentId);
      }
    }
  }

  impacted.delete(nodeId);
  return Array.from(impacted).map((id) => graph.nodes.get(id)!).filter(Boolean);
}
