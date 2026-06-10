import * as fs from 'fs-extra';
import { parse as parseBabel } from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { RouteAnalyzeResult } from './types';
import { resolveImportPath } from './utils';

export async function analyzeRouterFile(
  file: string,
  root: string
): Promise<RouteAnalyzeResult[]> {
  const content = await fs.readFile(file, 'utf-8');
  const results: RouteAnalyzeResult[] = [];

  const ast = parseBabel(content, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx', 'decorators-legacy'],
  });

  function extractRoutes(node: t.ObjectExpression | t.ArrayExpression | null, parentPath = '') {
    if (!node) return;

    if (t.isArrayExpression(node)) {
      node.elements.forEach((el) => {
        if (t.isObjectExpression(el)) extractRoutes(el, parentPath);
      });
      return;
    }

    if (!t.isObjectExpression(node)) return;

    let routePath = '';
    const components: string[] = [];

    node.properties.forEach((prop) => {
      if (!t.isObjectProperty(prop) && !t.isObjectMethod(prop)) return;
      const key = t.isIdentifier(prop.key) ? prop.key.name : t.isStringLiteral(prop.key) ? prop.key.value : '';

      if (key === 'path' && t.isObjectProperty(prop)) {
        if (t.isStringLiteral(prop.value)) routePath = prop.value.value;
      }

      if (key === 'component') {
        let compNode: t.Node | null = null;
        if (t.isObjectProperty(prop)) {
          compNode = prop.value;
        } else if (t.isObjectMethod(prop)) {
          compNode = prop;
        }

        if (compNode) {
          if (t.isArrowFunctionExpression(compNode) || t.isFunctionExpression(compNode)) {
            const body = compNode.body;
            if (t.isCallExpression(body) && t.isImport(body.callee)) {
              const arg = body.arguments[0];
              if (t.isStringLiteral(arg)) {
                const resolved = resolveImportPath(arg.value, file, root);
                if (resolved) components.push(resolved);
              }
            }
          } else if (t.isObjectMethod(compNode)) {
            const body = compNode.body;
            // traverse block statement for import() calls
            if (t.isBlockStatement(body)) {
              for (const stmt of body.body) {
                if (t.isReturnStatement(stmt) && stmt.argument) {
                  const arg = stmt.argument;
                  if (t.isCallExpression(arg) && t.isImport(arg.callee)) {
                    const impArg = arg.arguments[0];
                    if (t.isStringLiteral(impArg)) {
                      const resolved = resolveImportPath(impArg.value, file, root);
                      if (resolved) components.push(resolved);
                    }
                  }
                }
              }
            }
          } else if (t.isIdentifier(compNode) || t.isMemberExpression(compNode)) {
            // static component reference, try to trace import (simplified)
          }
        }
      }

      if (key === 'children' && t.isObjectProperty(prop)) {
        const childPath = parentPath + (routePath || '');
        if (t.isArrayExpression(prop.value)) {
          prop.value.elements.forEach((el) => {
            if (t.isObjectExpression(el)) extractRoutes(el, childPath);
          });
        }
      }
    });

    const fullPath = parentPath + routePath;
    if (fullPath || components.length) {
      results.push({ path: fullPath, components });
    }
  }

  traverse(ast, {
    ExportDefaultDeclaration({ node }) {
      if (t.isObjectExpression(node.declaration) || t.isArrayExpression(node.declaration)) {
        extractRoutes(node.declaration);
      } else if (t.isIdentifier(node.declaration)) {
        // variable reference, simplified
      }
    },
    VariableDeclarator({ node }) {
      if (t.isObjectExpression(node.init) || t.isArrayExpression(node.init)) {
        extractRoutes(node.init);
      }
    },
  });

  return results;
}
