import { parse as parseBabel } from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import * as fs from 'fs-extra';

export async function analyzeApi(file: string): Promise<RawFlowEdge[]> {
  const content = await fs.readFile(file, 'utf-8');
  const { script, scriptSetup } = parseVueFile(content);
  const code = script + '\n' + scriptSetup;
  const edges: RawFlowEdge[] = [];
  if (!code.trim()) return edges;

  const ast = parseBabel(code, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx', 'decorators-legacy'],
  });

  const importedApis: Set<string> = new Set();

  traverse(ast, {
    ImportDeclaration({ node }) {
      const source = node.source.value;
      if (source.includes('/api') || source.includes('api.')) {
        for (const spec of node.specifiers) {
          if (t.isImportSpecifier(spec) && t.isIdentifier(spec.imported)) {
            importedApis.add(spec.imported.name);
          }
          if (t.isImportDefaultSpecifier(spec) && t.isIdentifier(spec.local)) {
            importedApis.add(spec.local.name);
          }
        }
      }
    },
    // axios.get('/api/...') or axios.post(...)
    CallExpression({ node }) {
      const callee = node.callee;
      if (t.isMemberExpression(callee) && t.isIdentifier(callee.object, { name: 'axios' })) {
        const method = t.isIdentifier(callee.property) ? callee.property.name : '';
        const url = t.isStringLiteral(node.arguments[0]) ? node.arguments[0].value : '';
        const isRead = ['get'].includes(method.toLowerCase());
        edges.push({
          source: isRead ? 'API' : file,
          target: isRead ? file : 'API',
          value: url,
          des: method,
          relation: isRead ? 'api-read' : 'api-write',
        });
      }
      // imported api function call
      if (t.isIdentifier(callee) && importedApis.has(callee.name)) {
        const isRead = inferApiMethod(callee.name) === 'read';
        edges.push({
          source: isRead ? 'API' : file,
          target: isRead ? file : 'API',
          value: '',
          des: callee.name,
          relation: isRead ? 'api-read' : 'api-write',
        });
      }
    },
  });

  return edges;
}

function inferApiMethod(name: string): 'read' | 'write' {
  const lower = name.toLowerCase();
  if (lower.startsWith('get') || lower.startsWith('fetch') || lower.startsWith('query') || lower.startsWith('list') || lower.startsWith('search')) return 'read';
  if (lower.startsWith('post') || lower.startsWith('create') || lower.startsWith('add') || lower.startsWith('insert')) return 'write';
  if (lower.startsWith('put') || lower.startsWith('update') || lower.startsWith('modify') || lower.startsWith('patch')) return 'write';
  if (lower.startsWith('delete') || lower.startsWith('remove') || lower.startsWith('del')) return 'write';
  return 'read';
}
