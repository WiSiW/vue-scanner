import { parse as parseBabel } from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import * as fs from 'fs-extra';

export async function analyzeRouterDataFlow(file: string): Promise<RawFlowEdge[]> {
  const content = await fs.readFile(file, 'utf-8');
  const { script, scriptSetup } = parseVueFile(content);
  const code = script + '\n' + scriptSetup;
  const edges: RawFlowEdge[] = [];
  if (!code.trim()) return edges;

  const ast = parseBabel(code, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx', 'decorators-legacy'],
  });

  traverse(ast, {
    // router.push({ query: { id: 1 } })
    CallExpression({ node }) {
      if (t.isMemberExpression(node.callee) && t.isIdentifier(node.callee.object, { name: 'router' }) && t.isIdentifier(node.callee.property, { name: 'push' })) {
        const arg = node.arguments[0];
        if (t.isObjectExpression(arg)) {
          for (const prop of arg.properties) {
            if (!t.isObjectProperty(prop)) continue;
            const key = t.isIdentifier(prop.key) ? prop.key.name : t.isStringLiteral(prop.key) ? prop.key.value : '';
            if ((key === 'query' || key === 'params') && t.isObjectExpression(prop.value)) {
              for (const qp of prop.value.properties) {
                if (t.isObjectProperty(qp)) {
                  const qkey = t.isIdentifier(qp.key) ? qp.key.name : t.isStringLiteral(qp.key) ? qp.key.value : '';
                  edges.push({
                    source: file,
                    target: 'BROWSER',
                    value: qkey,
                    des: key,
                    relation: 'router',
                  });
                }
              }
            }
          }
        }
      }
    },
    // route.query.id or route.params.id
    MemberExpression({ node }) {
      const chain = extractMemberChain(node);
      const idxRoute = chain.indexOf('route');
      const idxQuery = chain.indexOf('query');
      const idxParams = chain.indexOf('params');
      if (idxRoute >= 0) {
        if (idxQuery >= 0 && idxQuery < chain.length - 1) {
          edges.push({
            source: 'BROWSER',
            target: file,
            value: chain[idxQuery + 1],
            des: 'query',
            relation: 'route',
          });
        }
        if (idxParams >= 0 && idxParams < chain.length - 1) {
          edges.push({
            source: 'BROWSER',
            target: file,
            value: chain[idxParams + 1],
            des: 'params',
            relation: 'route',
          });
        }
      }
    },
  });

  return edges;
}

function extractMemberChain(node: t.MemberExpression): string[] {
  const chain: string[] = [];
  let current: t.Node = node;
  while (t.isMemberExpression(current)) {
    const prop = t.isIdentifier(current.property) ? current.property.name : '';
    if (prop) chain.unshift(prop);
    current = current.object;
  }
  if (t.isIdentifier(current)) chain.unshift(current.name);
  return chain;
}
