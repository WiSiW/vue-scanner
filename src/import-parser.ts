import { parse as parseBabel } from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { ImportParseResult } from './types';

export function parseImports(code: string): ImportParseResult {
  const imports: string[] = [];
  if (!code.trim()) return { imports };

  const ast = parseBabel(code, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx', 'decorators-legacy'],
  });

  traverse(ast, {
    ImportDeclaration({ node }) {
      const source = node.source.value;
      imports.push(source);
    },
  });

  return { imports };
}
