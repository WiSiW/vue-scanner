import { parse as parseTemplate, NodeTypes, ElementNode, DirectiveNode } from '@vue/compiler-dom';
import { RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import * as fs from 'fs-extra';

export async function analyzeProps(file: string): Promise<RawFlowEdge[]> {
  const content = await fs.readFile(file, 'utf-8');
  const { template } = parseVueFile(content);
  const edges: RawFlowEdge[] = [];
  if (!template.trim()) return edges;

  const ast = parseTemplate(template, { comments: true });

  function walk(node: any) {
    if (node.type === NodeTypes.ELEMENT) {
      const el = node as ElementNode;
      const tag = el.tag;
      // only component tags (uppercase first letter)
      if (tag && tag[0] && tag[0] === tag[0].toUpperCase()) {
        for (const prop of el.props) {
          if (prop.type === NodeTypes.DIRECTIVE && (prop as DirectiveNode).name === 'bind') {
            const dir = prop as DirectiveNode;
            const argName = dir.arg && dir.arg.type === NodeTypes.SIMPLE_EXPRESSION ? dir.arg.content : '';
            const expContent = dir.exp && dir.exp.type === NodeTypes.SIMPLE_EXPRESSION ? dir.exp.content : '';
            if (argName) {
              edges.push({
                source: file,
                target: tag,
                value: expContent,
                des: argName,
                relation: 'prop',
              });
            }
          }
        }
      }
      if (el.children) {
        el.children.forEach(walk);
      }
    }
  }

  if (ast.children) ast.children.forEach(walk);
  return edges;
}
