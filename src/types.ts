export interface ComponentNode {
  id: string;
  name: string;
  path: string;
  imports: string[];
  children: string[];
  parents: string[];
  routes: string[];
}

export interface DependencyGraph {
  nodes: Map<string, ComponentNode>;
}

export interface FileTreeResult {
  files: string[];
}

export interface VueParseResult {
  template: string;
  script: string;
  scriptSetup: string;
  styles: string[];
}

export interface ImportParseResult {
  imports: string[];
}

export interface TemplateParseResult {
  components: string[];
}

export interface ProjectAnalyzeResult {
  path: string;
  imports: string[];
  components: string[];
}

export interface RouteAnalyzeResult {
  path: string;
  components: string[];
}

export interface Edge {
  target: string;
  source: string;
  des: string;
}

export interface JsonOutput {
  nodes: Array<{
    id: string;
    name: string;
    path: string;
  }>;
  edges: Edge[];
}

export interface LevelStats {
  total: number;
  levels: number;
  independents: string[];
  loopDependents: string[];
}
