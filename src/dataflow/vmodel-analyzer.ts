import { parse as parseTemplate, NodeTypes, ElementNode, DirectiveNode } from '@vue/compiler-dom';
import { RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import * as fs from 'fs-extra';

export async function analyzeVModel(file: string): Promise<RawFlowEdge[]> {
  const content = await fs.readFile(file, 'utf-8');
  const { template } = parseVueFile(content);
  const edges: RawFlowEdge[] = [];
  if (!template.trim()) return edges;

  const ast = parseTemplate(template, { comments: true });

  function walk(node: any) {
    if (node.type === NodeTypes.ELEMENT) {
      const el = node as ElementNode;
      const tag = el.tag;
      if (tag && tag[0] && tag[0] === tag[0].toUpperCase()) {
        for (const prop of el.props) {
          if (prop.type === NodeTypes.DIRECTIVE && (prop as DirectiveNode).name === 'model') {
            const dir = prop as DirectiveNode;
            const argName = dir.arg && dir.arg.type === NodeTypes.SIMPLE_EXPRESSION ? dir.arg.content : 'modelValue';
            const expContent = dir.exp && dir.exp.type === NodeTypes.SIMPLE_EXPRESSION ? dir.exp.content : '';
            // Parent -> Child (prop side)
            edges.push({
              source: file,
              target: tag,
              value: expContent,
              des: argName,
              relation: 'v-model',
            });
            // Child -> Parent (event side)
            edges.push({
              source: tag,
              target: file,
              value: expContent,
              des: '@update:' + argName,
              relation: 'v-model',
            });
          }
        }
      }
      if (el.children) el.children.forEach(walk);
    }
  }

  if (ast.children) ast.children.forEach(walk);
  return edges;
}
