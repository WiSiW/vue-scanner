import { DependencyGraph, ComponentNode } from './types';
import * as path from 'path';
import * as crypto from 'crypto';

export function createDependencyGraph(): DependencyGraph {
  return { nodes: new Map() };
}

export function getNodeId(filePath: string): string {
  return crypto.createHash('md5').update(filePath).digest('hex').slice(0, 12);
}

export function ensureNode(graph: DependencyGraph, filePath: string): ComponentNode {
  const id = getNodeId(filePath);
  if (graph.nodes.has(id)) return graph.nodes.get(id)!;

  const name = path.basename(filePath);
  const node: ComponentNode = {
    id,
    name,
    path: filePath,
    imports: [],
    children: [],
    parents: [],
    routes: [],
  };
  graph.nodes.set(id, node);
  return node;
}

export function addEdge(
  graph: DependencyGraph,
  sourcePath: string,
  targetPath: string,
  des: string = 'import'
) {
  const sourceNode = ensureNode(graph, sourcePath);
  const targetNode = ensureNode(graph, targetPath);

  if (!sourceNode.children.includes(targetNode.id)) {
    sourceNode.children.push(targetNode.id);
  }
  if (!targetNode.parents.includes(sourceNode.id)) {
    targetNode.parents.push(sourceNode.id);
  }
}
