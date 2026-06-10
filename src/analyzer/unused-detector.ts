import { DependencyGraph, ComponentNode } from '../types';

export function findUnusedComponents(graph: DependencyGraph): ComponentNode[] {
  const unused: ComponentNode[] = [];
  for (const node of graph.nodes.values()) {
    if (node.parents.length === 0) {
      unused.push(node);
    }
  }
  return unused;
}
