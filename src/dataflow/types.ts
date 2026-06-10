export interface DataFlowNode {
  id: string;
  name: string;
  path: string;
}

export interface DataFlowEdge {
  source: string; // source node id
  target: string; // target node id
  value: string;
  des: string;
  relation: string;
}

export interface DataFlowResult {
  nodes: DataFlowNode[];
  edges: DataFlowEdge[];
}

export interface RawFlowEdge {
  source: string; // file path or component name (pre-resolution)
  target: string;
  value: string;
  des: string;
  relation: string;
}
