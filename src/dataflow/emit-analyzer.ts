import { parse as parseTemplate, NodeTypes, ElementNode, DirectiveNode } from '@vue/compiler-dom';
import { parse as parseBabel } from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import * as fs from 'fs-extra';

export async function analyzeEmits(file: string): Promise<{ childEdges: RawFlowEdge[]; parentEdges: RawFlowEdge[] }> {
  const content = await fs.readFile(file, 'utf-8');
  const { template, script, scriptSetup } = parseVueFile(content);
  const code = script + '\n' + scriptSetup;

  const childEdges: RawFlowEdge[] = [];
  const parentEdges: RawFlowEdge[] = [];

  // 1. child component: scan emit / defineEmits in script
  if (code.trim()) {
    const ast = parseBabel(code, {
      sourceType: 'module',
      plugins: ['typescript', 'jsx', 'decorators-legacy'],
    });

    traverse(ast, {
      CallExpression({ node }) {
        const callee = node.callee;
        if (t.isIdentifier(callee, { name: 'emit' })) {
          const eventName = t.isStringLiteral(node.arguments[0]) ? node.arguments[0].value : '';
          const payload = t.isIdentifier(node.arguments[1]) ? node.arguments[1].name : '';
          childEdges.push({
            source: file,
            target: '',
            value: payload,
            des: eventName,
            relation: 'emit',
          });
        }
        if (t.isIdentifier(callee, { name: 'defineEmits' })) {
          const arg = node.arguments[0];
          if (t.isArrayExpression(arg)) {
            for (const el of arg.elements) {
              if (t.isStringLiteral(el)) {
                childEdges.push({
                  source: file,
                  target: '',
                  value: '',
                  des: el.value,
                  relation: 'emit',
                });
              }
            }
          }
        }
      },
    });
  }

  // 2. parent component: scan @event in template
  if (template.trim()) {
    const ast = parseTemplate(template, { comments: true });
    function walk(node: any) {
      if (node.type === NodeTypes.ELEMENT) {
        const el = node as ElementNode;
        const tag = el.tag;
        if (tag && tag[0] && tag[0] === tag[0].toUpperCase()) {
          for (const prop of el.props) {
            if (prop.type === NodeTypes.DIRECTIVE && (prop as DirectiveNode).name === 'on') {
              const dir = prop as DirectiveNode;
              const argName = dir.arg && dir.arg.type === NodeTypes.SIMPLE_EXPRESSION ? dir.arg.content : '';
              const expContent = dir.exp && dir.exp.type === NodeTypes.SIMPLE_EXPRESSION ? dir.exp.content : '';
              if (argName) {
                parentEdges.push({
                  source: tag,
                  target: file,
                  value: argName,
                  des: expContent,
                  relation: 'emit',
                });
              }
            }
          }
        }
        if (el.children) el.children.forEach(walk);
      }
    }
    if (ast.children) ast.children.forEach(walk);
  }

  return { childEdges, parentEdges };
}
