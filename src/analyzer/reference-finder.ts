import { DependencyGraph, ComponentNode } from '../types';

export function findReferences(
  graph: DependencyGraph,
  nodeId: string
): ComponentNode[] {
  const node = graph.nodes.get(nodeId);
  if (!node) return [];
  return node.parents.map((pid) => graph.nodes.get(pid)!).filter(Boolean);
}
