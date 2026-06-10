import { parse as parseBabel } from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import * as fs from 'fs-extra';

export async function analyzeProvideInject(file: string): Promise<{ provides: RawFlowEdge[]; injects: RawFlowEdge[] }> {
  const content = await fs.readFile(file, 'utf-8');
  const { script, scriptSetup } = parseVueFile(content);
  const code = script + '\n' + scriptSetup;
  const provides: RawFlowEdge[] = [];
  const injects: RawFlowEdge[] = [];
  if (!code.trim()) return { provides, injects };

  const ast = parseBabel(code, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx', 'decorators-legacy'],
  });

  traverse(ast, {
    CallExpression({ node }) {
      if (t.isIdentifier(node.callee, { name: 'provide' })) {
        const key = t.isStringLiteral(node.arguments[0]) ? node.arguments[0].value : '';
        const val = t.isIdentifier(node.arguments[1]) ? node.arguments[1].name : '';
        provides.push({
          source: file,
          target: '',
          value: val,
          des: key,
          relation: 'provide/inject',
        });
      }
      if (t.isIdentifier(node.callee, { name: 'inject' })) {
        const key = t.isStringLiteral(node.arguments[0]) ? node.arguments[0].value : '';
        injects.push({
          source: '',
          target: file,
          value: key,
          des: key,
          relation: 'provide/inject',
        });
      }
    },
  });

  return { provides, injects };
}
